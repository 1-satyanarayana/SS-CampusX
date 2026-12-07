import { Worker } from 'bullmq';
import { getRedis } from '../config/redis.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { isSupabaseConfigured } from '../config/env.js';
import { QUEUE_NAMES } from './queue.js';
import { finalizeExamAttempt } from '../exam-engine/examEngine.service.js';

export async function sweepExpiredAttempts(): Promise<{ checked: number; finalized: number }> {
  if (!isSupabaseConfigured()) return { checked: 0, finalized: 0 };
  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  const { data: expiredAttempts } = await supabase
    .from('exam_attempts')
    .select('id')
    .eq('status', 'in_progress')
    .lt('server_deadline_at', nowIso)
    .limit(100);

  let finalized = 0;
  for (const att of expiredAttempts ?? []) {
    try {
      await finalizeExamAttempt(att.id, 'auto_timer');
      finalized += 1;
    } catch (err) {
      console.error(`[Worker] Failed auto-submitting attempt ${att.id}:`, (err as Error).message);
    }
  }

  return { checked: (expiredAttempts ?? []).length, finalized };
}

export async function startWorkers(): Promise<void> {
  const redis = getRedis();
  let redisUp = false;
  if (redis) {
    try {
      await redis.ping();
      redisUp = true;
    } catch {
      redisUp = false;
    }
  }

  if (redis && redisUp) {
    new Worker(
      QUEUE_NAMES.EXAM_AUTO_SUBMIT,
      async (job) => {
        const { attemptId } = job.data as { attemptId: string };
        await finalizeExamAttempt(attemptId, 'auto_timer');
      },
      { connection: redis.options, concurrency: 20 }
    );

    new Worker(
      QUEUE_NAMES.NOTIFICATIONS,
      async (job) => {
        const supabase = getSupabaseAdmin();
        const { organizationId, userIds, title, body, linkRoute } = job.data as {
          organizationId: string;
          userIds: string[];
          title: string;
          body: string;
          linkRoute?: string;
        };
        if (userIds?.length) {
          await supabase.from('notifications').insert(
            userIds.map((userId) => ({
              organization_id: organizationId,
              user_id: userId,
              title,
              body,
              link_route: linkRoute ?? null,
            }))
          );
        }
      },
      { connection: redis.options, concurrency: 10 }
    );

    console.log('[Worker] BullMQ workers listening on Redis queues.');
  } else {
    console.warn('[Worker] Redis unavailable locally; running in-process 30s deadline sweep.');
  }

  // Sweep expired exam attempts every 30 seconds for guaranteed deadline auto-submission
  setInterval(() => {
    void sweepExpiredAttempts();
  }, 30_000);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('worker.ts')) {
  void startWorkers();
}
