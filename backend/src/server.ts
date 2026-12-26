import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connectDatabase } from './db.js';

const config = loadConfig(process.env);
const db = connectDatabase(config.databaseUrl);
await db.$connect();

const server = createApp({
  db, auth: config.auth, storage: process.env.DOCUMENT_STORAGE_DIR,
  lookupSecret: config.lookupSecret, trustedProxies: config.trustedProxies,
}).listen(config.port, () => {
  console.log(`Admissions API listening on port ${config.port}`);
});

const cleanup = setInterval(() => {
  void db.lookupThrottle.deleteMany({ where: { expiresAt: { lte: new Date() } } }).catch(() => {
    console.error('Could not clean up expired lookup counters');
  });
}, 15 * 60 * 1000).unref();

function shutdown() {
  clearInterval(cleanup);
  server.close(() => { void db.$disconnect(); });
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
