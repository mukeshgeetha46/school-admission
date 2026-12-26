import { createHash, randomBytes } from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { actor, approvedInstitution, requireRole } from './auth.js';
import { Prisma, type ApplicationStatus, type InstitutionType, type PrismaClient } from './generated/prisma/client.js';
import { HttpError, pageInput, parse, uuid } from './http.js';

export const dateValue = z.iso.date().transform((value) => new Date(value + 'T00:00:00.000Z'));
const dateOfBirth = dateValue.refine((value) => value <= new Date() && value.getUTCFullYear() >= 1900, 'Enter a valid date of birth.');
const person = { studentName: z.string().trim().min(1).max(160), dateOfBirth };
const optionalLine = (length: number) => z.string().trim().max(length)
  .transform((value) => value || null).nullable().optional();
const optionalAmount = z.string().trim().refine(
  (value) => value === '' || /^\d{1,10}(\.\d{1,2})?$/.test(value),
  'Enter a nonnegative amount with up to two decimal places.',
).transform((value) => value || null).nullable().optional();
const extraFormInput = z.object({
  guardianName: optionalLine(160),
  caste: optionalLine(120),
  occupation: optionalLine(120),
  qualification: optionalLine(120),
  income: optionalAmount,
  admissionFee: optionalAmount,
  tuitionFee: optionalAmount,
  guardianSignature: optionalLine(160),
  temporaryAddress: optionalLine(500),
  permanentAddress: optionalLine(500),
}).strict();
const officeReviewInput = z.object({
  registrationFee: optionalAmount,
  committeeReport: optionalLine(4000),
  principalSignature: optionalLine(160),
}).strict();
const applicationInput = z.object({
  ...person, targetId: uuid, subject: z.enum(['CHILD', 'SELF']), submit: z.boolean().default(false),
  form: extraFormInput.optional(),
}).strict();
const walkInInput = z.object({ ...person, targetId: uuid, placementId: uuid }).strict();

export const applicationInclude = {
  institution: { select: { id: true, name: true, type: true } },
  targetClass: { select: { name: true } },
  targetCourse: { select: { name: true } },
  student: { select: { id: true, rollNumber: true, status: true } },
  documents: { select: { id: true, originalName: true, kind: true, sizeBytes: true } },
} satisfies Prisma.ApplicationInclude;

export const studentSelect = {
  id: true, rollNumber: true, status: true, institutionId: true, admittedAt: true,
  application: { select: { id: true, studentName: true, dateOfBirth: true } },
  schoolSection: { select: { id: true, name: true, schoolClass: { select: { id: true, name: true } } } },
  collegeSemester: { select: {
    id: true, number: true, collegeYear: { select: { number: true, course: { select: { name: true } } } },
  } },
} satisfies Prisma.StudentSelect;

export function applicationScope(response: Response): Prisma.ApplicationWhereInput {
  const account = actor(response);
  if (account.role === 'ADMIN') return {};
  if (account.role === 'APPLICANT') return { applicantId: account.id };
  const { institution } = approvedInstitution(response);
  return { institutionId: institution.id, status: { not: 'DRAFT' } };
}

function validateSubject(subject: 'CHILD' | 'SELF', type: InstitutionType, birth: Date) {
  if (subject === 'CHILD') return;
  const ageThreshold = new Date();
  const currentYear = ageThreshold.getUTCFullYear();
  ageThreshold.setUTCFullYear(currentYear - 18);
  if (type !== 'COLLEGE' || birth > ageThreshold) throw new HttpError(400, 'Only adults can apply for themselves at a college.');
}

function targetFields(type: InstitutionType, targetId: string) {
  return type === 'SCHOOL' ? { targetClassId: targetId, targetCourseId: null }
    : { targetClassId: null, targetCourseId: targetId };
}

function inviteDigest(code: string) {
  return createHash('sha256').update(code).digest('hex');
}

export async function writeAudit(
  tx: Prisma.TransactionClient,
  accountId: string,
  institutionId: string,
  target: { applicationId: string } | { dailyRecordId: string } | { markId: string },
  action: 'CREATED' | 'UPDATED',
  changes: Prisma.InputJsonValue,
) {
  await tx.auditEvent.create({ data: { actorId: accountId, institutionId, ...target, action, changes } });
}

