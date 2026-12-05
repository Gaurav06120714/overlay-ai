"use client";

// Insights: advanced analytics (DAU/WAU/MAU, growth, retention, geography, heatmap, revenue, conversion),
// product usage, AI analytics and app versions / crashes / releases.
import { useState } from "react";
import {
  BarList, Bars, Card, Days, Empty, Field, Grid, Heatmap, LineChart, Loaded, Pill, Split, Stat, Stats, Table,
  SERIES, ago, compact, dur, fmt, fmtDay, money, num, pct, useAct, useLoad, type Me,
} from "../ui";

// ── Analytics ────────────────────────────────────────────────────────────────
type Analytics = {
  days: number;
  current: { dau: number; wau: number; mau: number; prevMau: number; stickiness: number };
  active: { day: string; dau: number; wau: number; mau: number }[];
  growth: { day: string; signups: number; total: number }[];
  retention: { cohort: string; size: number; d1: number | null; d7: number | null; d30: number | null }[];
  countries: { country: string; users: number; active: number }[];
  heatmap: { dow: number; hour: number; count: number }[];
  plans: Record<string, number>; totalUsers: number;
  revenue: { mrr: number; currency: string; pricesConfigured: boolean; activePaid: number; giftedActive: number; churn30: number; byMonth: { month: string; currency: string; gross: number; net: number; count: number }[] };
  conversion: { paidOrGifted: number; paid: number; signupToConnected: number; signupToWeek2: number; cohortSize: number };
};

const countryName = (c: string) => {
  if (c === "Unknown" || c.length !== 2) return c;
  try { return new Intl.DisplayNames(undefined, { type: "region" }).of(c) ?? c; } catch { return c; }
};

