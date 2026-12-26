import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const parameters = { N: 2 ** 16, r: 8, p: 2, maxmem: 80 * 1024 * 1024 };

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, parameters, (error, hash) => {
      if (error) reject(error);
      else resolve(hash);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return `scrypt-v1:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password: string, encoded: string | undefined): Promise<boolean> {
  const [scheme, salt, hash] = encoded?.split(':') ?? [];
  const recognized = scheme === 'scrypt-v1' && /^[a-f0-9]{32}$/.test(salt ?? '') &&
    /^[a-f0-9]{128}$/.test(hash ?? '');
  const candidate = await derive(password, recognized ? Buffer.from(salt, 'hex') : Buffer.alloc(16));
  return recognized && timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}
