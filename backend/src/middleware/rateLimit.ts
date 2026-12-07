import rateLimit from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { getRedis, isRedisAvailable } from '../config/redis.js';
import { getServerLbConfig } from '../infrastructure/serverControl.service.js';

export function createRateLimiter(options: {
  windowMs: number;
  max: number | (() => Promise<number>);
  prefix: string;
}) {
  const redis = getRedis();
  const useRedis = Boolean(redis && isRedisAvailable());

  return rateLimit({
    windowMs: options.windowMs,
    limit: typeof options.max === 'function' ? () => (options.max as () => Promise<number>)() : options.max,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { ip: false },
    keyGenerator: (req) => {
      const forwarded = req.headers['x-forwarded-for'];
      const forwardedIp = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim();
      return (
        req.ip ||
        (req.headers['x-nf-client-connection-ip'] as string | undefined) ||
        forwardedIp ||
        'unknown'
      );
    },
    ...(useRedis && redis
      ? {
          store: new RedisStore({
            prefix: `rl:${options.prefix}:`,
            sendCommand: (...args: string[]) => redis.call(args[0], ...args.slice(1)) as Promise<number>,
          }),
        }
      : {}),
    message: {
      error: 'Too many requests. Please slow down and retry shortly.',
    },
  });
}

// High-throughput limiter suitable for 10,000 concurrent students behind load balancer
export const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: async () => (await getServerLbConfig()).trafficControl.apiRateLimitPerMin,
  prefix: 'api',
});

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: async () => (await getServerLbConfig()).trafficControl.authRateLimitPer15Min,
  prefix: 'auth',
});

export const examAutosaveRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: async () => (await getServerLbConfig()).trafficControl.autosaveRateLimitPerMin,
  prefix: 'autosave',
});
