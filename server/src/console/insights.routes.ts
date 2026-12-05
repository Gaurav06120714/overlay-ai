// Admin console: read-heavy insights (advanced analytics, product usage, AI, app versions, infrastructure,
// sync monitoring) and the export centre. Aggregation is done in SQL over indexed columns; windows are capped.
import os from 'os';
import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { adminPrisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import logger from '../lib/logger';
import { requirePerm, auditAdmin } from './rbac';
import { getSetting, setSetting, Release } from './settings';
import { priceFor } from './aiUsage';
import { metricsSnapshot } from './requestMetrics';
import { PLATFORM_TARGETS } from './monitor';
import { toCsv, toJson, toPdf, Row } from './exporters';

const router = Router();
const n = (v: unknown) => (typeof v === 'bigint' ? Number(v) : typeof v === 'number' ? v : v == null ? 0 : Number(v));
const daysOf = (req: Request, dflt = 30, max = 365) => Math.max(1, Math.min(max, Math.floor(Number(req.query.days) || dflt)));
const since = (days: number) => new Date(Date.now() - days * 86400_000);
const iso = (d: Date | string) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

/** Compare dotted versions ("1.10.0" > "1.9.3"). */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0), pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

/** Prices for MRR, in minor units per month: PLAN_PRICES="pro=499,max=999" (currency PLAN_CURRENCY, default USD). */
export function planPrices(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of (process.env.PLAN_PRICES || '').split(',')) {
    const [k, v] = part.split('=').map((s) => s?.trim());
    if (k && v && Number.isFinite(Number(v))) out[k] = Number(v);
  }
  return out;
}

// ── Advanced analytics ─────────────────────────────────────────────────────────
router.get('/analytics', requirePerm('analytics.read'), async (req: Request, res: Response) => {
  const days = daysOf(req, 30, 180);
  const start = since(days);
  const [active, now, signups, retention, countries, heatmap, plans, subs, payments, connected] = await Promise.all([
    adminPrisma.$queryRaw<{ day: Date; dau: bigint; wau: bigint; mau: bigint }[]>`
      SELECT d::date AS day,
        (SELECT COUNT(*) FROM user_activity_days a WHERE a.day = d::date) AS dau,
        (SELECT COUNT(DISTINCT "userId") FROM user_activity_days a WHERE a.day > d::date - 7 AND a.day <= d::date) AS wau,
        (SELECT COUNT(DISTINCT "userId") FROM user_activity_days a WHERE a.day > d::date - 30 AND a.day <= d::date) AS mau
      FROM generate_series(${start}::date, current_date, interval '1 day') d ORDER BY 1`,
    adminPrisma.$queryRaw<{ dau: bigint; wau: bigint; mau: bigint; prev_mau: bigint }[]>`
      SELECT COUNT(DISTINCT "userId") FILTER (WHERE day = current_date) AS dau,
             COUNT(DISTINCT "userId") FILTER (WHERE day > current_date - 7) AS wau,
             COUNT(DISTINCT "userId") FILTER (WHERE day > current_date - 30) AS mau,
             COUNT(DISTINCT "userId") FILTER (WHERE day <= current_date - 30 AND day > current_date - 60) AS prev_mau
      FROM user_activity_days WHERE day > current_date - 60`,
    adminPrisma.$queryRaw<{ day: Date; count: bigint; total: bigint }[]>`
      SELECT d::date AS day,
        (SELECT COUNT(*) FROM users u WHERE u."createdAt"::date = d::date) AS count,
        (SELECT COUNT(*) FROM users u WHERE u."createdAt"::date <= d::date AND u."deletedAt" IS NULL) AS total
      FROM generate_series(${start}::date, current_date, interval '1 day') d ORDER BY 1`,
    adminPrisma.$queryRaw<{ cohort: Date; size: bigint; e1: bigint; r1: bigint; e7: bigint; r7: bigint; e30: bigint; r30: bigint }[]>`
      WITH c AS (SELECT id, "createdAt"::date AS d0 FROM users WHERE "createdAt" >= current_date - 120 AND "deletedAt" IS NULL)
      SELECT date_trunc('week', d0)::date AS cohort, COUNT(*) AS size,
        COUNT(*) FILTER (WHERE d0 + 1 < current_date) AS e1,
        COUNT(*) FILTER (WHERE d0 + 1 < current_date AND EXISTS (SELECT 1 FROM user_activity_days a WHERE a."userId" = c.id AND a.day = c.d0 + 1)) AS r1,
        COUNT(*) FILTER (WHERE d0 + 7 < current_date) AS e7,
        COUNT(*) FILTER (WHERE d0 + 7 < current_date AND EXISTS (SELECT 1 FROM user_activity_days a WHERE a."userId" = c.id AND a.day BETWEEN c.d0 + 7 AND c.d0 + 13)) AS r7,
        COUNT(*) FILTER (WHERE d0 + 30 < current_date) AS e30,
        COUNT(*) FILTER (WHERE d0 + 30 < current_date AND EXISTS (SELECT 1 FROM user_activity_days a WHERE a."userId" = c.id AND a.day BETWEEN c.d0 + 30 AND c.d0 + 36)) AS r30
      FROM c GROUP BY 1 ORDER BY 1`,
    adminPrisma.$queryRaw<{ country: string | null; users: bigint; active: bigint }[]>`
      SELECT COALESCE(u.country, 'Unknown') AS country, COUNT(*) AS users,
             COUNT(*) FILTER (WHERE u."lastSeenAt" > now() - interval '30 days') AS active
      FROM users u WHERE u."deletedAt" IS NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 25`,
    adminPrisma.$queryRaw<{ dow: number; hour: number; count: bigint }[]>`
      SELECT EXTRACT(DOW FROM t)::int AS dow, EXTRACT(HOUR FROM t)::int AS hour, COUNT(*) AS count FROM (
        SELECT "createdAt" AS t FROM product_events WHERE "createdAt" >= ${start}
        UNION ALL SELECT "createdAt" FROM audit_logs WHERE action = 'login' AND "createdAt" >= ${start}
        UNION ALL SELECT "createdAt" FROM auth_sessions WHERE "createdAt" >= ${start}
      ) x GROUP BY 1, 2`,
    adminPrisma.user.groupBy({ by: ['plan'], where: { deletedAt: null }, _count: { _all: true } }),
    adminPrisma.subscription.findMany({ select: { plan: true, provider: true, status: true, createdAt: true, canceledAt: true } }),
    adminPrisma.$queryRaw<{ month: Date; currency: string; gross: bigint; refunded: bigint; count: bigint }[]>`
      SELECT date_trunc('month', "createdAt")::date AS month, currency, SUM(amount) AS gross, SUM("refundedAmt") AS refunded, COUNT(*) AS count
      FROM payments WHERE status <> 'failed' AND "createdAt" >= current_date - 365 GROUP BY 1, 2 ORDER BY 1`,
    adminPrisma.$queryRaw<{ total: bigint; connected: bigint; active7: bigint }[]>`
      SELECT COUNT(*) AS total,
        COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM connections c WHERE c."userId" = u.id)) AS connected,
        COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM user_activity_days a WHERE a."userId" = u.id AND a.day >= u."createdAt"::date + 7)) AS active7
      FROM users u WHERE u."deletedAt" IS NULL AND u."createdAt" >= ${start}`,
  ]);

  // Revenue & subscriptions. Gifts are tracked but never counted as revenue.
  const prices = planPrices();
  const paid = subs.filter((s) => s.provider !== 'gift');
  const activePaid = paid.filter((s) => ['active', 'trialing', 'past_due'].includes(s.status));
  const canceled30 = paid.filter((s) => s.canceledAt && s.canceledAt >= since(30)).length;
  const mrr = activePaid.reduce((sum, s) => sum + (prices[s.plan] ?? prices[s.plan.split('_')[0]] ?? 0), 0);
  const gifts = subs.filter((s) => s.provider === 'gift' && s.status === 'active');
  const planCount = Object.fromEntries(plans.map((p) => [p.plan, p._count._all]));
  const totalUsers = plans.reduce((s, p) => s + p._count._all, 0);
  const c = connected[0];
  const nw = now[0];

  res.json({
    days,
    current: { dau: n(nw?.dau), wau: n(nw?.wau), mau: n(nw?.mau), prevMau: n(nw?.prev_mau), stickiness: n(nw?.mau) ? n(nw?.dau) / n(nw?.mau) : 0 },
    active: active.map((a) => ({ day: iso(a.day), dau: n(a.dau), wau: n(a.wau), mau: n(a.mau) })),
    growth: signups.map((s) => ({ day: iso(s.day), signups: n(s.count), total: n(s.total) })),
    retention: retention.map((r) => ({
      cohort: iso(r.cohort), size: n(r.size),
      d1: n(r.e1) ? n(r.r1) / n(r.e1) : null, d7: n(r.e7) ? n(r.r7) / n(r.e7) : null, d30: n(r.e30) ? n(r.r30) / n(r.e30) : null,
    })),
    countries: countries.map((x) => ({ country: x.country, users: n(x.users), active: n(x.active) })),
    heatmap: heatmap.map((h) => ({ dow: h.dow, hour: h.hour, count: n(h.count) })),
    plans: planCount, totalUsers,
    revenue: {
      mrr, currency: process.env.PLAN_CURRENCY || 'USD', pricesConfigured: Object.keys(prices).length > 0,
      activePaid: activePaid.length, giftedActive: gifts.length,
      churn30: activePaid.length + canceled30 ? canceled30 / (activePaid.length + canceled30) : 0,
      byMonth: payments.map((p) => ({ month: iso(p.month), currency: p.currency, gross: n(p.gross), net: n(p.gross) - n(p.refunded), count: n(p.count) })),
    },
    conversion: {
      paidOrGifted: totalUsers ? ((planCount.pro ?? 0) + (planCount.max ?? 0)) / totalUsers : 0,
      paid: totalUsers ? activePaid.length / totalUsers : 0,
      signupToConnected: n(c?.total) ? n(c?.connected) / n(c?.total) : 0,
      signupToWeek2: n(c?.total) ? n(c?.active7) / n(c?.total) : 0,
      cohortSize: n(c?.total),
    },
  });
});

