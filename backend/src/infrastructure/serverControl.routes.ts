import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import { env, isSupabaseConfigured } from '../config/env.js';
import { flushRedisKeys } from '../config/redis.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { recordAuditLog } from '../utils/audit.js';
import { sweepExpiredAttempts } from '../workers/worker.js';
import type { AuthenticatedRequest } from '../types/index.js';
import {
  adjustUpstreamNodeWeight,
  clearServerLbConfigCache,
  closeAllLocalReplicaServers,
  generateNginxConfig,
  getInfrastructureOverview,
  getServerLbConfig,
  probeUpstreamNode,
  resetRuntimeTelemetry,
  scaleUpstreamNodes,
  serverLbConfigPatchSchema,
  setTargetActiveUpstreamNodes,
  updateServerLbConfig,
  upstreamNodeSchema,
} from './serverControl.service.js';

export const serverControlRouter = Router();
serverControlRouter.use(authenticateJWT);
serverControlRouter.use(requireRole('super_host'));

// Full infrastructure, runtime, node pool & load balancer overview
serverControlRouter.get('/overview', async (_req, res, next) => {
  try {
    const overview = await getInfrastructureOverview();
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

// Update load balancer, traffic control, or upstream nodes config
serverControlRouter.patch(
  '/config',
  validateBody(serverLbConfigPatchSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await updateServerLbConfig(req.body, req.user!.id);
      await recordAuditLog({
        req,
        organizationId: null,
        actorId: req.user!.id,
        action: 'update_server_lb_config',
        resourceType: 'infrastructure',
        resourceId: env.INSTANCE_ID,
        details: req.body as Record<string, unknown>,
      });
      res.json({
        config: updated,
        generatedNginxConfig: generateNginxConfig(updated),
      });
    } catch (err) {
      next(err);
    }
  }
);

// Scale active upstream pool up (+1), down (-1), or to targetCount
serverControlRouter.post(
  '/nodes/scale',
  validateBody(
    z
      .object({
        direction: z.enum(['increase', 'decrease']).optional(),
        targetCount: z.coerce.number().int().min(1).max(20).optional(),
      })
      .refine((v) => v.direction !== undefined || v.targetCount !== undefined, {
        message: 'Provide direction or targetCount',
      })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { direction, targetCount } = req.body as {
        direction?: 'increase' | 'decrease';
        targetCount?: number;
      };

      if (typeof targetCount === 'number') {
        let scaled;
        try {
          scaled = await setTargetActiveUpstreamNodes(targetCount, req.user!.id);
        } catch (err) {
          throw new AppError((err as Error).message, 400);
        }
        await recordAuditLog({
          req,
          organizationId: null,
          actorId: req.user!.id,
          action:
            scaled.activeCount >= scaled.previousActive ? 'scale_up_node' : 'scale_down_node',
          resourceType: 'infrastructure',
          resourceId: scaled.affectedNodeIds.join(',') || env.INSTANCE_ID,
          details: {
            previousActive: scaled.previousActive,
            activeNodes: scaled.activeCount,
            affectedNodeIds: scaled.affectedNodeIds,
          },
        });
        res.json({
          affectedNodeId: scaled.affectedNodeIds[0] ?? '',
          affectedNodeIds: scaled.affectedNodeIds,
          activeCount: scaled.activeCount,
          config: scaled.config,
          generatedNginxConfig: generateNginxConfig(scaled.config),
        });
        return;
      }

      let result;
      try {
        result = await scaleUpstreamNodes(direction!, req.user!.id);
      } catch (err) {
        throw new AppError((err as Error).message, 400);
      }
      await recordAuditLog({
        req,
        organizationId: null,
        actorId: req.user!.id,
        action: direction === 'increase' ? 'scale_up_node' : 'scale_down_node',
        resourceType: 'infrastructure',
        resourceId: result.affectedNodeId,
        details: { direction, activeNodes: result.config.nodes.filter((n) => n.enabled).length },
      });

      res.json({
        direction: result.direction,
        affectedNodeId: result.affectedNodeId,
        config: result.config,
        generatedNginxConfig: generateNginxConfig(result.config),
      });
    } catch (err) {
      next(err);
    }
  }
);

// Adjust upstream node load-balancing weight
serverControlRouter.post(
  '/nodes/:nodeId/weight',
  validateBody(
    z.object({
      delta: z.coerce.number().int().min(-50).max(50).optional(),
      weight: z.coerce.number().int().min(1).max(100).optional(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const nodeId = String(req.params.nodeId);
      const { delta, weight } = req.body as { delta?: number; weight?: number };
      let result;
      try {
        result = await adjustUpstreamNodeWeight(nodeId, { delta, weight }, req.user!.id);
      } catch (err) {
        const msg = (err as Error).message;
        throw new AppError(msg, msg.includes('not found') ? 404 : 400);
      }

      await recordAuditLog({
        req,
        organizationId: null,
        actorId: req.user!.id,
        action: 'update_node_weight',
        resourceType: 'infrastructure',
        resourceId: nodeId,
        details: { previousWeight: result.previousWeight, weight: result.weight },
      });

      res.json({
        config: result.config,
        generatedNginxConfig: generateNginxConfig(result.config),
      });
    } catch (err) {
      next(err);
    }
  }
);

// Add upstream API node to load balancer pool
serverControlRouter.post(
  '/nodes',
  validateBody(upstreamNodeSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const current = await getServerLbConfig(true);
      if (current.nodes.some((n) => n.id === req.body.id)) {
        throw new AppError(`Upstream node "${req.body.id}" already exists`, 409);
      }
      const nextNodes = [...current.nodes, req.body];
      const updated = await updateServerLbConfig({ nodes: nextNodes }, req.user!.id);
      await recordAuditLog({
        req,
        organizationId: null,
        actorId: req.user!.id,
        action: 'add_upstream_node',
        resourceType: 'infrastructure',
        resourceId: req.body.id,
        details: req.body,
      });
      res.status(201).json({
        config: updated,
        generatedNginxConfig: generateNginxConfig(updated),
      });
    } catch (err) {
      next(err);
    }
  }
);

// Remove upstream API node from pool
serverControlRouter.delete('/nodes/:nodeId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const nodeId = String(req.params.nodeId);
    const current = await getServerLbConfig(true);
    const exists = current.nodes.some((n) => n.id === nodeId);
    if (!exists) {
      throw new AppError(`Upstream node "${nodeId}" not found`, 404);
    }
    if (current.nodes.length <= 1) {
      throw new AppError('At least one upstream node must remain in the load balancer pool', 400);
    }
    const nextNodes = current.nodes.filter((n) => n.id !== nodeId);
    const updated = await updateServerLbConfig({ nodes: nextNodes }, req.user!.id);
    await recordAuditLog({
      req,
      organizationId: null,
      actorId: req.user!.id,
      action: 'remove_upstream_node',
      resourceType: 'infrastructure',
      resourceId: nodeId,
    });
    res.json({
      config: updated,
      generatedNginxConfig: generateNginxConfig(updated),
    });
  } catch (err) {
    next(err);
  }
});

