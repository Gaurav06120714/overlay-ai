import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  PORT: z.string().default('4000'),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  // Required: encrypts platform/GitHub OAuth tokens + chat messages at rest.
  // Must be 64 hex chars (32 bytes) and IDENTICAL to git-service's key, or
  // git-service can't decrypt what we encrypt. Enforced here (not silently
  // defaulted) so a missing key fails at boot instead of degrading to an
  // ephemeral per-process key that loses data on every restart.
  ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be 64 hex characters (32 bytes)'),
  // ── SMTP delivery (magic links) ──
  // When SMTP_HOST is unset the mailer falls back to printing the login link to
  // the console (dev). SMTP_SECURE forces TLS-on-connect; otherwise it is
  // inferred from the port (465 → implicit TLS, else STARTTLS).
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  SMTP_SECURE: z.enum(['true', 'false']).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(), // legacy alias — prefer MAIL_FROM
  MAIL_FROM: z.string().optional(),
  MAIL_REPLY_TO: z.string().optional(), // where replies to lifecycle mails go (default hello@overlayai.dev)
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  // Allowed browser origin(s) for CORS, comma-separated (deployed frontend/admin URLs).
  CORS_ORIGIN: z.string().optional(),
  // When true, session cookies use SameSite=None (needed when frontend + backend are on
  // different sites, e.g. app.fly.dev vs api.fly.dev). Requires HTTPS (Secure).
  CROSS_SITE_COOKIES: z.enum(['true', 'false']).optional(),
  // Shares the sign-in cookie with subdomains (".overlayai.dev" → admin.overlayai.dev). Unset = host-only.
  COOKIE_DOMAIN: z.string().optional(),
  // One-service deploy: the Next.js website's internal address; every non-API request is proxied there.
  WEB_INTERNAL_URL: z.string().optional(),
  KEEP_AWAKE_URL: z.string().url().optional(),
  EMAIL_LOGIN_ENABLED: z.string().optional(), // "true" turns on email sign-in links (off in production)
  // Optional error-reporting DSN. When unset, Sentry stays a no-op.
  SENTRY_DSN: z.string().optional(),

  // ── AI assistant (CodeContest hints / analysis / chat integrity) ──
  // Powered by our OWN self-hosted LLM — no third-party API keys.
  // 'ollama' (dev) / 'vllm' (prod) hit an OpenAI-compatible endpoint;
  // 'mock' = no model yet (heuristic stub, used in CI and before the server is up).
  // 'free': hosted free APIs tried in turn (lib/aiChain.ts; keys GROQ_API_KEY, GEMINI_API_KEY, …).
  AI_PROVIDER: z.enum(['ollama', 'vllm', 'openrouter', 'mock', 'free']).default('mock'),
  // The served model name (self-hosted) or OpenRouter model slug (e.g. 'openai/gpt-4o-mini').
  AI_MODEL: z.string().default('qwen2.5-coder'),
  // Base URL of the OpenAI-compatible API. Self-hosted default shown;
  // for OpenRouter set https://openrouter.ai/api/v1.
  AI_BASE_URL: z.string().default('http://localhost:11434/v1'),
  // Bearer key for a hosted OpenAI-compatible provider (OpenRouter). Unset for self-hosted.
  AI_API_KEY: z.string().optional(),

  // ── AI RAG (docs/OWN_LLM_PLAN.md Phase 4) ──
  // Embedding backend: 'mock' = deterministic hashed bag-of-words (keyless, CI-safe);
  // 'ollama' = POST {AI_BASE_URL}/api/embeddings on our own model server.
  EMBEDDING_PROVIDER: z.enum(['mock', 'ollama']).default('mock'),
  // Served embedding model — nomic-embed-text outputs 768 dims (matches vector(768)).
  EMBEDDING_MODEL: z.string().default('nomic-embed-text'),
  // Chunks fetched per retrieve() call.
  AI_RAG_TOP_K: z.coerce.number().int().positive().default(5),
  // Retrieval eval gate: fraction of golden queries whose expected chunk lands in top-k.
  EVAL_MIN_HIT_RATE: z.coerce.number().min(0).max(1).default(0.8),

  // ── Anti-cheat (code similarity) ──
  // Normalized-token Jaccard similarity at or above which a solve is treated as
  // copied from an earlier solution of the same arena problem.
  ANTICHEAT_SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.9),

  // ── Server judge (Judge0) for compiled languages (C++/Java/…) ──
  // Point at a self-hosted Judge0 (e.g. http://localhost:2358) or a hosted one.
  // When unset, the /api/judge endpoint reports "not configured" (Python/JS still run in-browser).
  // Code-execution judge for compiled languages (C++/Java/…). Wandbox is the
  // default — free public API, no key, no whitelist. (Piston's public API went
  // whitelist-only in 2026, so self-host it if you prefer Piston.)
  JUDGE_PROVIDER: z.enum(['wandbox', 'piston', 'judge0']).default('wandbox'),
  WANDBOX_URL: z.string().default('https://wandbox.org/api'),
  PISTON_URL: z.string().default('https://emkc.org/api/v2/piston'),
  JUDGE0_URL: z.string().optional(),
  JUDGE0_KEY: z.string().optional(), // e.g. RapidAPI key, if using a hosted Judge0

  // ── Voice rooms (LiveKit Cloud) — optional ──
  LIVEKIT_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),

  // ── Stats-refresh cron (jobs/stats-refresh.job.ts) ──
  // Proactively warms each active user's aggregated stats so login is instant and
  // DB snapshots stay fresh. Off by default; set STATS_REFRESH_ENABLED=true to run.
  STATS_REFRESH_ENABLED: z.enum(['true', 'false']).default('false'),
  STATS_REFRESH_CRON: z.string().default('*/10 * * * *'), // every 10 min: connected platforms' data is never more than 10 min old
  STATS_REFRESH_ACTIVE_DAYS: z.coerce.number().int().positive().default(7), // only users seen in last N days
  STATS_REFRESH_BATCH: z.coerce.number().int().positive().default(25),       // max users per run (bound upstream load)
  STATS_REFRESH_STAGGER_MS: z.coerce.number().int().nonnegative().default(1500), // delay between users (avoid IP bans)

  // ── Contest workers (Phase 4) ──
  // In-process BullMQ workers for async judging + contest finalization, plus the
  // periodic lifecycle scanner (auto start/end). Disable to run a dedicated
  // worker process instead, or in environments without Redis.
  CONTEST_WORKER_ENABLED: z.enum(['true', 'false']).default('true'),
  // Folded-in git-service sync worker + scheduler (BullMQ, needs Redis). Off by
  // default so the lean/Redis-free deploy boots cleanly; set true when Redis is wired.
  GIT_WORKER_ENABLED: z.enum(['true', 'false']).default('false'),
  CONTEST_JUDGE_CONCURRENCY: z.coerce.number().int().positive().default(5),
  CONTEST_LIFECYCLE_CRON: z.string().default('* * * * *'), // every minute
});

const _env = envSchema.safeParse(process.env);

if (!_env.success) {
  console.error('❌ Invalid environment variables:\n', _env.error.format());
  process.exit(1);
}

export const env = _env.data;
export const isProd = env.NODE_ENV === 'production';
export const isDev = env.NODE_ENV === 'development';
