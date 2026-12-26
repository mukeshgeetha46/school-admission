import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { dateValue, studentSelect, writeAudit } from './admissions.js';
import { approvedInstitution, requireRole } from './auth.js';
import { Prisma, type PrismaClient } from './generated/prisma/client.js';
import { HttpError, pageInput, parse, uuid } from './http.js';

export const daySelect = {
  recordDate: true, attendance: true, homework: true, classwork: true, activities: true, behaviour: true,
  marks: {
    orderBy: [{ subject: 'asc' }, { assessment: 'asc' }],
    select: { subject: true, assessment: true, score: true, maxScore: true },
  },
} satisfies Prisma.DailyRecordSelect;

const groupInput = z.object({
  groupKind: z.enum(['CLASS', 'SECTION', 'SEMESTER']), groupId: uuid, recordDate: dateValue,
}).strict();
const textValue = z.string().trim().max(4000).nullable().optional();
const pointValue = z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, 'Use a score with up to two decimal places.')
  .transform((value) => new Prisma.Decimal(value));
const markInput = z.object({
  subject: z.string().trim().min(1).max(120), assessment: z.string().trim().min(1).max(120),
  score: pointValue, maxScore: pointValue,
}).strict().refine((mark) => mark.maxScore.gt(0) && mark.score.lte(mark.maxScore), 'Score must be at most the positive maximum.');
const rowInput = z.object({
  studentId: uuid, attendance: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']).nullable().optional(),
  homework: textValue, classwork: textValue, activities: textValue, behaviour: textValue,
  marks: z.array(markInput).max(20).optional(),
}).strict().refine((row) => {
  const keys = (row.marks ?? []).map((mark) => JSON.stringify([mark.subject, mark.assessment]));
  return new Set(keys).size === keys.length;
}, 'Duplicate assessment in a student record.');
const bulkInput = groupInput.extend({
  rows: z.array(rowInput).min(1).max(50).refine(
    (rows) => new Set(rows.map((row) => row.studentId)).size === rows.length, 'Duplicate student in roster.',
  ),
});

function rosterScope(
  institution: { id: string; type: 'SCHOOL' | 'COLLEGE' },
  group: Pick<z.infer<typeof groupInput>, 'groupKind' | 'groupId'>,
): Prisma.StudentWhereInput {
  if ((institution.type === 'COLLEGE') !== (group.groupKind === 'SEMESTER')) {
    throw new HttpError(400, 'Group type does not match the institution.');
  }
  const where = { institutionId: institution.id, status: 'ACTIVE' as const };
  switch (group.groupKind) {
    case 'CLASS': return { ...where, schoolSection: { classId: group.groupId } };
    case 'SECTION': return { ...where, schoolSectionId: group.groupId };
    case 'SEMESTER': return { ...where, collegeSemesterId: group.groupId };
  }
}

const linkedStudentSelect = { ...studentSelect, institution: { select: { name: true } } } satisfies Prisma.StudentSelect;

