import * as Sentry from '@sentry/node';
import { env } from './env.js';

let sentryInitialized = false;

export function initSentry(): void {
  if (!env.SENTRY_DSN || sentryInitialized) return;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    tracesSampleRate: env.NODE_ENV === 'production' ? 0.2 : 1.0,
  });
  sentryInitialized = true;
}

export { Sentry };
