import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import type { Express } from 'express';
import { z } from 'zod';
import { env, isRazorpayConfigured, isSupabaseConfigured } from '../config/env.js';
import { getCachedJson, getRedis, isRedisAvailable, setCachedJson } from '../config/redis.js';
import { getSupabaseAdmin } from '../config/supabase.js';

export const SERVER_LB_SETTINGS_KEY = 'server_lb_config';
const REDIS_CONFIG_KEY = 'infra:server_lb_config';
const CONFIG_CACHE_TTL_MS = 5000;

export interface UpstreamNodeConfig {
  id: string;
  label: string;
  host: string;
  port: number;
  weight: number;
  maxFails: number;
  failTimeoutSec: number;
  enabled: boolean;
  draining: boolean;
}

export interface LoadBalancerSettings {
  algorithm: 'least_conn' | 'round_robin' | 'ip_hash';
  keepaliveConnections: number;
  proxyConnectTimeoutSec: number;
  proxySendTimeoutSec: number;
  proxyReadTimeoutSec: number;
  clientMaxBodySizeMb: number;
  proxyNextUpstream: boolean;
}

export interface TrafficControlSettings {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  pauseNewExamStarts: boolean;
  apiRateLimitPerMin: number;
  authRateLimitPer15Min: number;
  autosaveRateLimitPerMin: number;
  identityCacheTtlSec: number;
}

export interface ServerLbConfig {
  loadBalancer: LoadBalancerSettings;
  trafficControl: TrafficControlSettings;
  nodes: UpstreamNodeConfig[];
  updatedAt: string;
  updatedBy?: string | null;
}

export const upstreamNodeSchema = z.object({
  id: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Node ID must use letters, numbers, hyphens, or underscores'),
  label: z.string().min(2).max(80),
  host: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Host must be a valid hostname or IPv4 address'),
  port: z.coerce.number().int().min(1).max(65535),
  weight: z.coerce.number().int().min(1).max(100).default(1),
  maxFails: z.coerce.number().int().min(1).max(20).default(3),
  failTimeoutSec: z.coerce.number().int().min(5).max(300).default(15),
  enabled: z.boolean().default(true),
  draining: z.boolean().default(false),
});

export const serverLbConfigPatchSchema = z.object({
  loadBalancer: z
    .object({
      algorithm: z.enum(['least_conn', 'round_robin', 'ip_hash']).optional(),
      keepaliveConnections: z.coerce.number().int().min(16).max(512).optional(),
      proxyConnectTimeoutSec: z.coerce.number().int().min(1).max(30).optional(),
      proxySendTimeoutSec: z.coerce.number().int().min(5).max(120).optional(),
      proxyReadTimeoutSec: z.coerce.number().int().min(5).max(120).optional(),
      clientMaxBodySizeMb: z.coerce.number().int().min(5).max(200).optional(),
      proxyNextUpstream: z.boolean().optional(),
    })
    .optional(),
  trafficControl: z
    .object({
      maintenanceMode: z.boolean().optional(),
      maintenanceMessage: z.string().min(4).max(300).optional(),
      pauseNewExamStarts: z.boolean().optional(),
      apiRateLimitPerMin: z.coerce.number().int().min(30).max(5000).optional(),
      authRateLimitPer15Min: z.coerce.number().int().min(5).max(500).optional(),
      autosaveRateLimitPerMin: z.coerce.number().int().min(20).max(2000).optional(),
      identityCacheTtlSec: z.coerce.number().int().min(0).max(300).optional(),
    })
    .optional(),
  nodes: z.array(upstreamNodeSchema).min(1).max(20).optional(),
});

function nextAvailableLocalPort(nodes: UpstreamNodeConfig[]): number {
  const used = new Set(nodes.map((n) => n.port));
  let port = env.PORT + 1;
  while (used.has(port) || port === env.PORT) {
    port += 1;
  }
  return port;
}

