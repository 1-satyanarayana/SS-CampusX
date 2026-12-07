import { Redis } from 'ioredis';
import { env } from './env.js';

let redisClient: Redis | null = null;
let redisAvailable = false;

export function getRedis(): Redis | null {
  if (env.NODE_ENV === 'test') return null;
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy(times: number) {
        if (times > 3) return null;
        return Math.min(times * 200, 2000);
      },
    });
    redisClient.on('ready', () => {
      redisAvailable = true;
    });
    redisClient.on('error', () => {
      redisAvailable = false;
    });
    redisClient.connect().catch(() => {
      redisAvailable = false;
    });
  }
  return redisClient;
}

export function isRedisAvailable(): boolean {
  return redisAvailable;
}

export async function getCachedJson<T>(key: string): Promise<T | null> {
  const client = getRedis();
  if (!client || !redisAvailable) return null;
  try {
    const raw = await client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setCachedJson(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
  const client = getRedis();
  if (!client || !redisAvailable) return;
  try {
    await client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch {
    // Non-fatal cache write failure
  }
}

export async function deleteCachePattern(pattern: string): Promise<void> {
  const client = getRedis();
  if (!client || !redisAvailable) return;
  try {
    const keys = await client.keys(pattern);
    if (keys.length > 0) {
      await client.del(...keys);
    }
  } catch {
    // Non-fatal cache invalidation failure
  }
}

export async function flushRedisKeys(
  scope: 'all' | 'identity' | 'ratelimit' = 'all'
): Promise<{ clearedKeys: number; redisAvailable: boolean }> {
  const client = getRedis();
  if (!client || !redisAvailable) {
    return { clearedKeys: 0, redisAvailable: false };
  }

  const pattern =
    scope === 'identity'
      ? 'auth:identity:*'
      : scope === 'ratelimit'
        ? 'rl:*'
        : '*';

  let cursor = '0';
  let clearedKeys = 0;

  try {
    do {
      const [nextCursor, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
      cursor = nextCursor;
      if (keys.length > 0) {
        clearedKeys += await client.del(...keys);
      }
    } while (cursor !== '0');
  } catch {
    // Non-fatal scan/delete error
  }

  return { clearedKeys, redisAvailable: true };
}
