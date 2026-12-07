import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../backend/src/app.js';
import {
  getServerLbConfig,
  resetInMemoryServerLbConfigForTests,
  updateServerLbConfig,
} from '../../backend/src/infrastructure/serverControl.service.js';

describe('Backend REST API Integration & Auth Gates', () => {
  const app = createApp();
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('returns healthy status from /health and reflects drain state in /ready', async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    const health = (await healthRes.json()) as { status: string; draining: boolean };
    expect(healthRes.status).toBe(200);
    expect(health.status).toBe('ok');
    expect(health.draining).toBe(false);

    const readyRes = await fetch(`${baseUrl}/ready`);
    const ready = (await readyRes.json()) as { supabaseConfigured: boolean; ready: boolean };
    expect(readyRes.status).toBe(200);
    expect(typeof ready.supabaseConfigured).toBe('boolean');
    expect(ready.ready).toBe(true);

    const cfg = await getServerLbConfig(true);
    await updateServerLbConfig(
      {
        nodes: cfg.nodes.map((n) => (n.id === 'api-1' ? { ...n, draining: true } : n)),
      },
      null
    );
    const drainingRes = await fetch(`${baseUrl}/ready`);
    const drainingBody = (await drainingRes.json()) as { ready: boolean; draining: boolean };
    expect(drainingRes.status).toBe(503);
    expect(drainingBody.draining).toBe(true);
    expect(drainingBody.ready).toBe(false);

    resetInMemoryServerLbConfigForTests();
  });

  it('rejects unauthenticated access to protected tenant, exam, and infrastructure endpoints with 401', async () => {
    const endpoints: Array<[string, string]> = [
      ['GET', '/api/organizations/superhost/dashboard'],
      ['GET', '/api/organizations/my/dashboard'],
      ['GET', '/api/colleges'],
      ['GET', '/api/exam-engine/student/exams'],
      ['POST', '/api/payments/orders'],
      ['PATCH', '/api/assessments/questions/00000000-0000-0000-0000-000000000001'],
      ['POST', '/api/results/assessments/publish-all'],
      ['POST', '/api/results/00000000-0000-0000-0000-000000000001/publish'],
      ['PATCH', '/api/results/00000000-0000-0000-0000-000000000001'],
      ['DELETE', '/api/results/00000000-0000-0000-0000-000000000001'],
      ['GET', '/api/results/assessments/00000000-0000-0000-0000-000000000001/college/00000000-0000-0000-0000-000000000002/excel-template'],
      ['POST', '/api/results/assessments/00000000-0000-0000-0000-000000000001/college/00000000-0000-0000-0000-000000000002/upload-excel'],
      ['GET', '/api/infrastructure/overview'],
      ['PATCH', '/api/infrastructure/config'],
      ['POST', '/api/infrastructure/nodes/scale'],
      ['POST', '/api/infrastructure/nodes/api-1/weight'],
    ];

    for (const [method, url] of endpoints) {
      const res = await fetch(`${baseUrl}${url}`, { method });
      expect(res.status).toBe(401);
    }
  });

  it('rejects Razorpay webhook requests with invalid HMAC signature', async () => {
    const res = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'invalid_signature',
      },
      body: JSON.stringify({ event: 'payment.captured' }),
    });
    expect(res.status).toBe(401);
  });

  it('validates login request payload with Zod', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'a', password: '1' }),
    });
    const body = (await res.json()) as { error: string };
    expect(res.status).toBe(400);
    expect(body.error).toBe('Validation failed');
  });
});
