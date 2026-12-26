import { createHmac } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { dateValue } from './admissions.js';
import { daySelect } from './daily.js';
import { Prisma, type LookupScope, type PrismaClient } from './generated/prisma/client.js';
import { uuid } from './http.js';

const windowMs = 15 * 60 * 1000;
const lockMs = 15 * 60 * 1000;
const failureLimit = 5;
const rowsPerPage = 30;
const limits: Record<LookupScope, number> = { IP: 30, STUDENT: 15 };
const mismatch = { error: 'Student details could not be verified.' };
const identifiers = z.object({
  institutionId: uuid.transform((id) => id.toLowerCase()),
  rollNumber: z.string().trim().max(32).regex(/^[1-9]\d*$/),
});
const lookupInput = identifiers.extend({ dateOfBirth: dateValue, page: z.number().int().min(1).max(10000).default(1) }).strict();

async function bucket(
  tx: Prisma.TransactionClient,
  scope: LookupScope,
  keyDigest: string,
  now: Date,
) {
  const expiresAt = new Date(now.getTime() + windowMs);
  const [row] = await tx.$queryRaw<{ attempts: number; failures: number; lockedUntil: Date | null; windowStartedAt: Date }[]>
    `INSERT INTO "LookupThrottle" ("scope", "keyDigest", "windowStartedAt", "expiresAt")
      VALUES (${scope}::"LookupScope", ${keyDigest}, ${now}, ${expiresAt})
      ON CONFLICT ("scope", "keyDigest") DO UPDATE SET "keyDigest" = EXCLUDED."keyDigest"
      RETURNING "attempts", "failures", "lockedUntil", "windowStartedAt"`;
  const where = { scope_keyDigest: { scope, keyDigest } };
  if (row.lockedUntil && row.lockedUntil > now) return { allowed: false, where };
  const reset = row.lockedUntil !== null || now.getTime() - row.windowStartedAt.getTime() >= windowMs;
  const attempts = reset ? 0 : row.attempts;
  if (attempts >= limits[scope]) return { allowed: false, where };
  const failures = reset ? 0 : row.failures;
  await tx.lookupThrottle.update({
    where,
    data: {
      attempts: attempts + 1, failures, lockedUntil: null,
      ...(reset ? { windowStartedAt: now, expiresAt } : {}),
    },
  });
  return { allowed: true as const, where, failures };
}

async function recordFailure(
  tx: Prisma.TransactionClient,
  counter: Awaited<ReturnType<typeof bucket>>,
  now: Date,
) {
  if (!counter.allowed || counter.failures === undefined) return;
  const failures = counter.failures + 1;
  const lockedUntil = failures >= failureLimit ? new Date(now.getTime() + lockMs) : undefined;
  await tx.lookupThrottle.update({
    where: counter.where, data: { failures, ...(lockedUntil ? { lockedUntil, expiresAt: lockedUntil } : {}) },
  });
}

export function lookupRoutes(db: PrismaClient, secret: Uint8Array, clock = () => new Date()) {
  const router = Router();
  const digest = (scope: LookupScope, value: string) => createHmac('sha256', secret)
    .update(scope).update('\0').update(value).digest('hex');

  router.post('/lookup', async (request, response) => {
    const address = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    const ipKey = digest('IP', address.replace(/^::ffff:/i, ''));
    const studentKey = identifiers.safeParse(request.body);
    const input = lookupInput.safeParse(request.body);
    const result = await db.$transaction(async (tx) => {
      const now = clock();
      const ip = await bucket(tx, 'IP', ipKey, now);
      if (!ip.allowed) return null;
      const studentCounter = studentKey.success ? await bucket(tx, 'STUDENT',
        digest('STUDENT', studentKey.data.institutionId + ':' + studentKey.data.rollNumber), now) : null;
      if (studentCounter && !studentCounter.allowed) return null;
      const student = input.success ? await tx.student.findFirst({
        where: {
          institutionId: input.data.institutionId, rollNumber: input.data.rollNumber,
          institution: { status: 'APPROVED' }, application: { status: 'ADMITTED', dateOfBirth: input.data.dateOfBirth },
        },
        select: {
          id: true, institutionId: true, status: true, rollNumber: true,
        },
      }) : null;
      if (!student || !input.success) {
        await recordFailure(tx, ip, now);
        if (studentCounter) await recordFailure(tx, studentCounter, now);
        return null;
      }
      if (studentCounter?.failures) {
        await tx.lookupThrottle.update({ where: studentCounter.where, data: { failures: 0 } });
      }
      const institution = await tx.institution.findUniqueOrThrow({
        where: { id: student.institutionId }, select: { name: true },
      });
      const days = await tx.dailyRecord.findMany({
        where: { institutionId: student.institutionId, studentId: student.id },
        select: daySelect, orderBy: { recordDate: 'desc' },
        skip: (input.data.page - 1) * rowsPerPage, take: rowsPerPage + 1,
      });
      return {
        institution: institution.name, rollNumber: student.rollNumber,
        enrollmentStatus: student.status, admissionStatus: 'ADMITTED',
        items: days.slice(0, rowsPerPage), hasMore: days.length > rowsPerPage,
      };
    });
    if (!result) {
      response.status(404).json(mismatch);
      return;
    }
    response.json(result);
  });
  return router;
}
