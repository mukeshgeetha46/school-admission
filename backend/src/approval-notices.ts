import { Router } from 'express';
import PDFDocument from 'pdfkit';
import { requireRole } from './auth.js';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';
import { HttpError, pageInput, parse, uuid } from './http.js';

const noticeSelect = {
  id: true, createdAt: true,
  application: { select: {
    id: true, studentName: true,
    institution: { select: { name: true } },
    targetClass: { select: { name: true } },
    targetCourse: { select: { name: true } },
  } },
} satisfies Prisma.AuditEventSelect;

function approvalScope(applicantId: string): Prisma.AuditEventWhereInput {
  return {
    action: 'UPDATED',
    changes: { path: ['status', 'to'], equals: 'APPROVED' },
    application: { is: { applicantId, source: 'ONLINE', status: { in: ['APPROVED', 'ADMITTED'] } } },
  };
}

export function approvalNoticeRoutes(db: PrismaClient) {
  const router = Router();

  router.get('/applicant/approval-notices', async (request, response) => {
    const account = requireRole(response, 'APPLICANT');
    const { page, limit } = parse(pageInput, request.query);
    const notices = await db.auditEvent.findMany({
      where: approvalScope(account.id), select: noticeSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit + 1,
    });
    response.json({ items: notices.slice(0, limit), hasMore: notices.length > limit });
  });

  router.get('/applicant/approval-notices/:id/letter', async (request, response, next) => {
    const account = requireRole(response, 'APPLICANT');
    const id = parse(uuid, request.params.id);
    const notice = await db.auditEvent.findFirst({
      where: { id, ...approvalScope(account.id) }, select: noticeSelect,
    });
    const application = notice?.application;
    if (!notice || !application) throw new HttpError(404, 'Approval notice not found.');

    const approvedOn = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(notice.createdAt);
    const target = application.targetClass?.name ?? application.targetCourse?.name;
    const pdf = new PDFDocument({ size: 'A4', margin: 56, info: { Title: 'Admission approval notice' } });
    pdf.on('error', next);
    response.attachment('admission-approval.pdf');
    pdf.pipe(response);
    pdf.font('Helvetica-Bold').fontSize(14).fillColor('#135c4d').text(application.institution.name);
    pdf.moveDown(0.75).fontSize(30).fillColor('#162238').text('Admission approval notice');
    pdf.moveDown().fontSize(14).fillColor('#135c4d').text('APPROVED');
    pdf.moveDown().font('Helvetica').fontSize(12).fillColor('#162238').text(
      'The institution has approved the admission application described below.',
    );
    pdf.moveDown();
    const fields = [
      ['Student', application.studentName],
      ...(target ? [['Class or course', target]] : []),
      ['Decision date', approvedOn],
      ['Application reference', application.id],
    ];
    for (const [label, value] of fields) {
      pdf.font('Helvetica-Bold').text(label).font('Helvetica').text(value).moveDown(0.65);
    }
    pdf.moveDown().fontSize(11).fillColor('#475569').text(
      'The institution will confirm enrollment and issue a roll number when admission is complete.',
    );
    pdf.end();
  });

  return router;
}
