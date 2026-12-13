import postgres from 'postgres';
import { readFile } from 'node:fs/promises';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in .env.local first');
const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname);
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, ssl: local ? false : 'require' });
try {
  const migration = await readFile(new URL('../db/001_initial.sql', import.meta.url), 'utf8');
  await sql.begin(async tx => { await tx.unsafe(migration); });
  console.log('Database schema is ready.');
} finally { await sql.end(); }