function buildDefaultConfig(): ServerLbConfig {
  const isProd = env.NODE_ENV === 'production';
  return {
    loadBalancer: {
      algorithm: 'least_conn',
      keepaliveConnections: 128,
      proxyConnectTimeoutSec: 5,
      proxySendTimeoutSec: 30,
      proxyReadTimeoutSec: 30,
      clientMaxBodySizeMb: 55,
      proxyNextUpstream: true,
    },
    trafficControl: {
      maintenanceMode: false,
      maintenanceMessage: 'Platform maintenance is currently in progress. Please retry shortly.',
      pauseNewExamStarts: false,
      apiRateLimitPerMin: 300,
      authRateLimitPer15Min: 30,
      autosaveRateLimitPerMin: 120,
      identityCacheTtlSec: 30,
    },
    nodes: [
      {
        id: 'api-1',
        label: 'Primary API Node 1',
        host: isProd ? 'api-1' : '127.0.0.1',
        port: env.PORT,
        weight: 1,
        maxFails: 3,
        failTimeoutSec: 15,
        enabled: true,
        draining: false,
      },
      {
        id: 'api-2',
        label: 'Replica API Node 2',
        host: isProd ? 'api-2' : '127.0.0.1',
        port: isProd ? 4000 : env.PORT + 1,
        weight: 1,
        maxFails: 3,
        failTimeoutSec: 15,
        enabled: isProd,
        draining: false,
      },
      {
        id: 'api-3',
        label: 'Replica API Node 3',
        host: isProd ? 'api-3' : '127.0.0.1',
        port: isProd ? 4000 : env.PORT + 2,
        weight: 1,
        maxFails: 3,
        failTimeoutSec: 15,
        enabled: isProd,
        draining: false,
      },
    ],
    updatedAt: new Date().toISOString(),
    updatedBy: null,
  };
}

let inMemoryConfig: ServerLbConfig = buildDefaultConfig();
let lastConfigFetchAt = 0;

function mergeWithDefaults(raw: Partial<ServerLbConfig> | null | undefined): ServerLbConfig {
  const defaults = buildDefaultConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    loadBalancer: {
      ...defaults.loadBalancer,
      ...(raw.loadBalancer ?? {}),
    },
    trafficControl: {
      ...defaults.trafficControl,
      ...(raw.trafficControl ?? {}),
    },
    nodes: Array.isArray(raw.nodes) && raw.nodes.length > 0 ? raw.nodes : defaults.nodes,
    updatedAt: raw.updatedAt || defaults.updatedAt,
    updatedBy: raw.updatedBy ?? null,
  };
}

// Lightweight in-process HTTP metrics
const metricsState = {
  startedAt: new Date().toISOString(),
  inflightRequests: 0,
  totalRequests: 0,
  status2xx: 0,
  status4xx: 0,
  status5xx: 0,
  durationsMs: [] as number[],
  recentTimestamps: [] as number[],
};

export function recordRequestStart(): void {
  metricsState.inflightRequests += 1;
}

export function recordRequestEnd(statusCode: number, durationMs: number): void {
  metricsState.inflightRequests = Math.max(0, metricsState.inflightRequests - 1);
  metricsState.totalRequests += 1;
  if (statusCode >= 500) metricsState.status5xx += 1;
  else if (statusCode >= 400) metricsState.status4xx += 1;
  else metricsState.status2xx += 1;

  metricsState.durationsMs.push(durationMs);
  if (metricsState.durationsMs.length > 500) {
    metricsState.durationsMs.shift();
  }

  const now = Date.now();
  metricsState.recentTimestamps.push(now);
  const cutoff = now - 60_000;
  while (metricsState.recentTimestamps.length > 0 && metricsState.recentTimestamps[0] < cutoff) {
    metricsState.recentTimestamps.shift();
  }
}

export function resetRuntimeTelemetry(): void {
  metricsState.startedAt = new Date().toISOString();
  metricsState.inflightRequests = 0;
  metricsState.totalRequests = 0;
  metricsState.status2xx = 0;
  metricsState.status4xx = 0;
  metricsState.status5xx = 0;
  metricsState.durationsMs = [];
  metricsState.recentTimestamps = [];
}

