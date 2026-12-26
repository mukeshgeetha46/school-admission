import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

const path = new URL('../.env', import.meta.url);
try {
  await copyFile(new URL('../.env.example', import.meta.url), path, constants.COPYFILE_EXCL);
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}

const original = await readFile(path, 'utf8');
const values = parseEnv(original);
const lineEnd = original.includes('\r\n') ? '\r\n' : '\n';
let updated = original;
for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'LOOKUP_KEY_SECRET']) {
  if (values[name]?.trim()) continue;
  const line = `${name}=${randomBytes(32).toString('hex')}`;
  const setting = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=[^\\r\\n]*`, 'gm');
  if (setting.test(updated)) updated = updated.replace(setting, line);
  else updated = updated.trimEnd() + lineEnd + line + lineEnd;
}

if (updated !== original) await writeFile(path, updated, { mode: 0o600 });
console.log('Local .env is ready.');
