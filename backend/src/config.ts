import { isIP } from 'node:net';
import { z } from 'zod';

const secret = z.string().regex(/^[a-fA-F0-9]{64}$/, 'Use a 32-byte hex secret.');

const configuration = z.object({
  DATABASE_URL: z.url(),
  APP_ORIGIN: z.url().default('http://localhost:4200'),
  JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret,
  LOOKUP_KEY_SECRET: secret,
  TRUST_PROXY_IPS: z.string().default('').transform((value) => value.split(',').map((ip) => ip.trim()).filter(Boolean))
    .refine((values) => values.every((value) => isIP(value)), 'Use comma-separated IP addresses.'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
}).refine(
  (value) => value.JWT_ACCESS_SECRET.toLowerCase() !== value.JWT_REFRESH_SECRET.toLowerCase(),
  { path: ['JWT_REFRESH_SECRET'], message: 'Use a separate secret for each token type.' },
).refine(
  (value) => ![value.JWT_ACCESS_SECRET, value.JWT_REFRESH_SECRET]
    .some((tokenSecret) => tokenSecret.toLowerCase() === value.LOOKUP_KEY_SECRET.toLowerCase()),
  { path: ['LOOKUP_KEY_SECRET'], message: 'Use a separate lookup key.' },
);

export type AuthConfig = {
  accessSecret: Uint8Array;
  refreshSecret: Uint8Array;
  origin: string;
  secureCookie: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = configuration.safeParse(env);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.path.join('.') + ': ' + issue.message).join(' '));
  }
  const value = parsed.data;
  const origin = new URL(value.APP_ORIGIN);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== value.APP_ORIGIN) {
    throw new Error('APP_ORIGIN must be an HTTP(S) origin such as http://localhost:4200.');
  }
  if (env.NODE_ENV === 'production' && origin.protocol !== 'https:') {
    throw new Error('APP_ORIGIN must use HTTPS in production.');
  }
  const auth: AuthConfig = {
    accessSecret: Buffer.from(value.JWT_ACCESS_SECRET, 'hex'),
    refreshSecret: Buffer.from(value.JWT_REFRESH_SECRET, 'hex'),
    origin: origin.origin,
    secureCookie: origin.protocol === 'https:',
  };
  return {
    auth, port: value.PORT, databaseUrl: value.DATABASE_URL,
    lookupSecret: Buffer.from(value.LOOKUP_KEY_SECRET, 'hex'), trustedProxies: value.TRUST_PROXY_IPS,
  };
}