export function getRuntimeTelemetry() {
  const now = Date.now();
  const cutoff = now - 60_000;
  while (metricsState.recentTimestamps.length > 0 && metricsState.recentTimestamps[0] < cutoff) {
    metricsState.recentTimestamps.shift();
  }

  const durations = metricsState.durationsMs;
  const avgLatencyMs =
    durations.length > 0
      ? Number((durations.reduce((a, b) => a + b, 0) / durations.length).toFixed(2))
      : 0;
  const sorted = [...durations].sort((a, b) => a - b);
  const p95LatencyMs =
    sorted.length > 0
      ? Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2))
      : 0;

  const mem = process.memoryUsage();

  return {
    instanceId: env.INSTANCE_ID,
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    pid: process.pid,
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    cpuCount: os.cpus().length,
    loadAvg: os.loadavg().map((v) => Number(v.toFixed(2))),
    uptimeSeconds: Math.floor(process.uptime()),
    startedAt: metricsState.startedAt,
    memory: {
      rssMb: Math.round(mem.rss / 1024 / 1024),
      heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
      systemTotalMb: Math.round(os.totalmem() / 1024 / 1024),
      systemFreeMb: Math.round(os.freemem() / 1024 / 1024),
    },
    requests: {
      inflight: metricsState.inflightRequests,
      total: metricsState.totalRequests,
      rpm: metricsState.recentTimestamps.length,
      avgLatencyMs,
      p95LatencyMs,
      status2xx: metricsState.status2xx,
      status4xx: metricsState.status4xx,
      status5xx: metricsState.status5xx,
    },
  };
}

export function clearServerLbConfigCache(): void {
  lastConfigFetchAt = 0;
}

export function resetInMemoryServerLbConfigForTests(): void {
  inMemoryConfig = buildDefaultConfig();
  lastConfigFetchAt = 0;
}

// Local development HTTP replica pool manager (binds real loopback ports for api-2, api-3, ...)
let replicaAppHandler: Express | null = null;
const localReplicaServers = new Map<string, { port: number; server: http.Server }>();

export function registerReplicaRequestHandler(app: Express): void {
  replicaAppHandler = app;
}

function normalizeDevDockerNodes(nodes: UpstreamNodeConfig[]): { nodes: UpstreamNodeConfig[]; changed: boolean } {
  if (env.NODE_ENV !== 'development') return { nodes, changed: false };
  let changed = false;
  const next = [...nodes];
  for (let i = 0; i < next.length; i++) {
    const n = next[i];
    if (n.id !== env.INSTANCE_ID && n.host === n.id && /^api-\d+$/i.test(n.id)) {
      const assignedPort = nextAvailableLocalPort(next);
      next[i] = { ...n, host: '127.0.0.1', port: assignedPort };
      changed = true;
    }
  }
  return { nodes: next, changed };
}