// ── Product usage ──────────────────────────────────────────────────────────────
const KEY_EVENTS = ['interview_started', 'interview_completed', 'ai_answer', 'practice_completed', 'web_practice_completed', 'resume_uploaded', 'screenshot_taken', 'extension_problem'];

router.get('/usage', requirePerm('usage.read'), async (req, res) => {
  const days = daysOf(req, 30, 180);
  const start = since(days);
  const [byName, daily, interviews, models, features, activeDevices, sources] = await Promise.all([
    adminPrisma.$queryRaw<{ name: string; events: bigint; users: bigint; devices: bigint }[]>`
      SELECT name, COUNT(*) AS events, COUNT(DISTINCT "userId") AS users, COUNT(DISTINCT "deviceId") AS devices
      FROM product_events WHERE "createdAt" >= ${start} GROUP BY 1 ORDER BY 2 DESC`,
    adminPrisma.$queryRaw<{ day: Date; name: string; count: bigint }[]>`
      SELECT "createdAt"::date AS day, name, COUNT(*) AS count FROM product_events
      WHERE "createdAt" >= ${start} AND name = ANY(${KEY_EVENTS}) GROUP BY 1, 2 ORDER BY 1`,
    adminPrisma.$queryRaw<{ avg_sec: number | null; avg_answers: number | null }[]>`
      SELECT AVG((props->>'durationSec')::float) AS avg_sec, AVG((props->>'answers')::float) AS avg_answers
      FROM product_events WHERE name = 'interview_completed' AND "createdAt" >= ${start}`,
    adminPrisma.$queryRaw<{ provider: string; model: string; count: bigint }[]>`
      SELECT COALESCE(props->>'provider', 'unknown') AS provider, COALESCE(props->>'model', 'unknown') AS model, COUNT(*) AS count
      FROM product_events WHERE name = 'ai_answer' AND "createdAt" >= ${start} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20`,
    adminPrisma.$queryRaw<{ feature: string; devices: bigint; uses: bigint }[]>`
      SELECT props->>'feature' AS feature, COUNT(DISTINCT COALESCE("deviceId", "userId")) AS devices, COUNT(*) AS uses
      FROM product_events WHERE name = 'feature_used' AND props ? 'feature' AND "createdAt" >= ${start} GROUP BY 1 ORDER BY 2 DESC LIMIT 30`,
    adminPrisma.$queryRaw<{ devices: bigint; users: bigint }[]>`
      SELECT COUNT(DISTINCT "deviceId") AS devices, COUNT(DISTINCT "userId") AS users FROM product_events WHERE "createdAt" >= ${start}`,
    adminPrisma.$queryRaw<{ source: string; count: bigint }[]>`
      SELECT source, COUNT(*) AS count FROM product_events WHERE "createdAt" >= ${start} GROUP BY 1`,
  ]);
  const totals = Object.fromEntries(byName.map((e) => [e.name, { events: n(e.events), users: n(e.users), devices: n(e.devices) }]));
  const started = totals.interview_started?.events ?? 0;
  const base = n(activeDevices[0]?.devices) || n(activeDevices[0]?.users);
  res.json({
    days, totals,
    daily: daily.map((d) => ({ day: iso(d.day), name: d.name, count: n(d.count) })),
    interviews: {
      started, completed: totals.interview_completed?.events ?? 0,
      completionRate: started ? (totals.interview_completed?.events ?? 0) / started : null,
      avgDurationSec: interviews[0]?.avg_sec ?? null, avgAnswers: interviews[0]?.avg_answers ?? null,
    },
    models: models.map((m) => ({ provider: m.provider, model: m.model, count: n(m.count) })),
    adoption: features.map((f) => ({ feature: f.feature, devices: n(f.devices), uses: n(f.uses), share: base ? n(f.devices) / base : 0 })),
    activeDevices: n(activeDevices[0]?.devices), activeUsers: n(activeDevices[0]?.users),
    sources: Object.fromEntries(sources.map((s) => [s.source, n(s.count)])),
  });
});

