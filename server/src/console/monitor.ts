// Health monitor: every 5 minutes checks the database, Redis, this API and the coding platforms, stores the
// result, opens an incident after 2 failures in a row and resolves it when the target recovers.
// Also records background job runs (duration, ok) for the infrastructure page.
import { adminPrisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import logger from '../lib/logger';

export const PLATFORM_TARGETS: { name: string; url: string; init?: RequestInit }[] = [
  { name: 'leetcode', url: 'https://leetcode.com/graphql', init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: '{ __typename }' }) } },
  { name: 'codeforces', url: 'https://codeforces.com/api/user.info?handles=tourist' },
  { name: 'codechef', url: 'https://www.codechef.com/' },
  { name: 'hackerrank', url: 'https://www.hackerrank.com/' },
];

async function timed(fn: () => Promise<number | null>): Promise<{ ok: boolean; latencyMs: number; status: number | null }> {
  const start = Date.now();
  try { const status = await fn(); return { ok: status === null || status < 500, latencyMs: Date.now() - start, status }; }
  catch { return { ok: false, latencyMs: Date.now() - start, status: null }; }
}

export async function runHealthChecks(fetchFn: typeof fetch = fetch): Promise<{ target: string; ok: boolean; latencyMs: number; status: number | null }[]> {
  const checks: Promise<{ target: string; ok: boolean; latencyMs: number; status: number | null }>[] = [
    timed(async () => { await adminPrisma.$queryRaw`SELECT 1`; return null; }).then((r) => ({ target: 'database', ...r })),
    timed(async () => { await redis.ping(); return null; }).then((r) => ({ target: 'redis', ...r })),
    ...PLATFORM_TARGETS.map((p) => timed(async () => (await fetchFn(p.url, { ...p.init, signal: AbortSignal.timeout(8000) })).status).then((r) => ({ target: p.name, ...r }))),
  ];
  const self = process.env.KEEP_AWAKE_URL;
  if (self) checks.push(timed(async () => (await fetchFn(self, { signal: AbortSignal.timeout(8000) })).status).then((r) => ({ target: 'api', ...r })));
  const results = await Promise.all(checks);
  await adminPrisma.healthCheck.createMany({ data: results.map((r) => ({ target: r.target, ok: r.ok, latencyMs: r.latencyMs, status: r.status })) }).catch(() => {});
  await updateIncidents(results).catch((err) => logger.warn({ err }, 'incident update failed'));
  return results;
}

async function updateIncidents(results: { target: string; ok: boolean }[]): Promise<void> {
  for (const r of results) {
    const open = await adminPrisma.incident.findFirst({ where: { component: r.target, auto: true, status: { not: 'resolved' } } });
    if (r.ok && open) {
      await adminPrisma.incident.update({ where: { id: open.id }, data: { status: 'resolved', resolvedAt: new Date() } });
    } else if (!r.ok && !open) {
      const last2 = await adminPrisma.healthCheck.findMany({ where: { target: r.target }, orderBy: { createdAt: 'desc' }, take: 2, select: { ok: true } });
      if (last2.length === 2 && last2.every((c) => !c.ok)) {
        const core = ['database', 'redis', 'api'].includes(r.target);
        await adminPrisma.incident.create({ data: { title: `${r.target} is not responding`, component: r.target, severity: core ? 'critical' : 'minor', auto: true } });
      }
    }
  }
}

/** Wraps a background job so its runs show on the infrastructure page. */
export async function trackJob<T>(job: string, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    const out = await fn();
    adminPrisma.jobRun.create({ data: { job, ok: true, durationMs: Date.now() - start, info: summarize(out) } }).catch(() => {});
    return out;
  } catch (err) {
    adminPrisma.jobRun.create({ data: { job, ok: false, durationMs: Date.now() - start, info: { error: String((err as Error)?.message || err).slice(0, 200) } } }).catch(() => {});
    throw err;
  }
}
const summarize = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : typeof v === 'number' ? { value: v } : {});

/** Keeps the monitoring tables small: 30 days of checks, 60 days of job runs, 180 days of events/AI logs. */
export async function pruneMonitoring(): Promise<void> {
  const d = (n: number) => new Date(Date.now() - n * 86400_000);
  await adminPrisma.healthCheck.deleteMany({ where: { createdAt: { lt: d(30) } } });
  await adminPrisma.jobRun.deleteMany({ where: { startedAt: { lt: d(60) } } });
  await adminPrisma.productEvent.deleteMany({ where: { createdAt: { lt: d(180) } } });
  await adminPrisma.aiRequestLog.deleteMany({ where: { createdAt: { lt: d(180) } } });
}