// Perform immediate action on an upstream node (drain, undrain, enable, disable, probe)
serverControlRouter.post(
  '/nodes/:nodeId/action',
  validateBody(
    z.object({
      action: z.enum(['drain', 'undrain', 'enable', 'disable', 'probe']),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const nodeId = String(req.params.nodeId);
      const { action } = req.body as { action: 'drain' | 'undrain' | 'enable' | 'disable' | 'probe' };
      const current = await getServerLbConfig(true);
      const target = current.nodes.find((n) => n.id === nodeId);
      if (!target) {
        throw new AppError(`Upstream node "${nodeId}" not found`, 404);
      }

      if (action === 'probe') {
        const nodeStatus = await probeUpstreamNode(target);
        res.json({ node: nodeStatus });
        return;
      }

      const nextNodes = current.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        if (action === 'drain') return { ...n, draining: true };
        if (action === 'undrain') return { ...n, draining: false };
        if (action === 'enable') return { ...n, enabled: true };
        return { ...n, enabled: false };
      });

      const updated = await updateServerLbConfig({ nodes: nextNodes }, req.user!.id);
      const updatedTarget = updated.nodes.find((n) => n.id === nodeId)!;
      const nodeStatus = await probeUpstreamNode(updatedTarget);

      await recordAuditLog({
        req,
        organizationId: null,
        actorId: req.user!.id,
        action: `node_${action}`,
        resourceType: 'infrastructure',
        resourceId: nodeId,
        details: { host: updatedTarget.host, port: updatedTarget.port },
      });

      res.json({
        node: nodeStatus,
        config: updated,
        generatedNginxConfig: generateNginxConfig(updated),
      });
    } catch (err) {
      next(err);
    }
  }
);

