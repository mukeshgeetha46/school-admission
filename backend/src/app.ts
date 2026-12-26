import express from 'express';
import helmet from 'helmet';
import { academicRoutes } from './academics.js';
import { admissionRoutes } from './admissions.js';
import { approvalNoticeRoutes } from './approval-notices.js';
import { createAuth } from './auth.js';
import type { AuthConfig } from './config.js';
import { dailyRoutes } from './daily.js';
import { dashboardRoutes } from './dashboard.js';
import { documentRoutes } from './documents.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { errorHandler, HttpError } from './http.js';
import { institutionRoutes } from './institutions.js';
import { lookupRoutes } from './lookup.js';

export function createApp(dependencies?: {
  db: PrismaClient;
  auth: AuthConfig;
  storage?: string;
  lookupSecret: Uint8Array;
  lookupClock?: () => Date;
  trustedProxies?: string[];
}) {
  const app = express();
  app.disable('x-powered-by');
  if (dependencies?.trustedProxies?.length) app.set('trust proxy', dependencies.trustedProxies);
  app.use(helmet());
  app.use('/api/institution/daily', express.json({ limit: '7mb' }));
  app.use(express.json({ limit: '128kb' }));
  app.use('/api', (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok' });
  });

  if (dependencies) {
    const auth = createAuth(dependencies.db, dependencies.auth);
    app.use('/api/auth', auth.router);
    app.use('/api', institutionRoutes(dependencies.db, auth.authenticate));
    app.use('/api', academicRoutes(dependencies.db, auth.authenticate));
    app.use('/api', admissionRoutes(dependencies.db, auth.authenticate));
    app.use('/api', approvalNoticeRoutes(dependencies.db));
    app.use('/api', documentRoutes(dependencies.db, auth.authenticate, dependencies.storage ?? 'storage/documents'));
    app.use('/api', dailyRoutes(dependencies.db, auth.authenticate));
    app.use('/api', lookupRoutes(dependencies.db, dependencies.lookupSecret, dependencies.lookupClock));
    app.use('/api', dashboardRoutes(dependencies.db));
  }
  app.use('/api', () => { throw new HttpError(404, 'Endpoint not found.'); });
  app.use(errorHandler);
  return app;
}