async function placement(
  tx: Prisma.TransactionClient,
  institutionId: string,
  type: InstitutionType,
  id: string,
  targetId?: string,
) {
  if (type === 'SCHOOL') {
    const section = await tx.schoolSection.findFirst({
      where: { id, institutionId, classId: targetId }, select: { id: true },
    });
    if (section) return { schoolSectionId: section.id, collegeSemesterId: null };
  } else {
    const semester = await tx.collegeSemester.findFirst({
      where: { id, institutionId, collegeYear: { courseId: targetId } }, select: { id: true },
    });
    if (semester) return { schoolSectionId: null, collegeSemesterId: semester.id };
  }
  throw new HttpError(400, 'Select a valid placement in your institution.');
}

async function enroll(
  tx: Prisma.TransactionClient,
  application: Prisma.ApplicationGetPayload<Record<never, never>>,
  placementId: string,
  actorId: string,
) {
  const { institutionId, institutionType, id: applicationId } = application;
  const target = application.targetClassId ?? application.targetCourseId;
  if (!target) throw new HttpError(409, 'This application has no academic target.');
  const group = await placement(tx, institutionId, institutionType, placementId, target);
  const counter = await tx.institution.update({
    where: { id: institutionId, status: 'APPROVED' },
    data: { nextRoll: { increment: 1 } },
    select: { nextRoll: true },
  });
  const student = await tx.student.create({
    data: { institutionId, institutionType, applicationId, ...group, rollNumber: String(counter.nextRoll - 1) },
  });
  if (application.applicantId) {
    await tx.studentLink.create({
      data: {
        institutionId, studentId: student.id, userId: application.applicantId,
        relationship: application.subject === 'SELF' ? 'SELF' : 'PARENT',
      },
    });
  }
  await writeAudit(tx, actorId, institutionId, { applicationId }, 'UPDATED', {
    status: { from: application.source === 'ONLINE' ? 'APPROVED' : null, to: 'ADMITTED' },
    rollNumber: student.rollNumber, ...group,
  });
  return student;
}