// ── AI analytics ───────────────────────────────────────────────────────────────
router.get('/ai', requirePerm('ai.read'), async (req, res) => {
  const days = daysOf(req, 7, 90);
  const start = since(days);
  const source = req.query.source === 'mac' || req.query.source === 'server' ? String(req.query.source) : null;
  // 'user' rows (one per request, what the person saw) only feed `outcomes`; the rest are per-provider attempts.
  const src = source ? Prisma.sql`AND source = ${source}` : Prisma.sql`AND source <> 'user'`;
  const [models, daily, errors, bySource, byFeature, outcomes, grading, histogram] = await Promise.all([
    adminPrisma.$queryRaw<{ provider: string; model: string; requests: bigint; ok: bigint; avg_ms: number; p95_ms: number; tin: bigint; tout: bigint }[]>`
      SELECT provider, model, COUNT(*) AS requests, COUNT(*) FILTER (WHERE ok) AS ok, AVG("latencyMs")::float AS avg_ms,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs")::float AS p95_ms, SUM("tokensIn") AS tin, SUM("tokensOut") AS tout
      FROM ai_request_logs WHERE "createdAt" >= ${start} ${src} GROUP BY 1, 2 ORDER BY 3 DESC`,
    adminPrisma.$queryRaw<{ day: Date; provider: string; requests: bigint; failed: bigint; avg_ms: number }[]>`
      SELECT "createdAt"::date AS day, provider, COUNT(*) AS requests, COUNT(*) FILTER (WHERE NOT ok) AS failed, AVG("latencyMs")::float AS avg_ms
      FROM ai_request_logs WHERE "createdAt" >= ${start} ${src} GROUP BY 1, 2 ORDER BY 1`,
    adminPrisma.$queryRaw<{ provider: string; code: string; count: bigint }[]>`
      SELECT provider, COALESCE("errorCode", 'error') AS code, COUNT(*) AS count FROM ai_request_logs
      WHERE "createdAt" >= ${start} AND NOT ok ${src} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20`,
    adminPrisma.$queryRaw<{ source: string; count: bigint }[]>`SELECT source, COUNT(*) AS count FROM ai_request_logs WHERE "createdAt" >= ${start} AND source <> 'user' GROUP BY 1`,
    adminPrisma.$queryRaw<{ feature: string; count: bigint }[]>`
      SELECT COALESCE(feature, 'other') AS feature, COUNT(*) AS count FROM ai_request_logs WHERE "createdAt" >= ${start} ${src} GROUP BY 1 ORDER BY 2 DESC`,
    adminPrisma.$queryRaw<{ day: Date; feature: string; answered: bigint; busy: bigint; limited: bigint; people: bigint }[]>`
      SELECT "createdAt"::date AS day, COALESCE(feature, 'other') AS feature, COUNT(*) FILTER (WHERE model = 'answered') AS answered,
             COUNT(*) FILTER (WHERE model = 'busy') AS busy, COUNT(*) FILTER (WHERE model = 'limited') AS limited, COUNT(DISTINCT "userId") AS people
      FROM ai_request_logs WHERE "createdAt" >= ${start} AND source = 'user' GROUP BY 1, 2 ORDER BY 1 DESC, 2`,
    // Answer grading (the shared evaluator in the Mac app): per interview type, how often the AI's reply was
    // unreadable, needed a second try, or was capped for a confident but wrong answer. No question or answer text.
    adminPrisma.$queryRaw<{ mode: string; graded: bigint; unreadable: bigint; retried: bigint; capped: bigint; avg_score: number | null }[]>`
      SELECT COALESCE(props->>'mode', 'general') AS mode, COUNT(*) AS graded,
             COUNT(*) FILTER (WHERE COALESCE(props->>'ok', 'false') <> 'true') AS unreadable,
             COUNT(*) FILTER (WHERE COALESCE((props->>'count')::float, 1) > 1) AS retried,
             COUNT(*) FILTER (WHERE props->>'kind' = 'capped') AS capped,
             AVG((props->>'score')::float) AS avg_score
      FROM product_events WHERE name = 'answer_evaluated' AND "createdAt" >= ${start} GROUP BY 1 ORDER BY 2 DESC`,
    adminPrisma.$queryRaw<{ score: number; count: bigint }[]>`
      SELECT ROUND((props->>'score')::float)::int AS score, COUNT(*) AS count FROM product_events
      WHERE name = 'answer_evaluated' AND "createdAt" >= ${start} AND props->>'score' IS NOT NULL GROUP BY 1 ORDER BY 1`,
  ]);
  const rows = models.map((m) => {
    const [pin, pout] = priceFor(m.provider);
    const cost = (n(m.tin) * pin + n(m.tout) * pout) / 1e6;
    return { provider: m.provider, model: m.model, requests: n(m.requests), ok: n(m.ok), successRate: n(m.requests) ? n(m.ok) / n(m.requests) : 0,
      avgMs: Math.round(m.avg_ms || 0), p95Ms: Math.round(m.p95_ms || 0), tokensIn: n(m.tin), tokensOut: n(m.tout), estCostUsd: Math.round(cost * 10000) / 10000 };
  });
  const sum = (k: 'requests' | 'ok' | 'tokensIn' | 'tokensOut' | 'estCostUsd') => rows.reduce((s, r) => s + r[k], 0);
  const providers = Object.values(rows.reduce<Record<string, { provider: string; requests: number; ok: number; estCostUsd: number; tokens: number; ms: number }>>((acc, r) => {
    const p = (acc[r.provider] ??= { provider: r.provider, requests: 0, ok: 0, estCostUsd: 0, tokens: 0, ms: 0 });
    p.requests += r.requests; p.ok += r.ok; p.estCostUsd += r.estCostUsd; p.tokens += r.tokensIn + r.tokensOut; p.ms += r.avgMs * r.requests;
    return acc;
  }, {})).map((p) => ({ ...p, successRate: p.requests ? p.ok / p.requests : 0, avgMs: p.requests ? Math.round(p.ms / p.requests) : 0 }));
  res.json({
    days, source,
    totals: { requests: sum('requests'), ok: sum('ok'), errorRate: sum('requests') ? 1 - sum('ok') / sum('requests') : 0, tokensIn: sum('tokensIn'), tokensOut: sum('tokensOut'), estCostUsd: Math.round(sum('estCostUsd') * 100) / 100 },
    providers, models: rows,
    daily: daily.map((d) => ({ day: iso(d.day), provider: d.provider, requests: n(d.requests), failed: n(d.failed), avgMs: Math.round(d.avg_ms || 0) })),
    errors: errors.map((e) => ({ provider: e.provider, code: e.code, count: n(e.count) })),
    bySource: Object.fromEntries(bySource.map((s) => [s.source, n(s.count)])),
    byFeature: byFeature.map((f) => ({ feature: f.feature, count: n(f.count) })),
    outcomes: outcomes.map((o) => ({ day: iso(o.day), feature: o.feature, answered: n(o.answered), busy: n(o.busy), limited: n(o.limited), people: n(o.people) })),
    grading: grading.map((g) => ({ mode: g.mode, graded: n(g.graded), unreadable: n(g.unreadable), retried: n(g.retried), capped: n(g.capped),
      avgScore: g.avg_score == null ? null : Math.round(g.avg_score * 10) / 10 })),
    scoreHistogram: Array.from({ length: 11 }, (_, s) => n(histogram.find((h) => h.score === s)?.count ?? 0)),
    costNote: 'Estimated at list prices per million tokens (override with AI_PRICES). Free tiers cost $0 until their limits.',
  });
});