export function Analytics() {
  const [days, setDays] = useState(30);
  const q = useLoad<Analytics>(`/analytics?days=${days}`);
  return (
    <>
      <div className="c-toolbar"><Days value={days} onChange={setDays} options={[7, 30, 90, 180]} /></div>
      <Loaded q={q}>{(d) => {
        const mauDelta = d.current.prevMau ? d.current.mau / d.current.prevMau - 1 : null;
        const signups = d.growth.reduce((s, g) => s + g.signups, 0);
        const months = [...new Set(d.revenue.byMonth.map((m) => m.month))];
        const currencies = [...new Set(d.revenue.byMonth.map((m) => m.currency))].slice(0, 4);
        return (
          <>
            <Stats>
              <Stat label="DAU" value={num(d.current.dau)} sub="active today" />
              <Stat label="WAU" value={num(d.current.wau)} sub="last 7 days" />
              <Stat label="MAU" value={num(d.current.mau)} delta={mauDelta} sub=" vs previous 30 days" />
              <Stat label="Stickiness" value={pct(d.current.stickiness)} sub="DAU ÷ MAU" />
              <Stat label="Sign-ups" value={num(signups)} sub={`last ${d.days} days`} />
              <Stat label="People" value={num(d.totalUsers)} sub="not banned" />
            </Stats>
            <Card title="Active people" sub="Distinct people who used the site or apps, per day. WAU and MAU are rolling windows.">
              <LineChart labels={d.active.map((a) => a.day)} series={[
                { name: "DAU", values: d.active.map((a) => a.dau) },
                { name: "WAU", values: d.active.map((a) => a.wau) },
                { name: "MAU", values: d.active.map((a) => a.mau) },
              ]} height={240} />
            </Card>
            <Grid>
              <Card title="New sign-ups per day"><Bars labels={d.growth.map((g) => g.day)} values={d.growth.map((g) => g.signups)} /></Card>
              <Card title="Total people"><LineChart area labels={d.growth.map((g) => g.day)} series={[{ name: "People", values: d.growth.map((g) => g.total) }]} /></Card>
            </Grid>
            <Card title="Retention by weekly cohort" sub="Share of each week’s sign-ups who came back on day 1, in week 2 (days 7–13) and around day 30. Blank = too early to tell.">
              {d.retention.length === 0 ? <Empty title="No cohorts yet" /> : (
                <div className="c-table-wrap">
                  <table className="c-table c-cohort">
                    <thead><tr><th>Week of</th><th>Sign-ups</th><th>Day 1</th><th>Day 7</th><th>Day 30</th></tr></thead>
                    <tbody>{d.retention.slice().reverse().map((r) => (
                      <tr key={r.cohort}>
                        <td>{fmtDay(r.cohort)}</td><td>{r.size.toLocaleString()}</td>
                        {[r.d1, r.d7, r.d30].map((v, i) => (
                          <td key={i} className="c-heatcell" style={v == null ? undefined : { background: `color-mix(in oklab, var(--s1) ${Math.round(8 + v * 80)}%, transparent)` }}>{v == null ? "" : pct(v)}</td>
                        ))}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </Card>
            <Grid>
              <Card title="Where people are" sub="From the sign-in network’s country (or browser region). Active = seen in 30 days.">
                <BarList rows={d.countries.map((c) => ({ label: countryName(c.country), value: c.users, sub: `${c.active.toLocaleString()} active`, key: c.country }))} />
              </Card>
              <Card title="When people are active" sub={`Events and sign-ins by weekday and hour, last ${d.days} days`}>
                <Heatmap cells={d.heatmap} />
              </Card>
            </Grid>
            <Grid>
              <Card title="Plans">
                <Split parts={[
                  { name: "Free", value: d.plans.free ?? 0, color: "var(--neutral)" },
                  { name: "Pro", value: d.plans.pro ?? 0, color: SERIES[0] },
                  { name: "Max", value: d.plans.max ?? 0, color: SERIES[6] },
                ]} />
                <h3 className="c-h3">Conversion</h3>
                <dl className="c-dl">
                  <dt>On Pro or Max (incl. gifts)</dt><dd>{pct(d.conversion.paidOrGifted, 1)}</dd>
                  <dt>Paying subscribers</dt><dd>{pct(d.conversion.paid, 1)}</dd>
                  <dt>Sign-up → connected a platform</dt><dd>{pct(d.conversion.signupToConnected)}</dd>
                  <dt>Sign-up → came back after a week</dt><dd>{pct(d.conversion.signupToWeek2)}</dd>
                </dl>
                <small className="c-muted">Sign-up funnels use the {d.conversion.cohortSize.toLocaleString()} people who joined in the last {d.days} days.</small>
              </Card>
              <Card title="Revenue" sub="Gifted plans are counted separately and never as revenue.">
                <Stats>
                  <Stat label="MRR" value={d.revenue.pricesConfigured ? money(d.revenue.mrr, d.revenue.currency) : "—"} sub={d.revenue.pricesConfigured ? "from active paid plans" : "set PLAN_PRICES"} />
                  <Stat label="Paid subscribers" value={num(d.revenue.activePaid)} />
                  <Stat label="Gifted" value={num(d.revenue.giftedActive)} sub="active gifts" />
                  <Stat label="Churn" value={pct(d.revenue.churn30, 1)} sub="cancelled, 30 days" tone={d.revenue.churn30 > 0.08 ? "warn" : ""} />
                </Stats>
                {months.length ? (
                  <Bars labels={months} fmtX={(m) => new Date(m + "T00:00:00").toLocaleDateString(undefined, { month: "short" })} fmtY={(v) => compact(Math.round(v / 100))}
                    stack={currencies.map((c, i) => ({ name: `Net ${c}`, color: SERIES[i], values: months.map((m) => d.revenue.byMonth.find((x) => x.month === m && x.currency === c)?.net ?? 0) }))} />
                ) : <Empty title="No payments in the last year" />}
              </Card>
            </Grid>
          </>
        );
      }}</Loaded>
    </>
  );
}

// ── Product usage ────────────────────────────────────────────────────────────
type Usage = {
  days: number; totals: Record<string, { events: number; users: number; devices: number }>;
  daily: { day: string; name: string; count: number }[];
  interviews: { started: number; completed: number; completionRate: number | null; avgDurationSec: number | null; avgAnswers: number | null };
  models: { provider: string; model: string; count: number }[];
  adoption: { feature: string; devices: number; uses: number; share: number }[];
  activeDevices: number; activeUsers: number; sources: Record<string, number>;
};
const EVENT_LABEL: Record<string, string> = {
  interview_started: "Interviews started", interview_completed: "Interviews completed", ai_answer: "AI answers", practice_completed: "Practice (Mac)",
  web_practice_completed: "Practice (web)", resume_uploaded: "Resumes uploaded", screenshot_taken: "Screenshots", extension_problem: "Extension problems",
  app_open: "App opens", feature_used: "Feature uses", crash: "Crashes", update_installed: "Updates installed", update_failed: "Update failures",
};
const FEATURE_LABEL: Record<string, string> = { ask_bar: "Ask bar", pdf_export: "PDF export", recap: "Session recap", model_download: "Local model download", screenshot_answer: "Screenshot answers" };

export function Usage() {
  const [days, setDays] = useState(30);
  const q = useLoad<Usage>(`/usage?days=${days}`);
  return (
    <>
      <div className="c-toolbar"><Days value={days} onChange={setDays} options={[7, 30, 90]} />
        <span className="c-muted">Anonymous counts only — never transcripts, answers, resumes, audio or keys.</span></div>
      <Loaded q={q}>{(d) => {
        const t = (k: string) => d.totals[k]?.events ?? 0;
        const dayList = [...new Set(d.daily.map((x) => x.day))].sort();
        const series = ["interview_started", "ai_answer", "practice_completed", "screenshot_taken"].map((n) => ({ name: EVENT_LABEL[n], values: dayList.map((day) => d.daily.find((x) => x.day === day && x.name === n)?.count ?? 0) }));
        if (!Object.keys(d.totals).length) return <Empty title="No usage events yet" icon="📈">Events appear once people use Mac app v-next (with “Share anonymous usage stats” on), the web app or the extension.</Empty>;
        return (
          <>
            <Stats>
              <Stat label="Interviews" value={num(t("interview_started"))} sub={`${num(t("interview_completed"))} finished`} />
              <Stat label="Completion" value={pct(d.interviews.completionRate)} sub="finished ÷ started" />
              <Stat label="Avg interview" value={dur(d.interviews.avgDurationSec)} sub={d.interviews.avgAnswers != null ? `${d.interviews.avgAnswers.toFixed(1)} answers` : ""} />
              <Stat label="AI answers" value={num(t("ai_answer"))} />
              <Stat label="Practice" value={num(t("practice_completed") + t("web_practice_completed"))} sub="sessions" />
              <Stat label="Active devices" value={num(d.activeDevices)} sub={`${num(d.activeUsers)} signed-in people`} />
            </Stats>
            <Card title="Key actions per day">{dayList.length ? <LineChart labels={dayList} series={series} height={240} /> : <Empty title="No key actions in this range" />}</Card>
            <Grid>
              <Card title="Feature adoption" sub="Share of active devices that used each feature at least once.">
                <BarList rows={d.adoption.map((a) => ({ label: FEATURE_LABEL[a.feature] ?? a.feature, value: a.share, sub: `${a.uses.toLocaleString()} uses`, key: a.feature }))} fmtV={(v) => pct(v)} max={1} />
              </Card>
              <Card title="Models used for answers">
                <BarList rows={d.models.map((m) => ({ label: m.model, sub: m.provider, value: m.count, key: m.provider + m.model }))} color={SERIES[2]} />
              </Card>
            </Grid>
            <Grid>
              <Card title="All events">
                <Table rows={Object.entries(d.totals).sort((a, b) => b[1].events - a[1].events)} keyOf={([k]) => k} cols={[
                  { h: "Event", c: ([k]) => EVENT_LABEL[k] ?? k },
                  { h: "Count", c: ([, v]) => v.events.toLocaleString(), cls: "num" },
                  { h: "Devices", c: ([, v]) => v.devices.toLocaleString(), cls: "num" },
                  { h: "People", c: ([, v]) => v.users.toLocaleString(), cls: "num" },
                ]} />
              </Card>
              <Card title="By client">
                <Split parts={[["mac", "Mac app"], ["web", "Web"], ["extension", "Extension"], ["server", "Server"]].map(([k, n]) => ({ name: n, value: d.sources[k] ?? 0 }))} />
              </Card>
            </Grid>
          </>
        );
      }}</Loaded>
    </>
  );
}

// ── AI analytics ─────────────────────────────────────────────────────────────
type AiRes = {
  days: number; source: string | null;
  totals: { requests: number; ok: number; errorRate: number; tokensIn: number; tokensOut: number; estCostUsd: number };
  providers: { provider: string; requests: number; successRate: number; avgMs: number; estCostUsd: number; tokens: number }[];
  models: { provider: string; model: string; requests: number; successRate: number; avgMs: number; p95Ms: number; tokensIn: number; tokensOut: number; estCostUsd: number }[];
  daily: { day: string; provider: string; requests: number; failed: number; avgMs: number }[];
  errors: { provider: string; code: string; count: number }[];
  bySource: Record<string, number>; byFeature: { feature: string; count: number }[]; costNote: string;
  outcomes?: { day: string; feature: string; answered: number; busy: number; limited: number; people: number }[];
  grading?: { mode: string; graded: number; unreadable: number; retried: number; capped: number; avgScore: number | null }[];
  scoreHistogram?: number[];
};
const MODE_LABEL: Record<string, string> = { general: "General", coding: "Coding", behavioral: "Behavioral", system_design: "System design", hr: "HR round" };
const WHERE: Record<string, string> = { web_practice: "Web practice", mac_app: "Mac app (Overlay cloud)", study_buddy: "Study Buddy" };
const usd = (v: number) => (v < 1 ? `$${v.toFixed(3)}` : `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`);
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v}ms`);

export function Ai() {
  const [days, setDays] = useState(7);
  const [source, setSource] = useState<"" | "server" | "mac">("");
  const q = useLoad<AiRes>(`/ai?days=${days}&source=${source}`);
  return (
    <>
      <div className="c-toolbar">
        <Days value={days} onChange={setDays} options={[1, 7, 30, 90]} />
        <div className="c-chips" role="group" aria-label="Source">
          {([["", "All"], ["server", "Overlay cloud"], ["mac", "Mac app (own keys / local)"]] as const).map(([v, l]) => <button key={v} aria-pressed={source === v} onClick={() => setSource(v)}>{l}</button>)}
        </div>
      </div>
      <Loaded q={q}>{(d) => {
        if (!d.totals.requests) return <Empty title="No AI requests in this range" icon="✦" />;
        const dayList = [...new Set(d.daily.map((x) => x.day))].sort();
        const provs = d.providers.slice(0, 7).map((p) => p.provider);
        const sum = (day: string, k: "requests" | "failed") => d.daily.filter((x) => x.day === day).reduce((s, x) => s + x[k], 0);
        const latency = (day: string) => { const r = d.daily.filter((x) => x.day === day); const n = r.reduce((s, x) => s + x.requests, 0); return n ? Math.round(r.reduce((s, x) => s + x.avgMs * x.requests, 0) / n) : null; };
        return (
          <>
            <Stats>
              <Stat label="Requests" value={compact(d.totals.requests)} />
              <Stat label="Error rate" value={pct(d.totals.errorRate, 1)} tone={d.totals.errorRate > 0.05 ? "bad" : d.totals.errorRate > 0.02 ? "warn" : "good"} />
              <Stat label="Tokens in" value={compact(d.totals.tokensIn)} />
              <Stat label="Tokens out" value={compact(d.totals.tokensOut)} />
              <Stat label="Est. cost" value={usd(d.totals.estCostUsd)} sub={`last ${d.days} days`} />
            </Stats>
            {!!d.outcomes?.length && (
              <Card title="What people saw" sub="One row per question asked. Busy: every free AI service failed, so they got an error. Limited: they hit 20 a minute or 400 a day." pad={false}>
                <Table rows={d.outcomes} keyOf={(o) => o.day + o.feature} cols={[
                  { h: "Day", c: (o) => o.day },
                  { h: "Where", c: (o) => WHERE[o.feature] ?? o.feature.replace(/_/g, " ") },
                  { h: "People", c: (o) => o.people.toLocaleString(), cls: "num" },
                  { h: "Answered", c: (o) => o.answered.toLocaleString(), cls: "num" },
                  { h: "Busy", c: (o) => (o.busy ? <Pill tone={o.busy / (o.answered + o.busy) > 0.05 ? "bad" : "warn"}>{o.busy.toLocaleString()}</Pill> : "0"), cls: "num" },
                  { h: "Limited", c: (o) => (o.limited ? <Pill tone="warn">{o.limited.toLocaleString()}</Pill> : "0"), cls: "num" },
                ]} />
              </Card>
            )}
            {!!d.grading?.length && (
              <Grid>
                <Card title="Answer grading" sub="Practice answers graded in the Mac app by the shared rubric. Unreadable: the AI's reply couldn't be read even after a retry. Capped: a confident but wrong answer was held down." pad={false}>
                  <Table rows={d.grading} keyOf={(g) => g.mode} cols={[
                    { h: "Type", c: (g) => MODE_LABEL[g.mode] ?? g.mode },
                    { h: "Graded", c: (g) => g.graded.toLocaleString(), cls: "num" },
                    { h: "Avg score", c: (g) => (g.avgScore == null ? "—" : `${g.avgScore}/10`), cls: "num" },
                    { h: "Unreadable", c: (g) => <Pill tone={g.unreadable / g.graded > 0.05 ? "bad" : g.unreadable ? "warn" : "good"}>{pct(g.unreadable / g.graded, 1)}</Pill> },
                    { h: "Retried", c: (g) => pct(g.retried / g.graded, 1), cls: "num" },
                    { h: "Capped", c: (g) => pct(g.capped / g.graded, 1), cls: "num" },
                  ]} />
                </Card>
                <Card title="Score distribution" sub="Every graded practice answer, 0 to 10.">
                  <Bars labels={Array.from({ length: 11 }, (_, i) => String(i))} values={d.scoreHistogram ?? []} color={SERIES[1]} />
                </Card>
              </Grid>
            )}
            <Card title="Requests per day by provider">
              <Bars labels={dayList} stack={provs.map((p, i) => ({ name: p, color: SERIES[i], values: dayList.map((day) => d.daily.find((x) => x.day === day && x.provider === p)?.requests ?? 0) }))} />
            </Card>
            <Grid>
              <Card title="Average latency"><LineChart labels={dayList} series={[{ name: "Avg latency", values: dayList.map(latency) }]} fmtY={(v) => ms(Math.round(v))} /></Card>
              <Card title="Failed requests"><Bars labels={dayList} values={dayList.map((day) => sum(day, "failed"))} color="var(--bad)" /></Card>
            </Grid>
            <Card title="Providers and models" pad={false}>
              <Table rows={d.models} keyOf={(m) => m.provider + m.model} cols={[
                { h: "Provider", c: (m) => m.provider },
                { h: "Model", c: (m) => <code>{m.model}</code> },
                { h: "Requests", c: (m) => m.requests.toLocaleString(), cls: "num" },
                { h: "Success", c: (m) => <Pill tone={m.successRate >= 0.98 ? "good" : m.successRate >= 0.9 ? "warn" : "bad"}>{pct(m.successRate, 1)}</Pill> },
                { h: "Avg", c: (m) => ms(m.avgMs), cls: "num" },
                { h: "p95", c: (m) => ms(m.p95Ms), cls: "num" },
                { h: "Tokens in / out", c: (m) => `${compact(m.tokensIn)} / ${compact(m.tokensOut)}`, cls: "num" },
                { h: "Est. cost", c: (m) => usd(m.estCostUsd), cls: "num" },
              ]} />
            </Card>
            <Grid cols={3}>
              <Card title="Errors"><BarList rows={d.errors.map((e) => ({ label: e.code, sub: e.provider, value: e.count, key: e.provider + e.code }))} color="var(--bad)" /></Card>
              <Card title="By feature"><BarList rows={d.byFeature.map((f) => ({ label: f.feature.replace(/_/g, " "), value: f.count, key: f.feature }))} color={SERIES[2]} /></Card>
              <Card title="By source"><Split parts={[{ name: "Overlay cloud", value: d.bySource.server ?? 0 }, { name: "Mac app", value: d.bySource.mac ?? 0 }]} /></Card>
            </Grid>
            <p className="c-muted c-foot">{d.costNote} Mac app tokens are estimated from answer length; prompts are never sent.</p>
          </>
        );
      }}</Loaded>
    </>
  );
}

// ── App versions ─────────────────────────────────────────────────────────────
type Release = { latestVersion?: string; minVersion?: string; notes?: string; downloadUrl?: string; publishedAt?: string };
type Versions = {
  days: number; release: Release; history: Release[]; latest: string | null; devices: number; outdated: number; belowMin: number;
  versions: { version: string; devices: number }[]; macos: { version: string; devices: number }[];
  adoption: { day: string; share: number; devices: number }[];
  updateFailures: { reason: string; version: string; count: number }[];
  crashes: { kind: string; reason: string; version: string; count: number; devices: number; last: string }[];
  crashDaily: { day: string; count: number }[];
};

export function Versions({ me }: { me: Me }) {
  const [days, setDays] = useState(30);
  const q = useLoad<Versions>(`/versions?days=${days}`);
  const { run, busy } = useAct();
  const [form, setForm] = useState<Release | null>(null);
  const can = me.permissions.includes("versions.write");
  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const forcing = form.minVersion && q.data?.release.minVersion !== form.minVersion;
    if (await run("/versions/release", "PUT", form, { ok: "Release published", confirm: {
      title: `Publish ${form.latestVersion}?`,
      body: forcing ? `Apps older than ${form.minVersion} will be told they must update before continuing.` : "Apps will offer this version as an update.",
      danger: !!forcing,
    } })) { setForm(null); q.reload(); }
  };
  return (
    <>
      <div className="c-toolbar"><Days value={days} onChange={setDays} options={[7, 30, 90]} /></div>
      <Loaded q={q}>{(d) => {
        const vs = d.versions.slice(0, 7);
        return (
          <>
            <Stats>
              <Stat label="Latest" value={d.latest ?? "—"} sub={d.release.publishedAt ? `published ${ago(d.release.publishedAt)}` : "from devices"} />
              <Stat label="Mac devices" value={num(d.devices)} sub={`active in ${d.days} days`} />
              <Stat label="On latest" value={pct(d.devices ? (d.versions.find((v) => v.version === d.latest)?.devices ?? 0) / d.devices : null)} />
              <Stat label="Outdated" value={num(d.outdated)} tone={d.outdated ? "warn" : ""} sub="devices" />
              <Stat label="Below minimum" value={num(d.belowMin)} tone={d.belowMin ? "bad" : ""} sub={d.release.minVersion ? `< ${d.release.minVersion}` : "no minimum set"} />
              <Stat label="Crashes" value={num(d.crashes.reduce((s, c) => s + c.count, 0))} sub={`${d.days} days`} tone={d.crashes.length ? "warn" : "good"} />
            </Stats>
            <Grid>
              <Card title="App versions in use"><BarList rows={vs.map((v) => ({ label: v.version, value: v.devices, sub: v.version === d.latest ? "latest" : undefined, key: v.version }))} /></Card>
              <Card title="macOS versions"><BarList rows={d.macos.slice(0, 8).map((v) => ({ label: v.version, value: v.devices, key: v.version }))} color={SERIES[2]} /></Card>
            </Grid>
            <Grid>
              <Card title={`Adoption of ${d.latest ?? "latest"}`} sub="Share of each day’s active devices on the latest version.">
                <LineChart area labels={d.adoption.map((a) => a.day)} series={[{ name: "On latest", values: d.adoption.map((a) => a.share) }]} fmtY={(v) => pct(v)} yMax={1} />
              </Card>
              <Card title="Crashes per day"><Bars labels={d.crashDaily.map((c) => c.day)} values={d.crashDaily.map((c) => c.count)} color="var(--bad)" /></Card>
            </Grid>
            <Grid>
              <Card title="Crash reports" sub="Kind and short reason only (paths, emails and tokens are stripped on the device and again on the server).">
                <Table rows={d.crashes} keyOf={(c, i) => c.kind + c.version + i} empty="No crashes. 🎉" cols={[
                  { h: "Kind", c: (c) => <Pill tone="bad">{c.kind}</Pill> },
                  { h: "Reason", c: (c) => <span className="c-mono c-clip">{c.reason || "—"}</span> },
                  { h: "Version", c: (c) => c.version },
                  { h: "Count", c: (c) => c.count, cls: "num" },
                  { h: "Devices", c: (c) => c.devices, cls: "num" },
                  { h: "Last", c: (c) => ago(c.last) },
                ]} />
              </Card>
              <Card title="Update failures">
                <Table rows={d.updateFailures} keyOf={(f, i) => f.reason + f.version + i} empty="No failed updates." cols={[
                  { h: "Reason", c: (f) => f.reason }, { h: "From version", c: (f) => f.version }, { h: "Count", c: (f) => f.count, cls: "num" },
                ]} />
              </Card>
            </Grid>
            <Grid>
              <Card title="Current release" actions={can && !form && <button className="c-btn" onClick={() => setForm({ latestVersion: d.release.latestVersion ?? d.latest ?? "", minVersion: d.release.minVersion ?? "", notes: "", downloadUrl: d.release.downloadUrl ?? "" })}>Publish a release</button>}>
                {form ? (
                  <form className="c-stack" onSubmit={publish}>
                    <div className="c-form-grid">
                      <Field label="Latest version"><input className="c-input" required placeholder="1.8.0" value={form.latestVersion} onChange={(e) => setForm({ ...form, latestVersion: e.target.value })} /></Field>
                      <Field label="Minimum version (force update)" hint="Leave empty to never force"><input className="c-input" placeholder="1.6.0" value={form.minVersion} onChange={(e) => setForm({ ...form, minVersion: e.target.value })} /></Field>
                    </div>
                    <Field label="Download URL (https)"><input className="c-input" value={form.downloadUrl} onChange={(e) => setForm({ ...form, downloadUrl: e.target.value })} /></Field>
                    <Field label="Release notes"><textarea className="c-input" rows={5} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
                    <div className="c-row"><button className="c-btn" disabled={busy}>Publish</button><button type="button" className="c-btn ghost" onClick={() => setForm(null)}>Cancel</button></div>
                  </form>
                ) : d.release.latestVersion ? (
                  <dl className="c-dl">
                    <dt>Latest</dt><dd>{d.release.latestVersion}</dd>
                    <dt>Minimum</dt><dd>{d.release.minVersion || "none (no forced updates)"}</dd>
                    <dt>Published</dt><dd>{fmt(d.release.publishedAt)}</dd>
                    {d.release.downloadUrl && <><dt>Download</dt><dd><a className="c-link" href={d.release.downloadUrl}>link</a></dd></>}
                  </dl>
                ) : <Empty title="No release published here yet">The Mac app checks GitHub releases. Publishing here adds a minimum version and notes via /api/config.</Empty>}
              </Card>
              <Card title="Release history">
                {d.history.length === 0 ? <Empty title="No history yet" /> : (
                  <ul className="c-timeline">{d.history.map((h, i) => (
                    <li key={i}><b>{h.latestVersion}</b>{h.minVersion && <small className="c-muted"> · min {h.minVersion}</small>}<small className="c-muted c-block">{fmt(h.publishedAt)}</small>{h.notes && <p className="c-notes">{h.notes}</p>}</li>
                  ))}</ul>
                )}
              </Card>
            </Grid>
          </>
        );
      }}</Loaded>
    </>
  );
}