export async function syncLocalReplicaServers(config: ServerLbConfig): Promise<void> {
  if (env.NODE_ENV !== 'development' || !replicaAppHandler) return;

  const desired = new Map<string, UpstreamNodeConfig>();
  for (const node of config.nodes) {
    const isLocalHost = node.host === '127.0.0.1' || node.host === 'localhost';
    if (
      node.enabled &&
      isLocalHost &&
      node.id !== env.INSTANCE_ID &&
      node.port !== env.PORT
    ) {
      desired.set(node.id, node);
    }
  }

  // Stop removed, disabled, or port-changed replicas
  for (const [nodeId, entry] of localReplicaServers.entries()) {
    const target = desired.get(nodeId);
    if (!target || target.port !== entry.port) {
      await new Promise<void>((resolve) => entry.server.close(() => resolve()));
      localReplicaServers.delete(nodeId);
    }
  }

  // Start missing active replicas
  for (const [nodeId, node] of desired.entries()) {
    if (localReplicaServers.has(nodeId)) continue;
    await new Promise<void>((resolve) => {
      const srv = http.createServer((req, res) => {
        const reqPath = (req.url || '/').split('?')[0];
        if (reqPath === '/health') {
          const snap = getSyncServerLbConfigSnapshot();
          const currentNode = snap.nodes.find((n) => n.id === nodeId);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              status: 'ok',
              instanceId: nodeId,
              port: node.port,
              uptimeSeconds: Math.floor(process.uptime()),
              inflightRequests: metricsState.inflightRequests,
              draining: Boolean(currentNode?.draining),
              timestamp: new Date().toISOString(),
            })
          );
          return;
        }
        if (reqPath === '/ready') {
          const snap = getSyncServerLbConfigSnapshot();
          const currentNode = snap.nodes.find((n) => n.id === nodeId);
          const draining = Boolean(currentNode?.draining) || !currentNode?.enabled;
          const ready =
            isSupabaseConfigured() && !draining && !snap.trafficControl.maintenanceMode;
          res.writeHead(draining ? 503 : 200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ready,
              draining,
              maintenanceMode: snap.trafficControl.maintenanceMode,
              supabaseConfigured: isSupabaseConfigured(),
              razorpayConfigured: isRazorpayConfigured(),
              redisConnected: isRedisAvailable(),
              instanceId: nodeId,
            })
          );
          return;
        }
        replicaAppHandler!(req, res);
      });

      srv.on('error', () => {
        resolve();
      });

      srv.listen(node.port, '127.0.0.1', () => {
        localReplicaServers.set(nodeId, { port: node.port, server: srv });
        resolve();
      });
    });
  }
}

export async function closeAllLocalReplicaServers(): Promise<void> {
  for (const [, entry] of localReplicaServers.entries()) {
    await new Promise<void>((resolve) => entry.server.close(() => resolve()));
  }
  localReplicaServers.clear();
}

export async function getServerLbConfig(forceRefresh = false): Promise<ServerLbConfig> {
  const now = Date.now();
  if (!forceRefresh && lastConfigFetchAt > 0 && now - lastConfigFetchAt < CONFIG_CACHE_TTL_MS) {
    return inMemoryConfig;
  }

  if (env.NODE_ENV === 'test' || !isSupabaseConfigured()) {
    lastConfigFetchAt = now;
    return inMemoryConfig;
  }

  if (!forceRefresh) {
    const cached = await getCachedJson<ServerLbConfig>(REDIS_CONFIG_KEY);
    if (cached) {
      inMemoryConfig = mergeWithDefaults(cached);
      const normalized = normalizeDevDockerNodes(inMemoryConfig.nodes);
      if (normalized.changed) {
        inMemoryConfig = { ...inMemoryConfig, nodes: normalized.nodes };
      }
      lastConfigFetchAt = now;
      await syncLocalReplicaServers(inMemoryConfig);
      return inMemoryConfig;
    }
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('system_settings')
      .select('value, updated_at')
      .eq('key', SERVER_LB_SETTINGS_KEY)
      .maybeSingle();

    if (!error && data?.value) {
      inMemoryConfig = mergeWithDefaults(data.value as Partial<ServerLbConfig>);
      const normalized = normalizeDevDockerNodes(inMemoryConfig.nodes);
      if (normalized.changed) {
        inMemoryConfig = { ...inMemoryConfig, nodes: normalized.nodes };
      }
      await setCachedJson(REDIS_CONFIG_KEY, inMemoryConfig, 30);
    }
  } catch {
    // Keep existing in-memory config if Supabase is momentarily unreachable
  }

  lastConfigFetchAt = now;
  await syncLocalReplicaServers(inMemoryConfig);
  return inMemoryConfig;
}

