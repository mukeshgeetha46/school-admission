import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Router, type RequestHandler } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import multer from 'multer';
import { applicationScope } from './admissions.js';
import { actor } from './auth.js';
import type { DocumentKind, PrismaClient } from './generated/prisma/client.js';
import { HttpError, parse, uuid } from './http.js';

const maxBytes = 10 * 1024 * 1024;
const formats = new Map<string, DocumentKind>([['pdf', 'PDF'], ['jpg', 'JPEG'], ['png', 'PNG']]);
const contentTypes = { PDF: 'application/pdf', JPEG: 'image/jpeg', PNG: 'image/png' };
const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1, fields: 0, parts: 1 },
}).single('document');

export function documentRoutes(db: PrismaClient, authenticate: RequestHandler, storage: string) {
  const router = Router();
  const root = resolve(storage);

  router.post('/applications/:id/documents', authenticate, async (request, response, next) => {
    const id = parse(uuid, request.params.id);
    const account = actor(response);
    const conditions = account.role === 'APPLICANT'
      ? { id, applicantId: account.id, status: 'DRAFT' as const }
      : { ...applicationScope(response), id, source: 'WALK_IN' as const };
    if (account.role === 'ADMIN') throw new HttpError(403, 'You do not have access.');
    const application = await db.application.findFirst({
      where: { ...conditions, institution: { status: 'APPROVED' } }, select: { institutionId: true },
    });
    if (!application) throw new HttpError(404, 'Application not found.');
    response.locals.uploadApplication = { id, institutionId: application.institutionId, conditions };
    upload(request, response, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        const tooLarge = error.code === 'LIMIT_FILE_SIZE';
        next(new HttpError(tooLarge ? 413 : 400, tooLarge ? 'Documents are limited to 10 MiB.' : 'Upload one document.'));
      } else if (error) {
        next(new HttpError(400, 'Invalid document upload.'));
      } else {
        next();
      }
    });
  }, async (request, response) => {
    const { id, institutionId, conditions } = response.locals.uploadApplication;
    const file = request.file;
    if (!file?.size) throw new HttpError(400, 'Choose a PDF, JPG, or PNG.');
    const detected = await fileTypeFromBuffer(file.buffer).catch(() => undefined);
    const kind = detected && formats.get(detected.ext);
    if (!kind) throw new HttpError(400, 'Choose a PDF, JPG, or PNG.');
    const originalName = file.originalname.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 255);
    const storageKey = randomUUID();
    const path = join(root, storageKey);
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(path, file.buffer, { flag: 'wx', mode: 0o600 });
    try {
      const document = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Application" WHERE id = ${id}::uuid AND "institutionId" = ${institutionId}::uuid FOR UPDATE`;
        const application = await tx.application.findFirst({
          where: { ...conditions, institution: { status: 'APPROVED' } }, select: { id: true },
        });
        if (!application) throw new HttpError(404, 'Application not found.');
        return tx.applicationDocument.create({
          data: {
            institutionId, applicationId: id, uploadedById: actor(response).id,
            storageKey, originalName, kind, sizeBytes: file.size,
          },
          select: { id: true, originalName: true, kind: true, sizeBytes: true },
        });
      });
      response.status(201).json({ document });
    } catch (error) {
      await unlink(path).catch(() => undefined);
      throw error;
    }
  });

  router.get('/documents/:id', authenticate, async (request, response, next) => {
    const id = parse(uuid, request.params.id);
    const document = await db.applicationDocument.findFirst({
      where: { id, application: applicationScope(response) },
      select: { storageKey: true, originalName: true, kind: true },
    });
    if (!document) throw new HttpError(404, 'Document not found.');
    response.attachment(document.originalName);
    response.type(contentTypes[document.kind]);
    response.sendFile(document.storageKey, { root, dotfiles: 'deny', acceptRanges: false }, (error) => {
      if (error) next(new HttpError(404, 'Document not found.'));
    });
  });
  return router;
}