// ── App versions, crashes, releases ────────────────────────────────────────────
router.get('/versions', requirePerm('versions.read'), async (req, res) => {
  const days = daysOf(req, 30, 90);
  const start = since(days);
  const release = await getSetting<Release>('release');
  const history = await getSetting<Release[]>('releases', []);
  const [latestPerDevice, adoption, failures, crashes, crashDaily] = await Promise.all([
    adminPrisma.$queryRaw<{ appVersion: string | null; osVersion: string | null }[]>`
      SELECT DISTINCT ON ("deviceId") "appVersion", "osVersion" FROM product_events
      WHERE source = 'mac' AND "deviceId" IS NOT NULL AND "createdAt" >= ${start} ORDER BY "deviceId", "createdAt" DESC`,
    adminPrisma.$queryRaw<{ day: Date; version: string; devices: bigint }[]>`
      SELECT "createdAt"::date AS day, COALESCE("appVersion", '?') AS version, COUNT(DISTINCT "deviceId") AS devices FROM product_events
      WHERE source = 'mac' AND "deviceId" IS NOT NULL AND "createdAt" >= ${start} GROUP BY 1, 2 ORDER BY 1`,
    adminPrisma.$queryRaw<{ reason: string; version: string; count: bigint }[]>`
      SELECT COALESCE(props->>'reason', 'unknown') AS reason, COALESCE("appVersion", '?') AS version, COUNT(*) AS count FROM product_events
      WHERE name = 'update_failed' AND "createdAt" >= ${start} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20`,
    adminPrisma.$queryRaw<{ kind: string; reason: string; version: string; count: bigint; devices: bigint; last: Date }[]>`
      SELECT COALESCE(props->>'kind', 'crash') AS kind, COALESCE(props->>'reason', '') AS reason, COALESCE("appVersion", '?') AS version,
             COUNT(*) AS count, COUNT(DISTINCT "deviceId") AS devices, MAX("createdAt") AS last FROM product_events
      WHERE name = 'crash' AND "createdAt" >= ${start} GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 30`,
    adminPrisma.$queryRaw<{ day: Date; count: bigint }[]>`
      SELECT "createdAt"::date AS day, COUNT(*) AS count FROM product_events WHERE name = 'crash' AND "createdAt" >= ${start} GROUP BY 1 ORDER BY 1`,
  ]);
  const tally = (key: 'appVersion' | 'osVersion') => Object.entries(latestPerDevice.reduce<Record<string, number>>((a, r) => { const k = r[key] || 'unknown'; a[k] = (a[k] ?? 0) + 1; return a; }, {}))
    .map(([version, devices]) => ({ version, devices })).sort((a, b) => b.devices - a.devices);
  const versions = tally('appVersion');
  const latest = release.latestVersion || versions.map((v) => v.version).filter((v) => v !== 'unknown').sort(cmpVersion).pop() || null;
  const outdated = latest ? versions.filter((v) => v.version !== 'unknown' && cmpVersion(v.version, latest) < 0).reduce((s, v) => s + v.devices, 0) : 0;
  const belowMin = release.minVersion ? versions.filter((v) => v.version !== 'unknown' && cmpVersion(v.version, release.minVersion!) < 0).reduce((s, v) => s + v.devices, 0) : 0;
  const perDay = new Map<string, { total: number; latest: number }>();
  for (const a of adoption) {
    const d = perDay.get(iso(a.day)) ?? { total: 0, latest: 0 };
    d.total += n(a.devices); if (latest && a.version === latest) d.latest += n(a.devices);
    perDay.set(iso(a.day), d);
  }
  res.json({
    days, release, history: history.slice(-20).reverse(), latest, devices: latestPerDevice.length, outdated, belowMin,
    versions, macos: tally('osVersion'),
    adoption: [...perDay.entries()].map(([day, d]) => ({ day, share: d.total ? d.latest / d.total : 0, devices: d.total })),
    updateFailures: failures.map((f) => ({ reason: f.reason, version: f.version, count: n(f.count) })),
    crashes: crashes.map((c) => ({ kind: c.kind, reason: c.reason, version: c.version, count: n(c.count), devices: n(c.devices), last: c.last })),
    crashDaily: crashDaily.map((c) => ({ day: iso(c.day), count: n(c.count) })),
  });
});