export async function updateServerLbConfig(
  patch: z.infer<typeof serverLbConfigPatchSchema>,
  actorId: string | null
): Promise<ServerLbConfig> {
  const current = await getServerLbConfig(true);
  const next: ServerLbConfig = {
    loadBalancer: {
      ...current.loadBalancer,
      ...(patch.loadBalancer ?? {}),
    },
    trafficControl: {
      ...current.trafficControl,
      ...(patch.trafficControl ?? {}),
    },
    nodes: patch.nodes ?? current.nodes,
    updatedAt: new Date().toISOString(),
    updatedBy: actorId,
  };

  inMemoryConfig = next;
  lastConfigFetchAt = Date.now();

  if (env.NODE_ENV !== 'test' && isSupabaseConfigured()) {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('system_settings').upsert(
      {
        key: SERVER_LB_SETTINGS_KEY,
        value: next,
        description: 'Super Host runtime server & load balancer configuration',
        updated_at: next.updatedAt,
      },
      { onConflict: 'key' }
    );
    if (error) {
      throw new Error(`Failed saving server configuration: ${error.message}`);
    }
    await setCachedJson(REDIS_CONFIG_KEY, next, 30);
  }

  await syncLocalReplicaServers(next);
  return next;
}

export function getSyncServerLbConfigSnapshot(): ServerLbConfig {
  return inMemoryConfig;
}

export async function scaleUpstreamNodes(
  direction: 'increase' | 'decrease',
  actorId: string | null
): Promise<{ direction: 'increase' | 'decrease'; affectedNodeId: string; config: ServerLbConfig }> {
  const current = await getServerLbConfig(true);
  const currentActive = current.nodes.filter((n) => n.enabled).length;
  const targetCount = direction === 'increase' ? currentActive + 1 : currentActive - 1;
  const scaled = await setTargetActiveUpstreamNodes(targetCount, actorId);
  return {
    direction,
    affectedNodeId: scaled.affectedNodeIds[0] ?? '',
    config: scaled.config,
  };
}

export async function setTargetActiveUpstreamNodes(
  targetCount: number,
  actorId: string | null
): Promise<{ previousActive: number; activeCount: number; affectedNodeIds: string[]; config: ServerLbConfig }> {
  const clampedTarget = Math.max(1, Math.min(20, Math.round(targetCount)));
  const current = await getServerLbConfig(true);
  let nextNodes = [...current.nodes];
  const previousActive = nextNodes.filter((n) => n.enabled).length;
  const affectedNodeIds: string[] = [];

  if (clampedTarget < 1 || (targetCount < 1 && previousActive <= 1)) {
    throw new Error('At least one active server node must remain in the pool');
  }
  if (targetCount < 1) {
    throw new Error('At least one active server node must remain in the pool');
  }

  while (nextNodes.filter((n) => n.enabled).length < clampedTarget) {
    const disabledIdx = nextNodes.findIndex((n) => !n.enabled);
    if (disabledIdx !== -1) {
      affectedNodeIds.push(nextNodes[disabledIdx].id);
      nextNodes[disabledIdx] = { ...nextNodes[disabledIdx], enabled: true, draining: false };
    } else {
      let idx = nextNodes.length + 1;
      while (nextNodes.some((n) => n.id === `api-${idx}`)) {
        idx += 1;
      }
      const newId = `api-${idx}`;
      affectedNodeIds.push(newId);
      const isProd = env.NODE_ENV === 'production';
      nextNodes.push({
        id: newId,
        label: `Replica API Node ${idx}`,
        host: isProd ? newId : '127.0.0.1',
        port: isProd ? 4000 : nextAvailableLocalPort(nextNodes),
        weight: 1,
        maxFails: 3,
        failTimeoutSec: 15,
        enabled: true,
        draining: false,
      });
    }
  }

  while (nextNodes.filter((n) => n.enabled).length > clampedTarget) {
    const activeNonCurrent = [...nextNodes]
      .reverse()
      .find((n) => n.enabled && n.id !== env.INSTANCE_ID);
    if (!activeNonCurrent) {
      throw new Error('At least one active server node must remain in the pool');
    }
    affectedNodeIds.push(activeNonCurrent.id);
    if (nextNodes.length > 3) {
      nextNodes = nextNodes.filter((n) => n.id !== activeNonCurrent.id);
    } else {
      nextNodes = nextNodes.map((n) =>
        n.id === activeNonCurrent.id ? { ...n, enabled: false } : n
      );
    }
  }

  const config = await updateServerLbConfig({ nodes: nextNodes }, actorId);
  return {
    previousActive,
    activeCount: config.nodes.filter((n) => n.enabled).length,
    affectedNodeIds,
    config,
  };
}