export function dailyRoutes(db: PrismaClient, authenticate: RequestHandler) {
  const router = Router();

  router.get('/institution/daily', authenticate, async (request, response) => {
    const { institution } = approvedInstitution(response);
    const { page, limit, ...group } = parse(pageInput.extend(groupInput.shape), request.query);
    const students = await db.student.findMany({
      where: rosterScope(institution, group),
      select: { id: true, rollNumber: true, application: { select: { studentName: true } },
        dailyRecords: { where: { recordDate: group.recordDate }, select: daySelect, take: 1 } },
      orderBy: [{ application: { studentName: 'asc' } }, { id: 'asc' }],
      skip: (page - 1) * limit, take: limit + 1,
    });
    response.json({ items: students.slice(0, limit), hasMore: students.length > limit });
  });

  router.put('/institution/daily', authenticate, async (request, response) => {
    const { account, institution } = approvedInstitution(response);
    const { rows, recordDate, ...group } = parse(bulkInput, request.body);
    const ids = rows.map((row) => row.studentId).sort();
    const institutionId = institution.id;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Student"
        WHERE "institutionId" = ${institutionId}::uuid
          AND id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
        ORDER BY id FOR UPDATE`;
      const count = await tx.student.count({ where: { ...rosterScope(institution, group), id: { in: ids } } });
      if (count !== ids.length) throw new HttpError(400, 'One or more students are outside the selected group.');

      for (const row of rows) {
        const { studentId, marks, ...data } = row;
        const existing = await tx.dailyRecord.findUnique({
          where: { institutionId_studentId_recordDate: { institutionId, studentId, recordDate } },
        });
        const modifiedFields = Object.entries(data)
          .filter(([key, value]) => value !== undefined && existing?.[key as keyof typeof data] !== value)
          .map(([key]) => key);
        if (!modifiedFields.length && !marks?.length) continue;
        const day = existing
          ? modifiedFields.length ? await tx.dailyRecord.update({ where: { id: existing.id }, data }) : existing
          : await tx.dailyRecord.create({ data: { institutionId, studentId, recordDate, ...data } });
        if (!existing || modifiedFields.length) {
          await writeAudit(tx, account.id, institutionId, { dailyRecordId: day.id }, existing ? 'UPDATED' : 'CREATED', {
            fields: modifiedFields,
            ...(data.attendance !== undefined && data.attendance !== existing?.attendance
              ? { attendance: { from: existing?.attendance ?? null, to: data.attendance } } : {}),
          });
        }
        for (const mark of marks ?? []) {
          const key = { institutionId, dailyRecordId: day.id, subject: mark.subject, assessment: mark.assessment };
          const previous = await tx.mark.findUnique({ where: { institutionId_dailyRecordId_subject_assessment: key } });
          if (previous?.score.eq(mark.score) && previous.maxScore.eq(mark.maxScore)) continue;
          const saved = previous
            ? await tx.mark.update({ where: { id: previous.id }, data: { score: mark.score, maxScore: mark.maxScore } })
            : await tx.mark.create({ data: { ...key, score: mark.score, maxScore: mark.maxScore } });
          await writeAudit(tx, account.id, institutionId, { markId: saved.id }, previous ? 'UPDATED' : 'CREATED', {
            from: previous ? { score: previous.score.toString(), maxScore: previous.maxScore.toString() } : null,
            to: { score: saved.score.toString(), maxScore: saved.maxScore.toString() },
          });
        }
      }
    }, { timeout: 30000 });
    response.status(204).end();
  });

  router.get('/applicant/students', async (request, response) => {
    const account = requireRole(response, 'APPLICANT');
    const { page, limit } = parse(pageInput, request.query);
    const where = { links: { some: { userId: account.id } } };
    const [items, total] = await Promise.all([
      db.student.findMany({
        where, select: linkedStudentSelect, orderBy: [{ admittedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit, take: limit + 1,
      }),
      db.student.count({ where }),
    ]);
    response.json({ items: items.slice(0, limit), total, hasMore: items.length > limit });
  });

  router.get('/applicant/students/:id/daily', async (request, response) => {
    const account = requireRole(response, 'APPLICANT');
    const id = parse(uuid, request.params.id);
    const { page, limit } = parse(pageInput, request.query);
    const student = await db.student.findFirst({
      where: { id, links: { some: { userId: account.id } } },
      select: linkedStudentSelect,
    });
    if (!student) throw new HttpError(404, 'Student not found.');
    const items = await db.dailyRecord.findMany({
      where: { institutionId: student.institutionId, studentId: student.id }, select: daySelect,
      orderBy: { recordDate: 'desc' }, skip: (page - 1) * limit, take: limit + 1,
    });
    response.json({ student, items: items.slice(0, limit), hasMore: items.length > limit });
  });

  return router;
}