router.put('/versions/release', requirePerm('versions.write'), async (req, res) => {
  const b = req.body ?? {};
  const v = (x: unknown) => (typeof x === 'string' && /^\d+(\.\d+){1,3}$/.test(x.trim()) ? x.trim() : undefined);
  const latestVersion = v(b.latestVersion);
  if (!latestVersion) { res.status(400).json({ error: 'Latest version looks like 1.7.0.' }); return; }
  const minVersion = v(b.minVersion);
  if (minVersion && cmpVersion(minVersion, latestVersion) > 0) { res.status(400).json({ error: 'Minimum version can’t be above the latest.' }); return; }
  const downloadUrl = typeof b.downloadUrl === 'string' && /^https:\/\//.test(b.downloadUrl) ? b.downloadUrl.slice(0, 300) : undefined;
  const value: Release = { latestVersion, minVersion, notes: typeof b.notes === 'string' ? b.notes.slice(0, 4000) : undefined, downloadUrl, publishedAt: new Date().toISOString() };
  const { before, after } = await setSetting('release', value, req.admin!.userId);
  const history = await getSetting<Release[]>('releases', []);
  if (!history.length || history[history.length - 1].latestVersion !== latestVersion) await setSetting('releases', [...history, value].slice(-50), req.admin!.userId);
  auditAdmin(req, 'release.update', { type: 'setting', id: 'release' }, before, after);
  res.json({ ok: true, release: after });
});

// ── Infrastructure ─────────────────────────────────────────────────────────────
async function cpuPercent(ms = 200): Promise<number> {
  const a = process.cpuUsage(); const t = process.hrtime.bigint();
  await new Promise((r) => setTimeout(r, ms));
  const b = process.cpuUsage(a); const el = Number(process.hrtime.bigint() - t) / 1000;
  return Math.round(((b.user + b.system) / el) * 1000) / 10;
}

