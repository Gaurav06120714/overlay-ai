/*
 * Contest BullMQ queues (Phase 4).
 *
 *   contest-judge — one job per submission; the worker judges it off the request
 *                   path (spec #39) and updates standings.
 *   contest-ops   — finalization jobs (final standings pass → status finalized;
 *                   Phase 5 extends this with rating + rewards).
 *
 * Enqueue helpers are no-ops-safe: if Redis is unavailable the caller catches the
 * error and (for judging) can fall back to inline processing.
 */
import { Queue } from 'bullmq';
import { bullConnection } from '../lib/redis';

export interface JudgeJobData {
  submissionId: string;
  requestId?: string;
}
export interface FinalizeJobData {
  contestId: string;
}

export const JUDGE_QUEUE = 'contest-judge';
export const OPS_QUEUE = 'contest-ops';
export const FINALIZE_JOB = 'finalize';

export const judgeQueue = new Queue<JudgeJobData>(JUDGE_QUEUE, {
  connection: bullConnection,
  defaultJobOptions: {
    attempts: 2, // one retry; a submission judged twice is idempotent (processor guards)
    backoff: { type: 'exponential', delay: 3000 },
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 2000, age: 7 * 24 * 3600 },
  },
});

export const opsQueue = new Queue<FinalizeJobData>(OPS_QUEUE, {
  connection: bullConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 500 },
    removeOnFail: { count: 1000, age: 7 * 24 * 3600 },
  },
});

/** Enqueue a submission for judging. Returns the job id (undefined if Redis is down). */
export async function enqueueJudge(data: JudgeJobData): Promise<string | undefined> {
  const job = await judgeQueue.add('judge', data);
  return job.id;
}

/**
 * Enqueue finalization. A deterministic jobId de-duplicates: a contest that ends
 * while a finalize job is already queued won't stack a second one.
 */
export async function enqueueFinalize(contestId: string): Promise<string | undefined> {
  const job = await opsQueue.add(FINALIZE_JOB, { contestId }, { jobId: `finalize:${contestId}` });
  return job.id;
}
