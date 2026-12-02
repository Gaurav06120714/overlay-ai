/*
 * In-process BullMQ workers for contest judging + finalization (Phase 4).
 *
 * Enabled by CONTEST_WORKER_ENABLED (default true) and started from server.ts.
 * The judge worker only orchestrates — actual code execution happens in the
 * external JudgeService, so no user code runs in this process (spec #42).
 *
 * Both processors are idempotent, so BullMQ retries are safe.
 */
import { Worker } from 'bullmq';
import { bullConnection } from '../lib/redis';
import { env } from '../config/env';
import logger from '../lib/logger';
import { JUDGE_QUEUE, OPS_QUEUE, type JudgeJobData, type FinalizeJobData } from './contest-queue';
import { SubmissionProcessor } from '../services/contest/submission-processor';
import { ContestOpsService } from '../services/contest/contest-ops.service';

let judgeWorker: Worker<JudgeJobData> | null = null;
let opsWorker: Worker<FinalizeJobData> | null = null;

export function startContestWorkers(): void {
  if (judgeWorker || opsWorker) return; // already started

  judgeWorker = new Worker<JudgeJobData>(
    JUDGE_QUEUE,
    async (job) => SubmissionProcessor.process(job.data.submissionId),
    { connection: bullConnection, concurrency: env.CONTEST_JUDGE_CONCURRENCY },
  );
  judgeWorker.on('failed', (job, err) => logger.error({ err, jobId: job?.id, submissionId: job?.data.submissionId }, '[ContestJudge] job failed'));

  opsWorker = new Worker<FinalizeJobData>(
    OPS_QUEUE,
    async (job) => ContestOpsService.finalize(job.data.contestId),
    { connection: bullConnection, concurrency: 2 },
  );
  opsWorker.on('failed', (job, err) => logger.error({ err, jobId: job?.id, contestId: job?.data.contestId }, '[ContestOps] job failed'));

  logger.info({ concurrency: env.CONTEST_JUDGE_CONCURRENCY }, '[ContestWorkers] judge + ops workers started');
}

export async function stopContestWorkers(): Promise<void> {
  await Promise.all([judgeWorker?.close(), opsWorker?.close()]);
  judgeWorker = null;
  opsWorker = null;
}
