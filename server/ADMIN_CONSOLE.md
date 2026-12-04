# Admin control centre (admin.overlayai.dev)

The console is `web/src/app/admin` (UI) on top of `server/src/console` (API). Every `/api/admin/*` route
checks a permission on the server (`console/rbac.ts`). The UI only hides what a role can't open.

## Roles

| Role | Can |
| --- | --- |
| Owner | Everything. The emails in `ADMIN_EMAILS` are always owners and can't be removed or demoted in the console. |
| Super Admin | Everything, but can only manage roles below their own. |
| Support | People (read), support tickets, feedback, announcements (read), sync runs and retries, versions (read). |
| Analyst | Analytics, product usage, AI, versions, growth, infrastructure, sync monitoring, exports (read-only). |
| Moderator | People (read and ban), feedback, support (read), audit log. |

Add people under **Team & roles**. They need to have signed in to Overlay once. Every change is written to
the audit log with before and after values.

## Two-factor authentication

Each admin can turn on TOTP 2FA under **My account**. An owner can require it for the whole team under
**Security**; you must turn it on for yourself first, so you can't lock yourself out. A verified sign-in stays
verified for 12 hours (kept in Redis, keyed on the session family, so refresh-token rotation doesn't ask
again). If an owner loses their authenticator, another owner can't reset it from the console yet. Clear it in
the database: `UPDATE admin_members SET "totpEnabled" = false, "totpSecret" = NULL WHERE "userId" = '…';`

## Configuration (all optional)

| Variable | What it does | Default |
| --- | --- | --- |
| `ADMIN_EMAILS` | Owner accounts, comma-separated (already set on Render). | none |
| `PLAN_PRICES` | Monthly price per plan in minor units, for MRR. Example: `pro=499,max=999`. Gifts never count. | MRR shows "set PLAN_PRICES" |
| `PLAN_CURRENCY` | Currency for MRR. | `USD` |
| `AI_PRICES` | Override AI list prices per million tokens, `provider=in/out`, e.g. `groq=0.59/0.79,gemini=0.3/2.5`. | Built-in list prices (`console/aiUsage.ts`) |
| `BACKUP_PROVIDER`, `BACKUP_NOTE` | Text shown under Infrastructure → Backups. | Neon point-in-time restore |
| `KEEP_AWAKE_URL` | Also used as the API uptime check. | already set |

**Slow queries:** the Infrastructure page lists the slowest queries when `pg_stat_statements` is on. On Neon,
run `CREATE EXTENSION IF NOT EXISTS pg_stat_statements;` once in the SQL editor.

## Database

Migration `server/prisma/migrations/20261204120000_admin_control_centre` only adds tables, columns and an
enum value (nothing is dropped or rewritten). `start.sh` applies it with `prisma migrate deploy` on the next
deploy.

## Scheduled jobs (server.ts)

- Announcements: every minute (sends scheduled ones).
- Health checks: every 5 minutes, plus 30 s after boot (database, Redis, the API and the four coding
  platforms). Two failures in a row open an incident, which resolves itself when the check passes.
- Pruning: daily at 02:30. Product events and AI logs older than 180 days, and health checks older than
  30 days, are removed.
- Existing jobs (gift expiry, retention mails, review mails, stats refresh) are timed and listed under
  Infrastructure → Scheduled jobs.

## What is and isn't collected

Product events (`/api/telemetry`) accept a fixed list of event names and property keys
(`console/telemetry.ts`). Anything else is dropped on the server. Crash reasons have paths, emails, URLs and
long tokens stripped. Transcripts, answers, audio, screenshots, resumes, file names and API keys are never
sent. The Mac app sends events only while **Share anonymous usage stats** is on (General). AI request logs
keep provider, model, timing, success, token counts and feature, never the prompt or the answer.

## Maintenance mode

**Read-only** blocks every non-GET API call; **Full** answers 503 for everything. Sign-in, `/health`,
`/api/config`, `/api/telemetry` and the console keep working in both modes, so you can always switch it off.
Apps show the message from `/api/config` within about a minute.

## Exports

CSV, JSON or PDF, up to 10,000 rows per export. CSV cells that start with `=`, `+`, `-` or `@` are prefixed
so spreadsheets don't run them as formulas. Every export is written to the audit log.

## Local check

`server/src/console/__tests__/console.integration.test.ts` runs against a real Postgres and Redis
(`CONSOLE_TEST_DATABASE_URL`, default `postgresql://postgres@localhost:5433/overlay`, and
`CONSOLE_TEST_REDIS_URL`, default `redis://localhost:6380`). It skips itself when they aren't reachable.