export async function adjustUpstreamNodeWeight(
  nodeId: string,
  opts: { delta?: number; weight?: number },
  actorId: string | null
): Promise<{ previousWeight: number; weight: number; config: ServerLbConfig }> {
  const current = await getServerLbConfig(true);
  const target = current.nodes.find((n) => n.id === nodeId);
  if (!target) {
    throw new Error(`Upstream node "${nodeId}" not found`);
  }

  const nextWeight =
    typeof opts.weight === 'number'
      ? Math.max(1, Math.min(100, opts.weight))
      : Math.max(1, Math.min(100, target.weight + (opts.delta ?? 0)));

  const nextNodes = current.nodes.map((n) =>
    n.id === nodeId ? { ...n, weight: nextWeight } : n
  );
  const config = await updateServerLbConfig({ nodes: nextNodes }, actorId);
  return { previousWeight: target.weight, weight: nextWeight, config };
}

export async function isCurrentInstanceDraining(): Promise<boolean> {
  const cfg = await getServerLbConfig();
  const node = cfg.nodes.find((n) => n.id === env.INSTANCE_ID);
  if (!node) return false;
  return node.draining || !node.enabled;
}

export interface ProbedNodeStatus extends UpstreamNodeConfig {
  isCurrentInstance: boolean;
  probe: {
    status: 'healthy' | 'draining' | 'disabled' | 'unreachable';
    httpStatus?: number;
    latencyMs?: number;
    ready?: boolean;
    error?: string;
    checkedAt: string;
    remoteInfo?: Record<string, unknown>;
  };
}

async function canResolveHostFast(host: string, timeoutMs = 250): Promise<boolean> {
  if (host === 'localhost' || net.isIP(host) !== 0) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const resolved = await Promise.race([
      dns.lookup(host).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return resolved;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function formatProbeError(err: unknown, host: string): string {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'TimeoutError' || name === 'AbortError' || /aborted due to timeout/i.test(msg)) {
    return `Health probe timed out for ${host}`;
  }
  return msg;
}

export async function probeUpstreamNode(node: UpstreamNodeConfig): Promise<ProbedNodeStatus> {
  const isCurrentInstance = node.id === env.INSTANCE_ID;
  const checkedAt = new Date().toISOString();

  if (!node.enabled) {
    return {
      ...node,
      isCurrentInstance,
      probe: {
        status: 'disabled',
        ready: false,
        checkedAt,
      },
    };
  }

  if (env.NODE_ENV === 'test' && isCurrentInstance) {
    return {
      ...node,
      isCurrentInstance,
      probe: {
        status: node.draining ? 'draining' : 'healthy',
        httpStatus: node.draining ? 503 : 200,
        latencyMs: 1,
        ready: !node.draining,
        checkedAt,
        remoteInfo: { instanceId: env.INSTANCE_ID, mode: 'in-process' },
      },
    };
  }

  const targetHost = isCurrentInstance && node.host === env.INSTANCE_ID ? '127.0.0.1' : node.host;
  const started = performance.now();

  const resolvable = await canResolveHostFast(targetHost, 250);
  if (!resolvable) {
    const devHint =
      env.NODE_ENV !== 'production' && node.host === node.id
        ? `Docker host "${node.host}" is not running locally`
        : `Host "${node.host}" could not be resolved`;
    return {
      ...node,
      isCurrentInstance,
      probe: {
        status: 'unreachable',
        latencyMs: Math.round(performance.now() - started),
        ready: false,
        error: devHint,
        checkedAt,
      },
    };
  }

  const baseUrl = `http://${targetHost}:${node.port}`;

  try {
    const [healthRes, readyRes] = await Promise.all([
      fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(900) }),
      fetch(`${baseUrl}/ready`, { signal: AbortSignal.timeout(900) }),
    ]);

    const latencyMs = Math.round(performance.now() - started);
    const healthJson = (await healthRes.json().catch(() => ({}))) as Record<string, unknown>;
    const readyJson = (await readyRes.json().catch(() => ({}))) as Record<string, unknown>;
    const isDraining = node.draining || Boolean(readyJson.draining) || readyRes.status === 503;

    return {
      ...node,
      isCurrentInstance,
      probe: {
        status: !healthRes.ok ? 'unreachable' : isDraining ? 'draining' : 'healthy',
        httpStatus: readyRes.status,
        latencyMs,
        ready: readyRes.ok && Boolean(readyJson.ready ?? true),
        checkedAt,
        remoteInfo: { ...healthJson, ...readyJson },
      },
    };
  } catch (err) {
    return {
      ...node,
      isCurrentInstance,
      probe: {
        status: 'unreachable',
        latencyMs: Math.round(performance.now() - started),
        ready: false,
        error: formatProbeError(err, `${targetHost}:${node.port}`),
        checkedAt,
      },
    };
  }
}

