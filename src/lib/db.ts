import 'server-only';
import postgres from 'postgres';

const globalDb = globalThis as unknown as { confirmDb?: ReturnType<typeof postgres> };
export function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
  if (!globalDb.confirmDb) globalDb.confirmDb = postgres(process.env.DATABASE_URL, {
    max: 3, prepare: false, idle_timeout: 20, connect_timeout: 10,
    // Hosted production databases must use TLS. Local development may use plain Postgres.
    ssl: ['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname) ? false : 'require',
  });
  return globalDb.confirmDb;
}
