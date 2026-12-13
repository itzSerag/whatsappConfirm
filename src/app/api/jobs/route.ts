import { equalSecret } from '@/lib/security.mjs';
import { runJobs } from '@/lib/worker';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !equalSecret(request.headers.get('authorization') || '', `Bearer ${secret}`)) return new Response('Unauthorized', { status: 401 });
  if (!process.env.DATABASE_URL) return new Response('Not configured', { status: 503 });
  try { return Response.json(await runJobs()); }
  catch { return new Response('Worker failed', { status: 503 }); }
}