export function generateNginxConfig(config: ServerLbConfig): string {
  const algoDirective =
    config.loadBalancer.algorithm === 'least_conn'
      ? '    least_conn;\n'
      : config.loadBalancer.algorithm === 'ip_hash'
        ? '    ip_hash;\n'
        : '';

  const enabledNodes = config.nodes.filter((n) => n.enabled);
  const upstreamServers =
    enabledNodes.length > 0
      ? enabledNodes
          .map((n) => {
            const weightPart = n.weight !== 1 ? ` weight=${n.weight}` : '';
            const downPart = n.draining ? ' down' : '';
            return `    server ${n.host}:${n.port}${weightPart} max_fails=${n.maxFails} fail_timeout=${n.failTimeoutSec}s${downPart};`;
          })
          .join('\n')
      : `    server 127.0.0.1:${env.PORT} max_fails=3 fail_timeout=15s;`;

  const nextUpstreamLine = config.loadBalancer.proxyNextUpstream
    ? '        proxy_next_upstream error timeout http_502 http_503 http_504;\n'
    : '';

  return `upstream lms_api_pool {
${algoDirective}${upstreamServers}
    keepalive ${config.loadBalancer.keepaliveConnections};
}

upstream lms_frontend {
    server frontend:80;
    keepalive 32;
}

server {
    listen 80;
    server_name _;

    client_max_body_size ${config.loadBalancer.clientMaxBodySizeMb}M;

    # Security Headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # Health check endpoint for ALB / Cloudflare
    location = /lb-health {
        access_log off;
        return 200 "healthy\\n";
    }

    # Stateless API Load Balancer
    location /api/ {
        proxy_pass http://lms_api_pool;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_connect_timeout ${config.loadBalancer.proxyConnectTimeoutSec}s;
        proxy_send_timeout ${config.loadBalancer.proxySendTimeoutSec}s;
        proxy_read_timeout ${config.loadBalancer.proxyReadTimeoutSec}s;
${nextUpstreamLine}    }

    location /health {
        proxy_pass http://lms_api_pool/health;
    }

    location /ready {
        proxy_pass http://lms_api_pool/ready;
    }

    # Static React Frontend with SPA fallback
    location / {
        proxy_pass http://lms_frontend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        try_files $uri @spa;
    }

    location @spa {
        proxy_pass http://lms_frontend;
    }
}
`;
}

