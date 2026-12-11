import { closeDb, initDb } from './index.js';

const d = await initDb();
console.log(`Schema applied (${d.kind}).`);
await closeDb();
