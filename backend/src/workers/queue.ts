import { Queue } from 'bullmq';
import { getRedis, isRedisAvailable } from '../config/redis.js';

export const QUEUE_NAMES = {
  STUDENT_IMPORT: 'student-import',
  EXCEL_EXPORT: 'excel-export',
  EXAM_AUTO_SUBMIT: 'exam-auto-submit',
  NOTIFICATIONS: 'notifications',
} as const;

const queues = new Map<string, Queue>();

export function getQueue(name: string): Queue | null {
  const redis = getRedis();
  if (!redis || !isRedisAvailable()) return null;

  if (!queues.has(name)) {
    queues.set(
      name,
      new Queue(name, {
        connection: redis.options,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 500,
          removeOnFail: 500,
        },
      })
    );
  }
  return queues.get(name)!;
}

export async function enqueueJob(
  queueName: string,
  jobName: string,
  data: Record<string, unknown>,
  delayMs?: number
): Promise<boolean> {
  const queue = getQueue(queueName);
  if (!queue) return false;
  await queue.add(jobName, data, delayMs ? { delay: delayMs } : undefined);
  return true;
}