export async function getInfrastructureOverview() {
  const config = await getServerLbConfig(true);
  const runtime = getRuntimeTelemetry();

  // Backing service probes
  let supabaseLatencyMs: number | null = null;
  let supabaseOk = false;
  let supabaseError: string | undefined;

  if (isSupabaseConfigured()) {
    const start = performance.now();
    try {
      const supabase = getSupabaseAdmin();
      const { error } = await supabase.from('system_settings').select('key').limit(1);
      supabaseLatencyMs = Math.round(performance.now() - start);
      supabaseOk = !error;
      if (error) supabaseError = error.message;
    } catch (err) {
      supabaseLatencyMs = Math.round(performance.now() - start);
      supabaseError = (err as Error).message;
    }
  }

  let redisLatencyMs: number | null = null;
  let redisOk = isRedisAvailable();
  const redis = getRedis();
  if (redis && isRedisAvailable()) {
    const start = performance.now();
    try {
      await Promise.race([
        redis.ping(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Redis ping timeout')), 300)),
      ]);
      redisLatencyMs = Math.round(performance.now() - start);
      redisOk = true;
    } catch {
      redisOk = false;
    }
  }

  // Queue, exam engine & infrastructure audit stats
  const queueStats = {
    queued: 0,
    processing: 0,
    completed: 0,
    failed: 0,
    inProgressExams: 0,
    expiredPendingAutoSubmit: 0,
  };
  let recentJobs: Array<Record<string, unknown>> = [];
  let recentInfraLogs: Array<Record<string, unknown>> = [];

  if (isSupabaseConfigured()) {
    const supabase = getSupabaseAdmin();
    const nowIso = new Date().toISOString();
    const [
      queuedRes,
      processingRes,
      completedRes,
      failedRes,
      inProgressRes,
      expiredRes,
      jobsRes,
      logsRes,
    ] = await Promise.all([
      supabase.from('background_jobs').select('id', { count: 'exact', head: true }).eq('status', 'queued'),
      supabase.from('background_jobs').select('id', { count: 'exact', head: true }).eq('status', 'processing'),
      supabase.from('background_jobs').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
      supabase.from('background_jobs').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
      supabase.from('exam_attempts').select('id', { count: 'exact', head: true }).eq('status', 'in_progress'),
      supabase
        .from('exam_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'in_progress')
        .lt('server_deadline_at', nowIso),
      supabase
        .from('background_jobs')
        .select('id, job_type, queue_name, status, attempts, error_message, created_at, completed_at')
        .order('created_at', { ascending: false })
        .limit(12),
      supabase
        .from('audit_logs')
        .select('id, action, resource_id, details, created_at')
        .eq('resource_type', 'infrastructure')
        .order('created_at', { ascending: false })
        .limit(12),
    ]);

    queueStats.queued = queuedRes.count ?? 0;
    queueStats.processing = processingRes.count ?? 0;
    queueStats.completed = completedRes.count ?? 0;
    queueStats.failed = failedRes.count ?? 0;
    queueStats.inProgressExams = inProgressRes.count ?? 0;
    queueStats.expiredPendingAutoSubmit = expiredRes.count ?? 0;
    recentJobs = jobsRes.data ?? [];
    recentInfraLogs = logsRes.data ?? [];
  }

  const nodesWithStatus = await Promise.all(config.nodes.map((node) => probeUpstreamNode(node)));

  return {
    runtime,
    services: {
      supabase: {
        configured: isSupabaseConfigured(),
        connected: supabaseOk,
        latencyMs: supabaseLatencyMs,
        error: supabaseError,
      },
      redis: {
        connected: redisOk,
        latencyMs: redisLatencyMs,
        mode: redisOk ? 'cluster_cache_and_bullmq' : 'in_process_fallback',
        url: env.REDIS_URL,
      },
      razorpay: {
        configured: isRazorpayConfigured(),
        mode: env.RAZORPAY_MODE,
      },
      codeSandbox: {
        timeoutMs: env.CODE_SANDBOX_TIMEOUT_MS,
        maxOutputBytes: env.CODE_SANDBOX_MAX_OUTPUT_BYTES,
      },
    },
    queueStats,
    recentJobs,
    recentInfraLogs,
    config,
    nodesWithStatus,
    generatedNginxConfig: generateNginxConfig(config),
  };
}
