import { getSupabaseAdmin } from '../config/supabase.js';
import type { AuthenticatedRequest } from '../types/index.js';

export async function recordAuditLog(params: {
  req?: AuthenticatedRequest;
  organizationId: string | null;
  actorId: string | null;
  actorRole?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from('audit_logs').insert({
      organization_id: params.organizationId,
      actor_id: params.actorId,
      actor_role: params.actorRole ?? params.req?.user?.role ?? null,
      action: params.action,
      resource_type: params.resourceType,
      resource_id: params.resourceId ?? null,
      ip_address: params.req?.ip ?? null,
      user_agent: params.req?.headers['user-agent'] ?? null,
      details: params.details ?? {},
    });
  } catch (err) {
    console.warn('Audit log write failed:', (err as Error).message);
  }
}
