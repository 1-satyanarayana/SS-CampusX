import { afterEach, describe, expect, it } from 'vitest';
import {
  adjustUpstreamNodeWeight,
  generateNginxConfig,
  getRuntimeTelemetry,
  getServerLbConfig,
  isCurrentInstanceDraining,
  probeUpstreamNode,
  recordRequestEnd,
  recordRequestStart,
  resetInMemoryServerLbConfigForTests,
  scaleUpstreamNodes,
  serverLbConfigPatchSchema,
  setTargetActiveUpstreamNodes,
  updateServerLbConfig,
  upstreamNodeSchema,
} from '../../backend/src/infrastructure/serverControl.service.js';

describe('Server & Load Balancer Control Service', () => {
  afterEach(() => {
    resetInMemoryServerLbConfigForTests();
  });

  it('generates Nginx upstream config matching algorithm, weights, drain state, and timeouts', async () => {
    const updated = await updateServerLbConfig(
      {
        loadBalancer: {
          algorithm: 'ip_hash',
          keepaliveConnections: 256,
          proxyConnectTimeoutSec: 8,
          proxyReadTimeoutSec: 45,
          clientMaxBodySizeMb: 75,
          proxyNextUpstream: false,
        },
        nodes: [
          {
            id: 'api-1',
            label: 'Node 1',
            host: '10.0.0.11',
            port: 4000,
            weight: 2,
            maxFails: 4,
            failTimeoutSec: 20,
            enabled: true,
            draining: false,
          },
          {
            id: 'api-2',
            label: 'Node 2',
            host: '10.0.0.12',
            port: 4000,
            weight: 1,
            maxFails: 3,
            failTimeoutSec: 15,
            enabled: true,
            draining: true,
          },
          {
            id: 'api-3',
            label: 'Node 3',
            host: '10.0.0.13',
            port: 4000,
            weight: 1,
            maxFails: 3,
            failTimeoutSec: 15,
            enabled: false,
            draining: false,
          },
        ],
      },
      'superhost-1'
    );

    const nginx = generateNginxConfig(updated);
    expect(nginx).toContain('ip_hash;');
    expect(nginx).toContain('server 10.0.0.11:4000 weight=2 max_fails=4 fail_timeout=20s;');
    expect(nginx).toContain('server 10.0.0.12:4000 max_fails=3 fail_timeout=15s down;');
    expect(nginx).not.toContain('10.0.0.13:4000');
    expect(nginx).toContain('keepalive 256;');
    expect(nginx).toContain('client_max_body_size 75M;');
    expect(nginx).toContain('proxy_connect_timeout 8s;');
    expect(nginx).toContain('proxy_read_timeout 45s;');
    expect(nginx).not.toContain('proxy_next_upstream');
  });

  it('tracks draining state for the active instance and runtime request telemetry', async () => {
    expect(await isCurrentInstanceDraining()).toBe(false);

    const cfg = await getServerLbConfig(true);
    await updateServerLbConfig(
      {
        nodes: cfg.nodes.map((n) => (n.id === 'api-1' ? { ...n, draining: true } : n)),
      },
      'superhost-1'
    );
    expect(await isCurrentInstanceDraining()).toBe(true);

    const before = getRuntimeTelemetry().requests.total;
    recordRequestStart();
    recordRequestEnd(200, 14.5);
    const after = getRuntimeTelemetry();
    expect(after.requests.total).toBe(before + 1);
    expect(after.requests.inflight).toBeGreaterThanOrEqual(0);
    expect(after.requests.avgLatencyMs).toBeGreaterThan(0);
  });

  it('validates node hosts, ports, and rate limit bounds strictly with Zod', () => {
    expect(() =>
      upstreamNodeSchema.parse({
        id: 'api-4',
        label: 'Invalid Host Node',
        host: 'http://bad-host/path',
        port: 4000,
      })
    ).toThrow();

    expect(() =>
      serverLbConfigPatchSchema.parse({
        trafficControl: {
          apiRateLimitPerMin: 5,
        },
      })
    ).toThrow();

    const valid = serverLbConfigPatchSchema.parse({
      trafficControl: {
        maintenanceMode: true,
        pauseNewExamStarts: true,
        apiRateLimitPerMin: 600,
      },
    });
    expect(valid.trafficControl?.maintenanceMode).toBe(true);
    expect(valid.trafficControl?.apiRateLimitPerMin).toBe(600);
  });

  it('scales upstream nodes up and down cleanly and adjusts per-node weights', async () => {
    const initial = await getServerLbConfig(true);
    const initialActive = initial.nodes.filter((n) => n.enabled).length;
    expect(initialActive).toBe(1);

    const up1 = await scaleUpstreamNodes('increase', 'superhost-1');
    expect(up1.affectedNodeId).toBe('api-2');
    expect(up1.config.nodes.filter((n) => n.enabled).length).toBe(2);

    const up2 = await scaleUpstreamNodes('increase', 'superhost-1');
    expect(up2.affectedNodeId).toBe('api-3');
    expect(up2.config.nodes.filter((n) => n.enabled).length).toBe(3);

    const up3 = await scaleUpstreamNodes('increase', 'superhost-1');
    expect(up3.affectedNodeId).toBe('api-4');
    expect(up3.config.nodes.filter((n) => n.enabled).length).toBe(4);

    const weightUp = await adjustUpstreamNodeWeight('api-1', { delta: 2 }, 'superhost-1');
    expect(weightUp.weight).toBe(3);
    const weightDown = await adjustUpstreamNodeWeight('api-1', { delta: -5 }, 'superhost-1');
    expect(weightDown.weight).toBe(1);

    const down1 = await scaleUpstreamNodes('decrease', 'superhost-1');
    expect(down1.affectedNodeId).toBe('api-4');
    expect(down1.config.nodes.filter((n) => n.enabled).length).toBe(3);

    const down2 = await scaleUpstreamNodes('decrease', 'superhost-1');
    expect(down2.affectedNodeId).toBe('api-3');
    expect(down2.config.nodes.filter((n) => n.enabled).length).toBe(2);

    const down3 = await scaleUpstreamNodes('decrease', 'superhost-1');
    expect(down3.affectedNodeId).toBe('api-2');
    expect(down3.config.nodes.filter((n) => n.enabled).length).toBe(1);

    await expect(scaleUpstreamNodes('decrease', 'superhost-1')).rejects.toThrow(
      /At least one active server node/
    );

    const jumpedUp = await setTargetActiveUpstreamNodes(5, 'superhost-1');
    expect(jumpedUp.activeCount).toBe(5);
    expect(jumpedUp.config.nodes.map((n) => n.id)).toContain('api-5');

    const jumpedDown = await setTargetActiveUpstreamNodes(2, 'superhost-1');
    expect(jumpedDown.activeCount).toBe(2);
  });

  it('probes unresolvable upstream nodes quickly without raw AbortSignal timeout text', async () => {
    const result = await probeUpstreamNode({
      id: 'api-99',
      label: 'Test Docker Node',
      host: 'api-99',
      port: 4000,
      weight: 1,
      maxFails: 3,
      failTimeoutSec: 15,
      enabled: true,
      draining: false,
    });
    expect(result.probe.status).toBe('unreachable');
    expect(result.probe.ready).toBe(false);
    expect(result.probe.error).toBeDefined();
    expect(result.probe.error).not.toMatch(/aborted due to timeout/i);
  });
});