router.get('/infra', requirePerm('infra.read'), async (req, res) => {
  const window = Math.max(5, Math.min(1440, Math.floor(Number(req.query.window) || 60)));
  const dbStart = Date.now();
  const dbOk = await adminPrisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  const dbMs = Date.now() - dbStart;
  const safe = async <T>(p: Promise<T>, fb: T): Promise<T> => { try { return await p; } catch { return fb; } };
  const [dbInfo, tables, slow, redisInfo, checks, uptime, jobs, jobFailures, incidents, cpu] = await Promise.all([
    safe(adminPrisma.$queryRaw<{ size: bigint; conns: bigint; version: string }[]>`
      SELECT pg_database_size(current_database()) AS size, (SELECT COUNT(*) FROM pg_stat_activity WHERE datname = current_database()) AS conns, version() AS version`, []),
    safe(adminPrisma.$queryRaw<{ table: string; bytes: bigint; rows: bigint }[]>`
      SELECT c.relname AS table, pg_total_relation_size(c.oid) AS bytes, c.reltuples::bigint AS rows FROM pg_class c
      JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = 'public' AND c.relkind = 'r' ORDER BY 2 DESC LIMIT 12`, []),
    safe(adminPrisma.$queryRawUnsafe<{ query: string; calls: bigint; mean_ms: number; total_ms: number }[]>(
      `SELECT left(query, 160) AS query, calls, mean_exec_time AS mean_ms, total_exec_time AS total_ms FROM pg_stat_statements
       WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database()) ORDER BY mean_exec_time DESC LIMIT 10`), null),
    safe((async () => { const s = Date.now(); const info = await redis.info('memory'); return { ok: true, latencyMs: Date.now() - s, usedMemory: /used_memory_human:(\S+)/.exec(info)?.[1] ?? null }; })(), { ok: false, latencyMs: 0, usedMemory: null }),
    adminPrisma.$queryRaw<{ target: string; hour: Date; ok: bigint; total: bigint; avg_ms: number }[]>`
      SELECT target, date_trunc('hour', "createdAt") AS hour, COUNT(*) FILTER (WHERE ok) AS ok, COUNT(*) AS total, AVG("latencyMs")::float AS avg_ms
      FROM health_checks WHERE "createdAt" > now() - interval '24 hours' GROUP BY 1, 2 ORDER BY 2`,
    adminPrisma.$queryRaw<{ target: string; up24: number; up7d: number; last_ok: boolean | null; last_ms: number | null; last_at: Date | null }[]>`
      SELECT target,
        AVG(CASE WHEN ok THEN 1 ELSE 0 END) FILTER (WHERE "createdAt" > now() - interval '24 hours')::float AS up24,
        AVG(CASE WHEN ok THEN 1 ELSE 0 END)::float AS up7d,
        (array_agg(ok ORDER BY "createdAt" DESC))[1] AS last_ok, (array_agg("latencyMs" ORDER BY "createdAt" DESC))[1] AS last_ms, MAX("createdAt") AS last_at
      FROM health_checks WHERE "createdAt" > now() - interval '7 days' GROUP BY 1 ORDER BY 1`,
    adminPrisma.$queryRaw<{ job: string; runs: bigint; failed: bigint; avg_ms: number; last_at: Date; last_ok: boolean }[]>`
      SELECT job, COUNT(*) AS runs, COUNT(*) FILTER (WHERE NOT ok) AS failed, AVG("durationMs")::float AS avg_ms, MAX("startedAt") AS last_at,
        (array_agg(ok ORDER BY "startedAt" DESC))[1] AS last_ok FROM job_runs WHERE "startedAt" > now() - interval '7 days' GROUP BY 1 ORDER BY 1`,
    adminPrisma.jobRun.findMany({ where: { ok: false }, orderBy: { startedAt: 'desc' }, take: 10 }),
    adminPrisma.incident.findMany({ orderBy: { startedAt: 'desc' }, take: 30 }),
    cpuPercent(),
  ]);
  const mem = process.memoryUsage();
  const d = dbInfo[0];
  const attachments = await safe(adminPrisma.$queryRaw<{ bytes: bigint }[]>`SELECT COALESCE(SUM(size), 0) AS bytes FROM ticket_attachments`, []);
  res.json({
    api: metricsSnapshot(window),
    process: {
      cpuPercent: cpu, rssMb: Math.round(mem.rss / 1048576), heapUsedMb: Math.round(mem.heapUsed / 1048576), heapTotalMb: Math.round(mem.heapTotal / 1048576),
      uptimeSec: Math.round(process.uptime()), node: process.version, pid: process.pid,
    },
    host: { loadavg: os.loadavg(), cpus: os.cpus().length, totalMemMb: Math.round(os.totalmem() / 1048576), freeMemMb: Math.round(os.freemem() / 1048576), platform: `${os.platform()} ${os.release()}` },
    database: {
      ok: dbOk, latencyMs: dbMs, sizeMb: d ? Math.round(n(d.size) / 1048576) : null, connections: d ? n(d.conns) : null, version: d?.version?.split(' ').slice(0, 2).join(' ') ?? null,
      tables: tables.map((t) => ({ table: t.table, sizeMb: Math.round((n(t.bytes) / 1048576) * 10) / 10, rows: Math.max(0, n(t.rows)) })),
      slowQueries: slow ? slow.map((q) => ({ query: q.query, calls: n(q.calls), meanMs: Math.round(q.mean_ms), totalMs: Math.round(q.total_ms) })) : null,
      slowQueriesNote: slow ? null : 'Turn on pg_stat_statements to list slow queries (Neon: CREATE EXTENSION pg_stat_statements;).',
    },
    redis: redisInfo,
    storage: { attachmentsMb: Math.round((n(attachments[0]?.bytes) / 1048576) * 10) / 10 },
    backups: { provider: process.env.BACKUP_PROVIDER || 'Neon point-in-time restore', note: process.env.BACKUP_NOTE || 'Neon keeps a restorable history of the database (7 days on the free plan). Restore from the Neon console → Branches → Restore.' },
    checks: checks.map((c) => ({ target: c.target, hour: c.hour, ok: n(c.ok), total: n(c.total), avgMs: Math.round(c.avg_ms || 0) })),
    uptime: uptime.map((u) => ({ target: u.target, up24: u.up24, up7d: u.up7d, lastOk: u.last_ok, lastMs: u.last_ms, lastAt: u.last_at })),
    jobs: jobs.map((j) => ({ job: j.job, runs: n(j.runs), failed: n(j.failed), avgMs: Math.round(j.avg_ms || 0), lastAt: j.last_at, lastOk: j.last_ok })),
    jobFailures: jobFailures.map((j) => ({ ...j, id: String(j.id) })), incidents,
  });
});

router.post('/incidents', requirePerm('infra.read', 'maintenance.write'), async (req, res) => {
  const b = req.body ?? {};
  const title = typeof b.title === 'string' ? b.title.trim().slice(0, 140) : '';
  if (!title) { res.status(400).json({ error: 'Add a title.' }); return; }
  const inc = await adminPrisma.incident.create({ data: {
    title, component: String(b.component || 'api').slice(0, 30), severity: ['minor', 'major', 'critical'].includes(b.severity) ? b.severity : 'minor',
    notes: typeof b.notes === 'string' ? b.notes.slice(0, 4000) : null,
  } });
  auditAdmin(req, 'incident.create', { type: 'incident', id: inc.id }, null, inc);
  res.json({ ok: true, incident: inc });
});

router.patch('/incidents/:id', requirePerm('infra.read', 'maintenance.write'), async (req, res) => {
  const before = await adminPrisma.incident.findUnique({ where: { id: String(req.params.id) } });
  if (!before) { res.status(404).json({ error: 'No such incident' }); return; }
  const b = req.body ?? {};
  const status = ['investigating', 'identified', 'monitoring', 'resolved'].includes(b.status) ? b.status : before.status;
  const after = await adminPrisma.incident.update({ where: { id: before.id }, data: {
    status, resolvedAt: status === 'resolved' ? before.resolvedAt ?? new Date() : null,
    ...(typeof b.notes === 'string' ? { notes: b.notes.slice(0, 4000) } : {}),
    ...(['minor', 'major', 'critical'].includes(b.severity) ? { severity: b.severity } : {}),
  } });
  auditAdmin(req, 'incident.update', { type: 'incident', id: before.id }, { status: before.status, severity: before.severity }, { status: after.status, severity: after.severity });
  res.json({ ok: true, incident: after });
});

