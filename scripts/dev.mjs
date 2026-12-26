import { existsSync } from 'node:fs';
import { delimiter, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import concurrently from 'concurrently';

let npm = 'npm';
let runtime = {};

if (process.versions.node.split('.')[0] !== '26') {
  const localNode = fileURLToPath(new URL('../.local/node/package/bin/node.exe', import.meta.url));
  if (process.platform !== 'win32' || !existsSync(localNode) || !process.env.npm_execpath) {
    console.error(`Node.js ${process.versions.node} is active. Switch to Node.js 26 LTS and run npm run dev again.`);
    process.exit(1);
  }

  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
  runtime = {
    [pathKey]: [dirname(localNode), process.env[pathKey]].filter(Boolean).join(delimiter),
    ADMISSIONS_NPM_CLI: process.env.npm_execpath,
  };
  npm = 'node "%ADMISSIONS_NPM_CLI%"';
}

const { result } = concurrently([
  { name: 'api', command: `${npm} run dev -w backend`, env: runtime },
  { name: 'web', command: `${npm} start -w frontend`, env: { ...runtime, PORT: '4200' } },
], { killOthersOn: ['success', 'failure'] });

await result.catch(() => { process.exitCode = 1; });
