import { Application } from 'express';
import cron from 'node-cron';
import { env } from './config/env';
import logger from './lib/logger';
import prisma from './lib/prisma';
import { redis } from './lib/redis';
import { runRetentionJob } from './jobs/retention.job';
import { sendReviewRequests, sendReleaseMails, sendWeeklySummaries } from './services/lifecycleMail.service';
import { runStatsRefreshJob } from './jobs/stats-refresh.job';
import { expireDueGifts } from './services/plan.service';
import { trackJob, runHealthChecks, pruneMonitoring } from './console/monitor';
import { deliverDueAnnouncements } from './console/announce';
import { recordAiUsage } from './console/aiUsage';
import { setAiObserver } from './lib/aiChain';
import { initRealtime } from './realtime/io';
import { startContestWorkers, stopContestWorkers } from './jobs/contest.worker';
import { ContestOpsService } from './services/contest/contest-ops.service';
import { MatchmakingService } from './services/arena/matchmaking.service';
import { startSyncWorker } from './gitservice/jobs/sync.job';
import { startScheduler } from './gitservice/jobs/scheduler';

export const startServer = async (app: Application) => {
  const port = parseInt(env.PORT, 10) || 4000;
  let matchmakingTimer: NodeJS.Timeout | undefined;

  const server = app.listen(port, () => {
    logger.info(`🚀 Server running on port ${port} in ${env.NODE_ENV} mode`);
  });

  // Attach Socket.IO (live CodeContest rooms: presence, chat, leaderboard).
  initRealtime(server);

  // ── Admin control centre ──────────────────────────────────────────────────
  // Every free-chain AI request → AI analytics (provider, model, timing, tokens; never the text).
  setAiObserver((a) => recordAiUsage({ ...a, source: 'server' }));
  // Scheduled announcements, every minute.
  cron.schedule('* * * * *', () => {
    trackJob('announcements', deliverDueAnnouncements).catch((err) => logger.error({ err }, '[Announcements] failed'));
  }, { timezone: 'UTC' });
  // Health monitor (database, Redis, API, coding platforms) + automatic incidents, every 5 minutes.
  cron.schedule('*/5 * * * *', () => {
    trackJob('health_checks', async () => { const r = await runHealthChecks(); return { checked: r.length, down: r.filter((x) => !x.ok).length }; })
      .catch((err) => logger.error({ err }, '[HealthChecks] failed'));
  }, { timezone: 'UTC' });
  setTimeout(() => { runHealthChecks().catch(() => {}); }, 30_000).unref();
  // Keep monitoring tables small, daily at 02:30 UTC.
  cron.schedule('30 2 * * *', () => {
    trackJob('prune_monitoring', pruneMonitoring).catch((err) => logger.error({ err }, '[PruneMonitoring] failed'));
  }, { timezone: 'UTC' });

  // ── Gifted plans: hourly, move anyone whose gift ran out back to Free ──
  cron.schedule('7 * * * *', () => {
    trackJob('gift_expiry', expireDueGifts)
      .then((n) => n && logger.info(`[GiftExpiry] ${n} gifted plan(s) ended`))
      .catch((err) => logger.error({ err }, '[GiftExpiry] failed'));
  }, { timezone: 'UTC' });

  // ── Data-retention cron: daily at 02:00 UTC ──────────────────────────────
  // Purges notifications >90d, stale sessions, audit logs >180d,
  // inactive-user stats snapshots, and GDPR hard-deletes (see jobs/retention.job.ts).
  cron.schedule('0 2 * * *', () => {
    trackJob('retention', runRetentionJob).catch((err) =>
      logger.error({ err }, '[RetentionJob] Unhandled error in retention job'),
    );
  }, { timezone: 'UTC' });
  logger.info('[RetentionJob] Scheduled daily at 02:00 UTC');

  // Review-request mails to people who signed up 3–4 days ago (once each), daily at 15:00 UTC.
  // Also the "new in Overlay" mail for the current RELEASE, to whoever hasn't had it yet.
  const releaseMails = () => sendReleaseMails().then((n) => n && logger.info({ n }, '[ReleaseMail] sent'));
  cron.schedule('0 15 * * *', () => {
    trackJob('review_mails', sendReviewRequests).then((n) => n && logger.info({ n }, '[ReviewMail] sent'))
      .catch((err) => logger.error({ err }, '[ReviewMail] failed'));
    // Then, on Sundays, "Your week in Overlay" to people who practised this week. One after the other, as both
    // count against the same daily mail budget.
    releaseMails().then(() => (new Date().getUTCDay() === 0 ? sendWeeklySummaries() : 0))
      .then((n) => n && logger.info({ n }, '[WeeklyMail] sent'));
  }, { timezone: 'UTC' });
  // A deploy restarts the server: send the new release's mail a few minutes later (once per person per release).
  setTimeout(releaseMails, 5 * 60_000).unref();

  // Keep-awake: Render's free plan sleeps after 15 idle minutes. A visit to our own public URL every
  // 10 minutes counts as traffic, so the site stays instant without depending on anything outside.
  if (env.KEEP_AWAKE_URL) {
    setInterval(() => {
      fetch(env.KEEP_AWAKE_URL!, { signal: AbortSignal.timeout(30000) }).catch(() => {});
    }, 10 * 60 * 1000).unref();
    logger.info('[KeepAwake] pinging every 10 min');
  }

  // ── Stats-refresh cron: proactively warm active users' aggregated stats ──
  // Off by default. Enable with STATS_REFRESH_ENABLED=true; tune via
  // STATS_REFRESH_CRON / _ACTIVE_DAYS / _BATCH / _STAGGER_MS (see jobs/stats-refresh.job.ts).
  if (env.STATS_REFRESH_ENABLED === 'true') {
    if (cron.validate(env.STATS_REFRESH_CRON)) {
      cron.schedule(env.STATS_REFRESH_CRON, () => {
        trackJob('stats_refresh', runStatsRefreshJob).catch((err) =>
          logger.error({ err }, '[StatsRefreshJob] Unhandled error in stats-refresh job'),
        );
      }, { timezone: 'UTC' });
      logger.info(`[StatsRefreshJob] Scheduled with cron "${env.STATS_REFRESH_CRON}" (UTC)`);
    } else {
      logger.error(`[StatsRefreshJob] Invalid STATS_REFRESH_CRON "${env.STATS_REFRESH_CRON}" — not scheduled`);
    }
  } else {
    logger.info('[StatsRefreshJob] Disabled (set STATS_REFRESH_ENABLED=true to enable)');
  }

  // ── Contest workers + lifecycle scanner (Phase 4) ────────────────────────
  // In-process BullMQ workers (async judging + finalization) and a per-minute
  // scan that auto-starts/ends official contests. Disable with
  // CONTEST_WORKER_ENABLED=false to run a dedicated worker process instead.
  if (env.CONTEST_WORKER_ENABLED === 'true') {
    startContestWorkers();
    if (cron.validate(env.CONTEST_LIFECYCLE_CRON)) {
      cron.schedule(env.CONTEST_LIFECYCLE_CRON, () => {
        ContestOpsService.tick().catch((err) => logger.error({ err }, '[ContestOps] lifecycle tick failed'));
      }, { timezone: 'UTC' });
      logger.info(`[ContestOps] Lifecycle scanner scheduled ("${env.CONTEST_LIFECYCLE_CRON}" UTC)`);
    } else {
      logger.error(`[ContestOps] Invalid CONTEST_LIFECYCLE_CRON "${env.CONTEST_LIFECYCLE_CRON}" — scanner not scheduled`);
    }

    // ── Arena matchmaking (Phase 6): pair queued players + finish expired 1v1s ──
    matchmakingTimer = setInterval(() => {
      MatchmakingService.tick().catch((err) => logger.error({ err }, '[Matchmaking] tick failed'));
      MatchmakingService.finalizeExpired().catch((err) => logger.error({ err }, '[Matchmaking] expiry sweep failed'));
    }, 3000);
    logger.info('[Matchmaking] Pairing loop started (3s)');
  } else {
    logger.info('[ContestWorkers] Disabled (set CONTEST_WORKER_ENABLED=true to enable)');
  }

  // ── Folded-in git-service: GitHub-sync worker + scheduler ────────────────
  // Off by default (needs Redis/BullMQ). Enable with GIT_WORKER_ENABLED=true once
  // a Redis instance is wired; sync requests still enqueue regardless.
  if (env.GIT_WORKER_ENABLED === 'true') {
    startSyncWorker();
    startScheduler();
    logger.info('[GitSync] sync worker + scheduler started');
  } else {
    logger.info('[GitSync] worker disabled (set GIT_WORKER_ENABLED=true to enable)');
  }

  // Graceful shutdown
  const shutdown = async () => {
    logger.info('Shutting down server gracefully...');
    server.close(async () => {
      logger.info('HTTP server closed.');
      if (matchmakingTimer) clearInterval(matchmakingTimer);
      await stopContestWorkers().catch(() => {});
      await prisma.$disconnect();
      redis.disconnect();
      process.exit(0);
    });

    setTimeout(() => {
      logger.error('Could not close connections in time, forcefully shutting down');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  return server;
};