// ── Advanced sync monitoring ───────────────────────────────────────────────────
router.get('/syncs/insights', requirePerm('syncs.read'), async (req, res) => {
  const days = daysOf(req, 7, 90);
  const start = since(days);
  const platforms = PLATFORM_TARGETS.map((p) => p.name);
  const [byPlatform, reasons, daily, dupHandles, overlapping, outages, uptime] = await Promise.all([
    adminPrisma.$queryRaw<{ platform: string; total: bigint; success: bigint; partial: bigint; failed: bigint; expired: bigint; avg_s: number | null; p95_s: number | null; items: bigint }[]>`
      SELECT c.platform::text AS platform, COUNT(*) AS total, COUNT(*) FILTER (WHERE r.status = 'success') AS success,
        COUNT(*) FILTER (WHERE r.status = 'partial') AS partial, COUNT(*) FILTER (WHERE r.status = 'failed') AS failed,
        COUNT(*) FILTER (WHERE r.status = 'expired') AS expired,
        AVG(EXTRACT(EPOCH FROM (r."finishedAt" - r."startedAt")))::float AS avg_s,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (r."finishedAt" - r."startedAt")))::float AS p95_s,
        SUM(r."itemsFetched") AS items
      FROM sync_runs r JOIN connections c ON c.id = r."connectionId" WHERE r."createdAt" >= ${start} GROUP BY 1 ORDER BY 1`,
    adminPrisma.$queryRaw<{ platform: string; reason: string; count: bigint; last: Date }[]>`
      SELECT c.platform::text AS platform, COALESCE(r."errorCode", 'unknown') AS reason, COUNT(*) AS count, MAX(r."createdAt") AS last
      FROM sync_runs r JOIN connections c ON c.id = r."connectionId" WHERE r."createdAt" >= ${start} AND r.status IN ('failed', 'expired', 'partial')
      GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30`,
    adminPrisma.$queryRaw<{ day: Date; platform: string; ok: bigint; failed: bigint }[]>`
      SELECT r."createdAt"::date AS day, c.platform::text AS platform, COUNT(*) FILTER (WHERE r.status IN ('success', 'partial')) AS ok,
        COUNT(*) FILTER (WHERE r.status IN ('failed', 'expired')) AS failed
      FROM sync_runs r JOIN connections c ON c.id = r."connectionId" WHERE r."createdAt" >= ${start} GROUP BY 1, 2 ORDER BY 1`,
    // The same platform handle linked by several accounts (impersonation or duplicate accounts).
    adminPrisma.$queryRaw<{ platform: string; username: string; accounts: bigint; userIds: string[] }[]>`
      SELECT platform::text AS platform, lower(username) AS username, COUNT(DISTINCT "userId") AS accounts, array_agg(DISTINCT "userId") AS "userIds"
      FROM connections WHERE "deletedAt" IS NULL GROUP BY 1, 2 HAVING COUNT(DISTINCT "userId") > 1 ORDER BY 3 DESC LIMIT 20`,
    // Two runs of one connection at the same time (duplicate jobs).
    adminPrisma.$queryRaw<{ connectionId: string; platform: string; count: bigint; last: Date }[]>`
      SELECT a."connectionId", c.platform::text AS platform, COUNT(*) AS count, MAX(a."createdAt") AS last
      FROM sync_runs a JOIN sync_runs b ON a."connectionId" = b."connectionId" AND a.id < b.id
        AND a."startedAt" IS NOT NULL AND b."startedAt" IS NOT NULL
        AND b."startedAt" < COALESCE(a."finishedAt", a."startedAt" + interval '10 minutes') AND b."startedAt" >= a."startedAt"
      JOIN connections c ON c.id = a."connectionId"
      WHERE a."createdAt" >= ${start} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20`,
    adminPrisma.incident.findMany({ where: { component: { in: platforms } }, orderBy: { startedAt: 'desc' }, take: 30 }),
    adminPrisma.$queryRaw<{ target: string; up: number; avg_ms: number }[]>`
      SELECT target, AVG(CASE WHEN ok THEN 1 ELSE 0 END)::float AS up, AVG("latencyMs")::float AS avg_ms FROM health_checks
      WHERE target = ANY(${platforms}) AND "createdAt" >= ${start} GROUP BY 1`,
  ]);
  res.json({
    days,
    platforms: byPlatform.map((p) => ({ platform: p.platform, total: n(p.total), success: n(p.success), partial: n(p.partial), failed: n(p.failed), expired: n(p.expired),
      successRate: n(p.total) ? (n(p.success) + n(p.partial)) / n(p.total) : 0, avgSec: p.avg_s, p95Sec: p.p95_s, items: n(p.items) })),
    reasons: reasons.map((r) => ({ platform: r.platform, reason: r.reason, count: n(r.count), last: r.last })),
    daily: daily.map((d) => ({ day: iso(d.day), platform: d.platform, ok: n(d.ok), failed: n(d.failed) })),
    duplicates: {
      handles: dupHandles.map((d) => ({ platform: d.platform, username: d.username, accounts: n(d.accounts), userIds: d.userIds })),
      overlappingRuns: overlapping.map((o) => ({ connectionId: o.connectionId, platform: o.platform, count: n(o.count), last: o.last })),
    },
    outages, uptime: uptime.map((u) => ({ platform: u.target, uptime: u.up, avgMs: Math.round(u.avg_ms || 0) })),
  });
});

async function retryRun(userId: string, connectionId: string): Promise<void> {
  const { runSync } = await import('../gitservice/services/sync.service');
  runSync(userId, connectionId, 'manual').catch((err) => logger.warn({ err, connectionId }, 'admin retry failed'));
}

router.post('/syncs/:id/retry', requirePerm('syncs.retry'), async (req, res) => {
  const run = await adminPrisma.syncRun.findUnique({ where: { id: String(req.params.id) }, select: { id: true, userId: true, connectionId: true, status: true } });
  if (!run) { res.status(404).json({ error: 'No such sync run' }); return; }
  if (['running', 'queued'].includes(run.status)) { res.status(409).json({ error: 'This sync is still running.' }); return; }
  await retryRun(run.userId, run.connectionId);
  auditAdmin(req, 'sync.retry', { type: 'connection', id: run.connectionId }, { runId: run.id, status: run.status }, 'retried');
  res.json({ ok: true });
});

router.post('/syncs/retry-failed', requirePerm('syncs.retry'), async (req, res) => {
  const hours = Math.max(1, Math.min(72, Number(req.body?.hours) || 24));
  const failed = await adminPrisma.syncRun.findMany({
    where: { status: { in: ['failed'] }, createdAt: { gte: new Date(Date.now() - hours * 3600_000) } },
    distinct: ['connectionId'], select: { userId: true, connectionId: true }, take: 50, orderBy: { createdAt: 'desc' },
  });
  // Staggered so a bulk retry never hammers a platform.
  failed.forEach((f, i) => setTimeout(() => { void retryRun(f.userId, f.connectionId); }, i * 2000));
  auditAdmin(req, 'sync.retry_failed', { type: 'syncs' }, null, { hours, connections: failed.length });
  res.json({ ok: true, retrying: failed.length });
});

