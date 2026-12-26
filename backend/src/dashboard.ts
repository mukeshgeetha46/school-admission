import { Router } from 'express';
import { requireRole } from './auth.js';
import type { PrismaClient } from './generated/prisma/client.js';

export function dashboardRoutes(db: PrismaClient) {
  const router = Router();
  router.get('/admin/dashboard', async (_request, response) => {
    requireRole(response, 'ADMIN');
    const [institutions, applications, students] = await Promise.all([
      db.institution.count(), db.application.count(), db.student.count(),
    ]);
    response.json({ institutions, applications, students });
  });
  return router;
}