// Flush Redis cache keys
serverControlRouter.post(
  '/cache/flush',
  validateBody(
    z.object({
      scope: z.enum(['all', 'identity', 'ratelimit']).default('all'),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { scope } = req.body as { scope: 'all' | 'identity' | 'ratelimit' };
      clearServerLbConfigCache();
      const result = await flushRedisKeys(scope);

      await recordAuditLog({
        req,
        organizationId: null,
        actorId: req.user!.id,
        action: 'flush_cache',
        resourceType: 'infrastructure',
        resourceId: scope,
        details: result,
      });

      res.json({
        scope,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Trigger expired exam auto-submit sweep on demand
serverControlRouter.post('/jobs/sweep-expired', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await sweepExpiredAttempts();
    await recordAuditLog({
      req,
      organizationId: null,
      actorId: req.user!.id,
      action: 'manual_exam_sweep',
      resourceType: 'infrastructure',
      resourceId: env.INSTANCE_ID,
      details: result,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Retry a failed background job
serverControlRouter.post('/jobs/:jobId/retry', async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!isSupabaseConfigured()) {
      throw new AppError('Database not configured', 503);
    }
    const jobId = String(req.params.jobId);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('background_jobs')
      .update({ status: 'queued', error_message: null, completed_at: null })
      .eq('id', jobId)
      .select('id, job_type, status')
      .maybeSingle();

    if (error) throw new AppError(error.message, 400);
    if (!data) throw new AppError('Background job not found', 404);

    await recordAuditLog({
      req,
      organizationId: null,
      actorId: req.user!.id,
      action: 'retry_background_job',
      resourceType: 'infrastructure',
      resourceId: jobId,
    });

    res.json({ job: data });
  } catch (err) {
    next(err);
  }
});

// Server process action: reload runtime config or trigger graceful drain shutdown
serverControlRouter.post(
  '/server/action',
  validateBody(
    z.object({
      action: z.enum(['reload_config', 'graceful_shutdown']),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { action } = req.body as { action: 'reload_config' | 'graceful_shutdown' };
      clearServerLbConfigCache();
      const config = await getServerLbConfig(true);

      await recordAuditLog({
        req,
        organizationId: null,
        actorId: req.user!.id,
        action: `server_${action}`,
        resourceType: 'infrastructure',
        resourceId: env.INSTANCE_ID,
      });

      if (action === 'graceful_shutdown') {
        if (env.NODE_ENV === 'test') {
          res.json({ scheduled: false, message: 'Graceful shutdown skipped in test mode', config });
          return;
        }
        if (env.NODE_ENV === 'development') {
          await closeAllLocalReplicaServers();
          await flushRedisKeys('all');
          clearServerLbConfigCache();
          resetRuntimeTelemetry();
          const freshConfig = await getServerLbConfig(true);
          res.json({
            restarted: true,
            instanceId: env.INSTANCE_ID,
            message: `Instance ${env.INSTANCE_ID} performed a clean soft restart (replicas recycled, caches & metrics reset).`,
            config: freshConfig,
          });
          return;
        }
        res.status(202).json({
          scheduled: true,
          instanceId: env.INSTANCE_ID,
          message: `Instance ${env.INSTANCE_ID} is draining connections and shutting down cleanly.`,
        });
        setTimeout(() => {
          process.emit('SIGTERM', 'SIGTERM');
        }, 400);
        return;
      }

      res.json({ reloaded: true, instanceId: env.INSTANCE_ID, config });
    } catch (err) {
      next(err);
    }
  }
);

// Download generated Nginx load balancer configuration
serverControlRouter.get('/nginx-config', async (_req, res, next) => {
  try {
    const config = await getServerLbConfig(true);
    const nginxText = generateNginxConfig(config);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="default.conf"');
    res.send(nginxText);
  } catch (err) {
    next(err);
  }
});
