import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { config } from './config.js';
import { closeDb, initDb } from './db/index.js';
import { otpMode } from './services/otp.js';

for (const sub of ['products', 'scans']) {
  try {
    fs.mkdirSync(path.resolve(config.uploadDir, sub), { recursive: true });
  } catch (err) {
    console.warn(`[startup] Could not create upload subdirectory "${sub}" at ${config.uploadDir}:`, err.message);
  }
}

const d = await initDb();
const app = createApp();
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(
    `Sahayak API listening on http://0.0.0.0:${config.port} (env: ${config.isProd ? 'production' : 'development'}, db: ${d.kind}, otp: ${otpMode()}, ai: ${config.aiServiceUrl})`
  );
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] Received ${signal}, closing HTTP server and DB pool...`);
  server.close(async () => {
    await closeDb().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 8000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[process] Unhandled promise rejection:', reason);
});