// ── Export centre ──────────────────────────────────────────────────────────────
const LIMIT = 10_000;
export const DATASETS: Record<string, { perm: 'export.run'; title: string; load: (days: number) => Promise<Row[]> }> = {
  users: { perm: 'export.run', title: 'Users', load: async () => (await adminPrisma.user.findMany({ take: LIMIT, orderBy: { createdAt: 'desc' },
    select: { id: true, handle: true, displayName: true, email: true, plan: true, role: true, coins: true, country: true, betaTester: true, createdAt: true, lastSeenAt: true, deletedAt: true } })) },
  subscriptions: { perm: 'export.run', title: 'Subscriptions', load: async () => (await adminPrisma.subscription.findMany({ take: LIMIT, orderBy: { createdAt: 'desc' },
    select: { userId: true, plan: true, provider: true, status: true, currentPeriodEnd: true, canceledAt: true, createdAt: true } })) },
  payments: { perm: 'export.run', title: 'Payments', load: async (d) => (await adminPrisma.payment.findMany({ where: { createdAt: { gte: since(d) } }, take: LIMIT, orderBy: { createdAt: 'desc' },
    select: { id: true, userId: true, provider: true, providerRef: true, amount: true, currency: true, status: true, plan: true, refundedAmt: true, createdAt: true } })) },
  revenue: { perm: 'export.run', title: 'Revenue by month', load: async () => (await adminPrisma.$queryRaw<Row[]>`
    SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month, currency, SUM(amount)::bigint AS gross, SUM("refundedAmt")::bigint AS refunded,
           (SUM(amount) - SUM("refundedAmt"))::bigint AS net, COUNT(*)::int AS payments
    FROM payments WHERE status <> 'failed' GROUP BY 1, 2 ORDER BY 1`) },
  analytics: { perm: 'export.run', title: 'Daily activity', load: async (d) => (await adminPrisma.$queryRaw<Row[]>`
    SELECT to_char(g::date, 'YYYY-MM-DD') AS day,
      (SELECT COUNT(*) FROM user_activity_days a WHERE a.day = g::date)::int AS dau,
      (SELECT COUNT(*) FROM users u WHERE u."createdAt"::date = g::date)::int AS signups,
      (SELECT COUNT(*) FROM product_events e WHERE e."createdAt"::date = g::date)::int AS events
    FROM generate_series(current_date - ${d}::int, current_date, interval '1 day') g ORDER BY 1`) },
  syncs: { perm: 'export.run', title: 'Sync runs', load: async (d) => (await adminPrisma.syncRun.findMany({ where: { createdAt: { gte: since(d) } }, take: LIMIT, orderBy: { createdAt: 'desc' },
    select: { id: true, userId: true, connectionId: true, status: true, trigger: true, itemsFetched: true, itemsPushed: true, errorCode: true, startedAt: true, finishedAt: true, createdAt: true } })) },
  feedback: { perm: 'export.run', title: 'Feedback', load: async (d) => (await adminPrisma.feedback.findMany({ where: { createdAt: { gte: since(d) } }, take: LIMIT, orderBy: { createdAt: 'desc' } })) },
  tickets: { perm: 'export.run', title: 'Support tickets', load: async (d) => (await adminPrisma.supportTicket.findMany({ where: { createdAt: { gte: since(d) } }, take: LIMIT, orderBy: { createdAt: 'desc' },
    select: { number: true, subject: true, category: true, priority: true, status: true, email: true, userId: true, assigneeId: true, createdAt: true, firstResponseAt: true, resolvedAt: true } })) },
  audit: { perm: 'export.run', title: 'Audit log', load: async (d) => (await adminPrisma.auditLog.findMany({ where: { createdAt: { gte: since(d) } }, take: LIMIT, orderBy: { createdAt: 'desc' },
    select: { createdAt: true, userId: true, action: true, targetType: true, targetId: true, ip: true, metadata: true } })) },
  ai: { perm: 'export.run', title: 'AI requests', load: async (d) => (await adminPrisma.$queryRaw<Row[]>`
    SELECT to_char("createdAt"::date, 'YYYY-MM-DD') AS day, provider, model, source, COUNT(*)::int AS requests, COUNT(*) FILTER (WHERE ok)::int AS ok,
           AVG("latencyMs")::int AS avg_ms, SUM("tokensIn")::bigint AS tokens_in, SUM("tokensOut")::bigint AS tokens_out
    FROM ai_request_logs WHERE "createdAt" >= now() - make_interval(days => ${d}::int) GROUP BY 1, 2, 3, 4 ORDER BY 1`) },
};

router.get('/export/:dataset', requirePerm('export.run'), async (req, res) => {
  const ds = DATASETS[String(req.params.dataset)];
  if (!ds) { res.status(404).json({ error: 'Unknown dataset' }); return; }
  const format = ['csv', 'json', 'pdf'].includes(String(req.query.format)) ? String(req.query.format) : 'csv';
  const days = daysOf(req, 90, 3650);
  const rows = (await ds.load(days)).map((r) => JSON.parse(toJson([r]))[0] as Row);
  const name = `overlay-${req.params.dataset}-${new Date().toISOString().slice(0, 10)}`;
  auditAdmin(req, 'export', { type: 'dataset', id: String(req.params.dataset) }, null, { format, rows: rows.length, days });
  res.setHeader('Cache-Control', 'no-store');
  if (format === 'json') { res.setHeader('Content-Type', 'application/json'); res.setHeader('Content-Disposition', `attachment; filename="${name}.json"`); res.send(toJson(rows)); return; }
  if (format === 'pdf') { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`); res.send(toPdf(`Overlay - ${ds.title}`, rows)); return; }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`); res.send(toCsv(rows));
});

router.get('/export', requirePerm('export.run'), (_req, res) => {
  res.json({ datasets: Object.entries(DATASETS).map(([id, d]) => ({ id, title: d.title })), formats: ['csv', 'json', 'pdf'], limit: LIMIT });
});

export default router;
