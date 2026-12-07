import { createApp } from './app.js';
import { env } from './config/env.js';
import { getRedis } from './config/redis.js';
import {
  closeAllLocalReplicaServers,
  getServerLbConfig,
  registerReplicaRequestHandler,
} from './infrastructure/serverControl.service.js';

const app = createApp();
getRedis();
registerReplicaRequestHandler(app);

const server = app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`[LMS API:${env.INSTANCE_ID}] Listening on port ${env.PORT} (${env.NODE_ENV})`);
  void getServerLbConfig(true);
});

// Graceful shutdown for load-balanced container rolling updates
function gracefulShutdown(signal: string) {
  console.log(`[LMS API:${env.INSTANCE_ID}] Received ${signal}, draining connections...`);
  void closeAllLocalReplicaServers().finally(() => {
    server.close(() => {
      console.log(`[LMS API:${env.INSTANCE_ID}] HTTP server closed cleanly.`);
      process.exit(0);
    });
  });
  setTimeout(() => {
    console.error(`[LMS API:${env.INSTANCE_ID}] Forced shutdown after timeout.`);
    process.exit(1);
  }, 15_000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
