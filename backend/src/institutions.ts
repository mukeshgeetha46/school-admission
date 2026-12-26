import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { approvedInstitution, requireRole, userSelect } from './auth.js';
import type { InstitutionStatus, PrismaClient } from './generated/prisma/client.js';
import { HttpError, pageInput, parse, uuid } from './http.js';

const allowedTransitions: Record<InstitutionStatus, readonly InstitutionStatus[]> = {
  PENDING: ['APPROVED', 'REJECTED'],
  APPROVED: ['DISABLED'],
  REJECTED: ['APPROVED', 'DISABLED'],
  DISABLED: ['APPROVED'],
};

export function institutionRoutes(db: PrismaClient, authenticate: RequestHandler) {
  const router = Router();
  const fields = { id: true, name: true, type: true, status: true, reviewedAt: true, createdAt: true } as const;

  router.get('/institutions', async (request, response) => {
    const { page, limit, type, search } = parse(pageInput.extend({
      type: z.enum(['SCHOOL', 'COLLEGE']).optional(), search: z.string().trim().max(100).optional(),
    }), request.query);
    const items = await db.institution.findMany({
      where: { status: 'APPROVED', type, name: search ? { contains: search, mode: 'insensitive' } : undefined },
      select: { id: true, name: true, type: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * limit, take: limit + 1,
    });
    response.json({ items: items.slice(0, limit), hasMore: items.length > limit });
  });

  router.get('/institution/workspace', authenticate, (_request, response) => {
    response.json({ institution: approvedInstitution(response).institution });
  });

  router.use('/admin', authenticate, (_request, response, next) => {
    requireRole(response, 'ADMIN');
    next();
  });

  router.get('/admin/institutions', async (request, response) => {
    const { page, limit, status } = parse(pageInput.extend({
      status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'DISABLED']).optional(),
    }), request.query);
    const items = await db.institution.findMany({
      where: { status }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: fields,
      skip: (page - 1) * limit, take: limit + 1,
    });
    response.json({ items: items.slice(0, limit), hasMore: items.length > limit });
  });

  router.patch('/admin/institutions/:id/status', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const { status } = parse(z.object({ status: z.enum(['APPROVED', 'REJECTED', 'DISABLED']) }).strict(), request.body);
    const admin = requireRole(response, 'ADMIN');
    const current = await db.institution.findUnique({ where: { id }, select: fields });
    if (!current) throw new HttpError(404, 'Institution not found.');
    if (current.status === status) {
      response.json({ institution: current });
      return;
    }
    if (!allowedTransitions[current.status].includes(status)) throw new HttpError(409, 'Invalid status transition.');
    const update = await db.institution.updateManyAndReturn({
      where: { id, status: current.status }, data: { status, reviewedById: admin.id, reviewedAt: new Date() },
      select: fields,
    });
    if (!update.length) throw new HttpError(409, 'The institution status changed. Reload and try again.');
    response.json({ institution: update[0] });
  });

  router.get('/admin/users', async (request, response) => {
    const { page, limit } = parse(pageInput, request.query);
    const items = await db.user.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: userSelect,
      skip: (page - 1) * limit, take: limit + 1,
    });
    response.json({ items: items.slice(0, limit), hasMore: items.length > limit });
  });

  router.patch('/admin/users/:id', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const { isActive } = parse(z.object({ isActive: z.boolean() }).strict(), request.body);
    if (id === requireRole(response, 'ADMIN').id) throw new HttpError(409, 'You cannot change your own account status.');
    const user = await db.$transaction(async (tx) => {
      const current = await tx.user.findUnique({ where: { id }, select: { id: true } });
      if (!current) throw new HttpError(404, 'User not found.');
      const updated = await tx.user.update({ where: { id }, data: { isActive }, select: userSelect });
      if (!isActive) await tx.refreshSession.updateMany({
        where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() },
      });
      return updated;
    });
    response.json({ user });
  });

  return router;
}
