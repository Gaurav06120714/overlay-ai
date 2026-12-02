import { Queue } from 'bullmq';
import { bullConnection } from '../lib/redis';

export interface SyncJobData {
  userId: string;
  connectionId: string;
  trigger: 'schedule' | 'manual';
  // Correlation id of the HTTP request that enqueued this job (manual triggers),
  // so worker logs tie back to the originating request (requestId ↔ jobId).
  requestId?: string;
}

export const SYNC_QUEUE = 'sync';
export const SYNC_JOB = 'sync';

export const syncQueue = new Queue<SyncJobData>(SYNC_QUEUE, {
  connection: bullConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    // Keep a bounded window of terminal jobs instead of deleting instantly:
    // completed jobs are pure history (bounded count keeps Redis small), but
    // FAILED jobs are the only forensic record + replay source when syncs break
    // (previously removeOnFail:true destroyed them, making outages undebuggable).
    removeOnComplete: { count: 500 },
    removeOnFail: { count: 2000, age: 7 * 24 * 3600 },
  },
});

// Enqueue a sync. Concurrent duplicate syncs for one connection are prevented by
// the worker's Redis lock (`lock:sync:<connectionId>`), NOT by a custom jobId — a
// deterministic jobId + retained terminal jobs would make BullMQ return the stale
// completed job instead of enqueueing a fresh one.
export async function enqueueSync(data: SyncJobData): Promise<string | undefined> {
  const job = await syncQueue.add(SYNC_JOB, data);
  return job.id;
}
