import { createHash, randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import type { AuthConfig } from './config.js';
import { Prisma, type PrismaClient, type Role } from './generated/prisma/client.js';
import { HttpError, parse, uuid } from './http.js';
import { hashPassword, verifyPassword } from './password.js';

export const userSelect = {
  id: true, email: true, name: true, role: true, isActive: true, institutionId: true,
  institution: { select: { id: true, name: true, type: true, status: true } },
} satisfies Prisma.UserSelect;

export type Account = Prisma.UserGetPayload<{ select: typeof userSelect }>;

export function actor(response: Response): Account {
  const account = response.locals.account as Account | undefined;
  if (!account) throw new HttpError(401, 'Please sign in.');
  return account;
}

export function requireRole(response: Response, role: Role): Account {
  const account = actor(response);
  if (account.role !== role) throw new HttpError(403, 'You do not have access.');
  return account;
}

export function approvedInstitution(response: Response) {
  const account = requireRole(response, 'INSTITUTION');
  if (account.institution?.status !== 'APPROVED') {
    throw new HttpError(403, 'Institution approval is required.');
  }
  return { account, institution: account.institution };
}

const accountInput = {
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(12).max(128),
};

const registerInput = z.discriminatedUnion('role', [
  z.object({ ...accountInput, role: z.literal('APPLICANT') }).strict(),
  z.object({
    ...accountInput, role: z.literal('INSTITUTION'),
    institutionName: z.string().trim().min(1).max(200),
    institutionType: z.enum(['SCHOOL', 'COLLEGE']),
  }).strict(),
]);

const loginInput = z.object({
  email: accountInput.email,
  password: z.string().min(1).max(128),
}).strict();

const tokenInput = z.object({ sub: uuid, jti: uuid, family: uuid });
const issuer = 'admissions';
const refreshCookie = 'admissions_refresh';
const accessSeconds = 10 * 60;
const refreshSeconds = 7 * 24 * 60 * 60;

function readCookie(request: Request): string | undefined {
  return request.headers.cookie?.split(';').map((entry) => entry.trim())
    .find((entry) => entry.startsWith(refreshCookie + '='))?.slice(refreshCookie.length + 1);
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function createAuth(db: PrismaClient, config: AuthConfig) {
  const router = Router();
  const cookieOptions = {
    httpOnly: true, secure: config.secureCookie, sameSite: 'strict' as const, path: '/api/auth',
  };
  const throttle = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many sign-in attempts. Try again later.' },
  });

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.post(['/', '/login', '/register', '/refresh', '/logout'], (request, _response, next) => {
    const origin = request.get('Origin');
    if (origin && origin !== config.origin) throw new HttpError(403, 'Origin is not allowed.');
    next();
  });

  async function createSession(client: Prisma.TransactionClient, userId: string, family: string, expiresAt: Date) {
    const id = randomUUID();
    const refresh = await new SignJWT({ family }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(issuer).setAudience('refresh').setSubject(userId).setJti(id).setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000)).sign(config.refreshSecret);
    await client.refreshSession.create({
      data: { id, userId, familyId: family, expiresAt, tokenDigest: digest(refresh) },
    });
    const accessToken = await new SignJWT({ family }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(issuer).setAudience('access').setSubject(userId).setJti(randomUUID()).setIssuedAt()
      .setExpirationTime(`${accessSeconds}s`).sign(config.accessSecret);
    return { accessToken, refresh, expiresAt };
  }

  function sendSession(response: Response, user: Account, session: Awaited<ReturnType<typeof createSession>>) {
    response.cookie(refreshCookie, session.refresh, { ...cookieOptions, expires: session.expiresAt });
    response.json({ user, accessToken: session.accessToken });
  }

  async function verify(token: string | undefined, audience: 'access' | 'refresh') {
    if (!token || token.length > 2048) return null;
    try {
      const result = await jwtVerify(token, audience === 'access' ? config.accessSecret : config.refreshSecret, {
        issuer, audience, algorithms: ['HS256'], typ: 'JWT', requiredClaims: ['exp', 'iat', 'sub', 'jti'],
      });
      const validated = tokenInput.safeParse(result.payload);
      return validated.success ? validated.data : null;
    } catch {
      return null;
    }
  }

  async function authenticate(request: Request, response: Response, next: () => void) {
    const token = await verify(/^Bearer (\S+)$/i.exec(request.get('Authorization') ?? '')?.[1], 'access');
    const session = token && await db.refreshSession.findFirst({
      where: { familyId: token.family, userId: token.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { user: { select: userSelect } },
    });
    if (!session || !session.user.isActive) throw new HttpError(401, 'Please sign in.');
    response.locals.account = session.user;
    next();
  }

  router.post('/register', throttle, async (request, response) => {
    const input = parse(registerInput, request.body);
    const passwordHash = await hashPassword(input.password);
    const { email, name, role } = input;
    try {
      await db.user.create({
        data: {
          email, name, role, passwordHash,
          institution: input.role === 'INSTITUTION' ? {
            create: { name: input.institutionName, type: input.institutionType },
          } : undefined,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new HttpError(409, 'An account already uses this email.');
      }
      throw error;
    }
    response.status(201).json({ registered: true });
  });

  router.post('/login', throttle, async (request, response) => {
    const input = parse(loginInput, request.body);
    const user = await db.user.findUnique({ where: { email: input.email }, select: { id: true, passwordHash: true } });
    const valid = await verifyPassword(input.password, user?.passwordHash);
    if (!user || !valid) throw new HttpError(401, 'Invalid email or password.');
    const result = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      const account = await tx.user.findUnique({ where: { id: user.id }, select: userSelect });
      if (!account?.isActive) throw new HttpError(401, 'Invalid email or password.');
      const session = await createSession(tx, user.id, randomUUID(), new Date(Date.now() + refreshSeconds * 1000));
      return { account, session };
    });
    sendSession(response, result.account, result.session);
  });

  router.post('/refresh', async (request, response) => {
    const raw = readCookie(request);
    const token = await verify(raw, 'refresh');
    if (!raw || !token) throw new HttpError(401, 'Please sign in.');
    const result = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${token.sub}::uuid FOR UPDATE`;
      const current = await tx.refreshSession.findUnique({
        where: { id: token.jti }, include: { user: { select: userSelect } },
      });
      const now = new Date();
      if (!current || !current.user.isActive || current.userId !== token.sub ||
          current.familyId !== token.family || current.tokenDigest !== digest(raw) || current.expiresAt <= now) return null;
      if (current.revokedAt) {
        await tx.refreshSession.updateMany({
          where: { userId: current.userId, familyId: current.familyId, revokedAt: null }, data: { revokedAt: now },
        });
        return null;
      }
      await tx.refreshSession.update({ where: { id: current.id }, data: { revokedAt: now } });
      const session = await createSession(tx, current.userId, current.familyId, current.expiresAt);
      return { account: current.user, session };
    });
    if (!result) {
      response.clearCookie(refreshCookie, cookieOptions);
      throw new HttpError(401, 'Please sign in.');
    }
    sendSession(response, result.account, result.session);
  });

  router.post('/logout', async (request, response) => {
    const token = await verify(readCookie(request), 'refresh');
    if (token) {
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${token.sub}::uuid FOR UPDATE`;
        await tx.refreshSession.updateMany({
          where: { userId: token.sub, familyId: token.family, revokedAt: null }, data: { revokedAt: new Date() },
        });
      });
    }
    response.clearCookie(refreshCookie, cookieOptions);
    response.status(204).end();
  });

  router.get('/me', authenticate, (_request, response) => response.json({ user: actor(response) }));
  return { router, authenticate };
}
