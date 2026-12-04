// In-process API metrics for the infrastructure page: per-minute request counts, 5xx errors and latency
// percentiles for the last 24 hours. Cheap: a fixed ring of minute buckets with a small latency sample.
import { Request, Response, NextFunction } from 'express';

interface Bucket { minute: number; count: number; errors: number; clientErrors: number; sum: number; samples: number[] }
const MINUTES = 24 * 60;
const ring: (Bucket | undefined)[] = new Array(MINUTES);
const routes = new Map<string, { count: number; errors: number; sum: number; max: number }>();

export function metricsCollector(req: Request, res: Response, next: NextFunction): void {
  if (!req.path.startsWith('/api')) { next(); return; }
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const minute = Math.floor(Date.now() / 60_000);
    const i = minute % MINUTES;
    let b = ring[i];
    if (!b || b.minute !== minute) b = ring[i] = { minute, count: 0, errors: 0, clientErrors: 0, sum: 0, samples: [] };
    b.count++; b.sum += ms;
    if (res.statusCode >= 500) b.errors++; else if (res.statusCode >= 400) b.clientErrors++;
    if (b.samples.length < 400) b.samples.push(ms); else b.samples[Math.floor(Math.random() * 400)] = ms;
    // Route template (/api/users/:id), not the raw path, so ids don't explode the map.
    const route = `${req.method} ${req.baseUrl}${(req.route?.path as string | undefined) ?? ''}`.slice(0, 120);
    const r = routes.get(route) ?? { count: 0, errors: 0, sum: 0, max: 0 };
    r.count++; r.sum += ms; r.max = Math.max(r.max, ms); if (res.statusCode >= 500) r.errors++;
    if (routes.size < 500 || routes.has(route)) routes.set(route, r);
  });
  next();
}

const pct = (xs: number[], p: number) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

export function metricsSnapshot(windowMin = 60) {
  const now = Math.floor(Date.now() / 60_000);
  const series: { t: number; count: number; errors: number; p50: number; p95: number }[] = [];
  let count = 0, errors = 0, clientErrors = 0, sum = 0; const all: number[] = [];
  for (let m = now - windowMin + 1; m <= now; m++) {
    const b = ring[m % MINUTES];
    const ok = b && b.minute === m;
    series.push({ t: m * 60_000, count: ok ? b.count : 0, errors: ok ? b.errors : 0, p50: ok ? Math.round(pct(b.samples, .5)) : 0, p95: ok ? Math.round(pct(b.samples, .95)) : 0 });
    if (ok) { count += b.count; errors += b.errors; clientErrors += b.clientErrors; sum += b.sum; all.push(...b.samples); }
  }
  const slowRoutes = [...routes.entries()].map(([route, r]) => ({ route, count: r.count, errors: r.errors, avgMs: Math.round(r.sum / r.count), maxMs: Math.round(r.max) }))
    .sort((a, b) => b.avgMs - a.avgMs).slice(0, 12);
  return {
    windowMin, count, errors, clientErrors, errorRate: count ? errors / count : 0, avgMs: count ? Math.round(sum / count) : 0,
    p50: Math.round(pct(all, .5)), p95: Math.round(pct(all, .95)), p99: Math.round(pct(all, .99)), series, slowRoutes,
  };
}
