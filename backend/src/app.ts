import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import { env, isRazorpayConfigured, isSupabaseConfigured } from './config/env.js';
import { initSentry } from './config/sentry.js';
import { isRedisAvailable } from './config/redis.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { errorHandler } from './middleware/errorHandler.js';
import {
  getRuntimeTelemetry,
  getServerLbConfig,
  isCurrentInstanceDraining,
  recordRequestEnd,
  recordRequestStart,
} from './infrastructure/serverControl.service.js';
import type { AuthenticatedRequest } from './types/index.js';

import { authRouter } from './auth/auth.routes.js';
import { organizationsRouter } from './organizations/organizations.routes.js';
import { collegesRouter } from './colleges/colleges.routes.js';
import { studentsRouter } from './students/students.routes.js';
import { staffRouter } from './staff/staff.routes.js';
import { materialsRouter } from './materials/materials.routes.js';
import { assessmentsRouter } from './assessments/assessments.routes.js';
import { examEngineRouter } from './exam-engine/examEngine.routes.js';
import { resultsRouter } from './results/results.routes.js';
import { paymentsRouter } from './payments/payments.routes.js';
import { reportsRouter } from './reports/reports.routes.js';
import { settingsRouter } from './settings/settings.routes.js';
import { serverControlRouter } from './infrastructure/serverControl.routes.js';

initSentry();

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    })
  );
  app.use(compression());
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));

  // In-process runtime HTTP telemetry for Super Host Server & Load Balancer Control
  app.use((_req, res, next) => {
    const started = performance.now();
    recordRequestStart();
    let finalized = false;
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      recordRequestEnd(res.statusCode, performance.now() - started);
    };
    res.on('finish', finalize);
    res.on('close', finalize);
    next();
  });

  // Preserve raw body for Razorpay HMAC webhook signature verification
  app.use(
    express.json({
      limit: '10mb',
      verify: (req, _res, buf) => {
        (req as AuthenticatedRequest).rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Load Balancer Health & Readiness Probes
  app.get('/health', async (_req, res) => {
    const [draining, runtime] = await Promise.all([
      isCurrentInstanceDraining(),
      Promise.resolve(getRuntimeTelemetry()),
    ]);
    res.json({
      status: 'ok',
      instanceId: env.INSTANCE_ID,
      uptimeSeconds: runtime.uptimeSeconds,
      inflightRequests: runtime.requests.inflight,
      draining,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/ready', async (_req, res) => {
    const [config, draining] = await Promise.all([
      getServerLbConfig(),
      isCurrentInstanceDraining(),
    ]);
    const ready =
      (env.NODE_ENV === 'test' || isSupabaseConfigured()) &&
      !draining &&
      !config.trafficControl.maintenanceMode;

    res.status(draining ? 503 : 200).json({
      ready,
      draining,
      maintenanceMode: config.trafficControl.maintenanceMode,
      supabaseConfigured: isSupabaseConfigured(),
      razorpayConfigured: isRazorpayConfigured(),
      redisConnected: isRedisAvailable(),
      instanceId: env.INSTANCE_ID,
    });
  });

  app.use('/api', apiRateLimiter);
  app.use('/api/auth', authRouter);
  app.use('/api/organizations', organizationsRouter);
  app.use('/api/colleges', collegesRouter);
  app.use('/api/students', studentsRouter);
  app.use('/api/staff', staffRouter);
  app.use('/api/materials', materialsRouter);
  app.use('/api/assessments', assessmentsRouter);
  app.use('/api/exam-engine', examEngineRouter);
  app.use('/api/results', resultsRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/infrastructure', serverControlRouter);

  app.use(errorHandler);
  return app;
}