const transitions: Partial<Record<ApplicationStatus, ApplicationStatus[]>> = {
  SUBMITTED: ['UNDER_REVIEW', 'REJECTED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
};

export function admissionRoutes(db: PrismaClient, authenticate: RequestHandler) {
  const router = Router();
  const inviteThrottle = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many attempts. Try again later.' },
  });
  router.use('/applicant', authenticate, (_request, response, next) => {
    requireRole(response, 'APPLICANT');
    next();
  });
  router.use('/institution/applications', authenticate, (_request, response, next) => {
    approvedInstitution(response);
    next();
  });
  router.use('/institution/students', authenticate, (_request, response, next) => {
    approvedInstitution(response);
    next();
  });

  router.get(['/applicant/applications', '/institution/applications', '/admin/applications'], async (request, response) => {
    const staff = actor(response).role === 'INSTITUTION';
    const { page, limit, status } = staff
      ? parse(pageInput.extend({ status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'ADMITTED']).optional() }), request.query)
      : { ...parse(pageInput, request.query), status: undefined };
    const where = { ...applicationScope(response), ...(status ? { status } : {}) };
    const [items, total] = await Promise.all([
      db.application.findMany({
        where, include: applicationInclude, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit, take: limit + 1,
      }),
      staff ? db.application.count({ where }) : undefined,
    ]);
    response.json({ items: items.slice(0, limit), hasMore: items.length > limit, total });
  });

  router.get(['/applicant/applications/:id', '/institution/applications/:id'], async (request, response) => {
    const id = parse(uuid, request.params.id);
    const application = await db.application.findFirst({
      where: { ...applicationScope(response), id }, include: applicationInclude,
    });
    if (!application) throw new HttpError(404, 'Application not found.');
    response.json({ application });
  });

  router.post('/applicant/applications', async (request, response) => {
    const input = parse(applicationInput.extend({ institutionId: uuid }), request.body);
    const account = actor(response);
    const institution = await db.institution.findFirst({
      where: { id: input.institutionId, status: 'APPROVED' }, select: { id: true, type: true },
    });
    if (!institution) throw new HttpError(404, 'Institution not found.');
    validateSubject(input.subject, institution.type, input.dateOfBirth);
    const application = await db.$transaction(async (tx) => {
      const created = await tx.application.create({
        data: {
          institutionId: institution.id, institutionType: institution.type, applicantId: account.id,
          source: 'ONLINE', subject: input.subject, studentName: input.studentName, dateOfBirth: input.dateOfBirth,
          ...input.form,
          ...targetFields(institution.type, input.targetId),
          ...(input.submit ? { status: 'SUBMITTED', submittedAt: new Date() } : {}),
        },
      });
      await writeAudit(tx, account.id, institution.id, { applicationId: created.id }, 'CREATED', {
        status: created.status, targetId: input.targetId, subject: input.subject,
      });
      return created;
    });
    response.status(201).json({
      application: await db.application.findUniqueOrThrow({ where: { id: application.id }, include: applicationInclude }),
    });
  });

  router.patch('/applicant/applications/:id', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const input = parse(applicationInput, request.body);
    const account = actor(response);
    const application = await db.$transaction(async (tx) => {
      const current = await tx.application.findFirst({ where: { id, applicantId: account.id } });
      if (!current) throw new HttpError(404, 'Application not found.');
      validateSubject(input.subject, current.institutionType, input.dateOfBirth);
      const updated = await tx.application.update({
        where: { id, applicantId: account.id, status: 'DRAFT', institution: { status: 'APPROVED' } },
        data: {
          studentName: input.studentName, dateOfBirth: input.dateOfBirth, subject: input.subject,
          ...input.form,
          ...targetFields(current.institutionType, input.targetId),
          ...(input.submit ? { status: 'SUBMITTED', submittedAt: new Date() } : {}),
        },
      });
      await writeAudit(tx, account.id, updated.institutionId, { applicationId: id }, 'UPDATED', {
        targetId: { from: current.targetClassId ?? current.targetCourseId, to: input.targetId },
        subject: { from: current.subject, to: input.subject },
        studentNameChanged: current.studentName !== input.studentName,
        dateOfBirthChanged: current.dateOfBirth.getTime() !== input.dateOfBirth.getTime(),
        ...(input.form ? { formFields: Object.keys(input.form) } : {}),
        ...(input.submit ? { status: { from: 'DRAFT', to: 'SUBMITTED' } } : {}),
      });
      return updated;
    });
    response.json({
      application: await db.application.findUniqueOrThrow({ where: { id: application.id }, include: applicationInclude }),
    });
  });

  router.post('/applicant/applications/:id/submit', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const account = actor(response);
    const application = await db.$transaction(async (tx) => {
      const updated = await tx.application.update({
        where: { id, applicantId: account.id, status: 'DRAFT', institution: { status: 'APPROVED' } },
        data: { status: 'SUBMITTED', submittedAt: new Date() },
      });
      await writeAudit(tx, account.id, updated.institutionId, { applicationId: id }, 'UPDATED', {
        status: { from: 'DRAFT', to: 'SUBMITTED' },
      });
      return updated;
    });
    response.json({
      application: await db.application.findUniqueOrThrow({ where: { id: application.id }, include: applicationInclude }),
    });
  });

  router.patch('/institution/applications/:id/status', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const { status } = parse(z.object({ status: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED']) }).strict(), request.body);
    const { account, institution } = approvedInstitution(response);
    const application = await db.$transaction(async (tx) => {
      const current = await tx.application.findFirst({ where: { ...applicationScope(response), id }, select: { status: true } });
      if (!current) throw new HttpError(404, 'Application not found.');
      if (!transitions[current.status]?.includes(status)) throw new HttpError(409, 'Invalid application status transition.');
      const updated = await tx.application.update({
        where: { id, institutionId: institution.id, status: current.status },
        data: { status },
      });
      await writeAudit(tx, account.id, institution.id, { applicationId: id }, 'UPDATED', {
        status: { from: current.status, to: status },
      });
      return updated;
    });
    response.json({
      application: await db.application.findUniqueOrThrow({ where: { id: application.id }, include: applicationInclude }),
    });
  });

  router.get('/institution/applications/:id/office-review', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const application = await db.application.findFirst({
      where: { ...applicationScope(response), id },
      select: { officeReview: { select: { registrationFee: true, committeeReport: true, principalSignature: true } } },
    });
    if (!application) throw new HttpError(404, 'Application not found.');
    response.json({ review: application.officeReview });
  });

  router.put('/institution/applications/:id/office-review', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const fields = parse(officeReviewInput, request.body);
    const { account, institution } = approvedInstitution(response);
    const review = await db.$transaction(async (tx) => {
      const application = await tx.application.findFirst({
        where: { ...applicationScope(response), id }, select: { id: true },
      });
      if (!application) throw new HttpError(404, 'Application not found.');
      const key = { institutionId: institution.id, applicationId: id };
      const updated = await tx.applicationOfficeReview.upsert({
        where: { institutionId_applicationId: key },
        create: { ...key, ...fields },
        update: fields,
        select: { registrationFee: true, committeeReport: true, principalSignature: true },
      });
      await writeAudit(tx, account.id, institution.id, { applicationId: id }, 'UPDATED', {
        officeReviewFields: Object.keys(fields),
      });
      return updated;
    });
    response.json({ review });
  });

  router.post('/institution/applications/:id/admit', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const { placementId } = parse(z.object({ placementId: uuid }).strict(), request.body);
    const { account, institution } = approvedInstitution(response);
    const student = await db.$transaction(async (tx) => {
      const application = await tx.application.update({
        where: { id, institutionId: institution.id, status: 'APPROVED' },
        data: { status: 'ADMITTED' },
      });
      return enroll(tx, application, placementId, account.id);
    });
    response.status(201).json({
      student: await db.student.findUniqueOrThrow({ where: { id: student.id }, select: studentSelect }),
    });
  });

  router.post('/institution/applications/walk-in', async (request, response) => {
    const input = parse(walkInInput, request.body);
    const { account, institution } = approvedInstitution(response);
    const code = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const student = await db.$transaction(async (tx) => {
      const created = await tx.application.create({ data: {
        institutionId: institution.id, institutionType: institution.type, source: 'WALK_IN',
        subject: 'CHILD', status: 'ADMITTED', studentName: input.studentName, dateOfBirth: input.dateOfBirth,
        ...targetFields(institution.type, input.targetId),
      } });
      await writeAudit(tx, account.id, institution.id, { applicationId: created.id }, 'CREATED', { source: 'WALK_IN' });
      const admitted = await enroll(tx, created, input.placementId, account.id);
      await tx.studentInvite.create({ data: {
        studentId: admitted.id, institutionId: institution.id, issuedById: account.id, tokenDigest: inviteDigest(code), expiresAt,
      } });
      return admitted;
    });
    response.status(201).json({
      student: await db.student.findUniqueOrThrow({ where: { id: student.id }, select: studentSelect }),
      invite: { code, expiresAt },
    });
  });

  router.post('/applicant/invites/redeem', inviteThrottle, async (request, response) => {
    const { code } = parse(z.object({ code: z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(), request.body);
    const account = actor(response);
    await db.$transaction(async (tx) => {
      const now = new Date();
      const invites = await tx.studentInvite.updateManyAndReturn({
        where: {
          tokenDigest: inviteDigest(code), redeemedAt: null, expiresAt: { gt: now },
          student: { institution: { status: 'APPROVED' } },
        }, data: { redeemedById: account.id, redeemedAt: now }, select: { institutionId: true, studentId: true },
      });
      const invite = invites[0];
      if (!invite) throw new HttpError(400, 'Invalid or expired invite code.');
      const key = { ...invite, userId: account.id };
      await tx.studentLink.upsert({
        where: { userId_institutionId_studentId: key }, create: { ...key, relationship: 'PARENT' }, update: {},
      });
    });
    response.status(204).end();
  });

  router.get('/institution/students', async (request, response) => {
    const { institution } = approvedInstitution(response);
    const { page, limit, search, status } = parse(pageInput.extend({
      search: z.string().trim().max(160).optional(),
      status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    }), request.query);
    const where: Prisma.StudentWhereInput = {
      institutionId: institution.id,
      status,
      ...(search ? { OR: [
        { rollNumber: { contains: search, mode: 'insensitive' } },
        { application: { studentName: { contains: search, mode: 'insensitive' } } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      db.student.findMany({
        where, select: studentSelect, orderBy: [{ admittedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit, take: limit + 1,
      }),
      db.student.count({ where }),
    ]);
    response.json({ items: items.slice(0, limit), hasMore: items.length > limit, total });
  });

  router.patch('/institution/students/:id', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const input = parse(z.object({ placementId: uuid.optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional() })
      .strict().refine((value) => value.placementId || value.status, 'Provide a placement or status.'), request.body);
    const { account, institution } = approvedInstitution(response);
    const student = await db.$transaction(async (tx) => {
      const group = input.placementId ? await placement(tx, institution.id, institution.type, input.placementId) : {};
      const updated = await tx.student.update({
        where: { institutionId_id: { institutionId: institution.id, id } }, data: { ...group, status: input.status },
      });
      await writeAudit(tx, account.id, institution.id, { applicationId: updated.applicationId }, 'UPDATED', {
        ...(input.status ? { enrollmentStatus: input.status } : {}), ...group,
      });
      return updated;
    });
    response.json({
      student: await db.student.findUniqueOrThrow({ where: { id: student.id }, select: studentSelect }),
    });
  });

  return router;
}
