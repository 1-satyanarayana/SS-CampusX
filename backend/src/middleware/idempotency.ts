import type { NextFunction, Response } from 'express';
import crypto from 'node:crypto';
import { getSupabaseAdmin } from '../config/supabase.js';
import type { AuthenticatedRequest } from '../types/index.js';

export function withIdempotency(endpointName: string) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const key = req.headers['idempotency-key'];
    if (!key || typeof key !== 'string' || !req.user) {
      next();
      return;
    }

    try {
      const supabase = getSupabaseAdmin();
      const requestHash = crypto
        .createHash('sha256')
        .update(JSON.stringify(req.body ?? {}))
        .digest('hex');

      const { data: existing } = await supabase
        .from('idempotency_keys')
        .select('request_hash, response_status, response_body')
        .eq('actor_id', req.user.id)
        .eq('endpoint', endpointName)
        .eq('idempotency_key', key)
        .maybeSingle();

      if (existing) {
        if (existing.request_hash !== requestHash) {
          res.status(409).json({ error: 'Idempotency-Key reused with different payload' });
          return;
        }
        if (existing.response_status && existing.response_body) {
          res.status(existing.response_status).json(existing.response_body);
          return;
        }
      }

      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (res.statusCode >= 200 && res.statusCode < 500 && req.user) {
          void supabase.from('idempotency_keys').upsert(
            {
              organization_id: req.user.organizationId,
              actor_id: req.user.id,
              idempotency_key: key,
              endpoint: endpointName,
              request_hash: requestHash,
              response_status: res.statusCode,
              response_body: body as Record<string, unknown>,
            },
            { onConflict: 'actor_id,endpoint,idempotency_key' }
          );
        }
        return originalJson(body);
      }) as Response['json'];

      next();
    } catch (err) {
      next(err);
    }
  };
}
