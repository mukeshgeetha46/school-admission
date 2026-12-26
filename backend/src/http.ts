import type { ErrorRequestHandler } from 'express';
import { z } from 'zod';
import { Prisma } from './generated/prisma/client.js';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const uuid = z.uuid();

export const pageInput = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}).strict();

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues.map((issue) => {
      const field = issue.path.join('.');
      return field ? `${field}: ${issue.message}` : issue.message;
    }).join(' '));
  }
  return parsed.data;
}

export const errorHandler: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') {
      response.status(404).json({ error: 'Record not found or unavailable.' });
      return;
    }
    if (error.code === 'P2002' || error.code === 'P2003') {
      const duplicate = error.code === 'P2002';
      response.status(duplicate ? 409 : 400).json({
        error: duplicate ? 'This record already exists.' : 'The selected related record is unavailable.',
      });
      return;
    }
  }
  if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
    const status = error.type === 'entity.too.large' ? 413 : 400;
    response.status(status).json({ error: status === 413 ? 'Request is too large.' : 'Invalid JSON.' });
    return;
  }
  console.error('Unexpected API error', error?.name, error?.code);
  response.status(500).json({ error: 'An unexpected error occurred.' });
};
