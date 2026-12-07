import type { NextFunction, Response } from 'express';
import { getSupabaseAdmin } from '../config/supabase.js';
import { getCachedJson, setCachedJson } from '../config/redis.js';
import { getServerLbConfig } from '../infrastructure/serverControl.service.js';
import type { AppRole, AuthenticatedRequest, AuthenticatedUser, StaffPermissionKey } from '../types/index.js';

interface CachedIdentity {
  id: string;
  email: string;
  role: AppRole;
  organizationId: string | null;
  studentId?: string | null;
  collegeId?: string | null;
  staffPermissions?: Record<StaffPermissionKey, boolean>;
  assignedCollegeIds?: string[];
  accountStatus: string;
  orgStatus?: string;
}

export async function authenticateJWT(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing or invalid Authorization header' });
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Empty access token' });
      return;
    }

    const supabase = getSupabaseAdmin();
    const { data: userData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !userData.user) {
      res.status(401).json({ error: 'Invalid or expired session token' });
      return;
    }

    const lbConfig = await getServerLbConfig();
    const cacheTtlSec = lbConfig.trafficControl.identityCacheTtlSec;

    const userId = userData.user.id;
    const cacheKey = `auth:identity:${userId}`;
    let identity = cacheTtlSec > 0 ? await getCachedJson<CachedIdentity>(cacheKey) : null;

    if (!identity) {
      const { data: profile, error: profileErr } = await supabase
        .from('profiles')
        .select('id, email, organization_id, status')
        .eq('id', userId)
        .single();

      if (profileErr || !profile) {
        res.status(403).json({ error: 'User profile is not provisioned' });
        return;
      }

      const { data: roleRows } = await supabase
        .from('user_roles')
        .select('role, organization_id')
        .eq('user_id', userId);

      if (!roleRows || roleRows.length === 0) {
        res.status(403).json({ error: 'User role is not assigned' });
        return;
      }

      const primaryRole = roleRows[0].role as AppRole;
      const orgId = profile.organization_id ?? roleRows[0].organization_id ?? null;

      let orgStatus: string | undefined;
      if (orgId) {
        const { data: org } = await supabase
          .from('organizations')
          .select('status')
          .eq('id', orgId)
          .single();
        orgStatus = org?.status;
      }

      let studentId: string | null = null;
      let collegeId: string | null = null;
      if (primaryRole === 'student') {
        const { data: student } = await supabase
          .from('students')
          .select('id, college_id, is_archived')
          .eq('user_id', userId)
          .single();
        if (!student || student.is_archived) {
          res.status(403).json({ error: 'Student account is archived or missing' });
          return;
        }
        studentId = student.id;
        collegeId = student.college_id;
      }

      let staffPermissions: Record<StaffPermissionKey, boolean> | undefined;
      let assignedCollegeIds: string[] | undefined;
      if (primaryRole === 'staff') {
        const { data: perms } = await supabase
          .from('staff_permissions')
          .select('*')
          .eq('staff_user_id', userId)
          .single();
        if (perms) {
          staffPermissions = perms as unknown as Record<StaffPermissionKey, boolean>;
        }
        const { data: assignments } = await supabase
          .from('staff_assignments')
          .select('college_id')
          .eq('staff_user_id', userId);
        assignedCollegeIds = (assignments ?? []).map((a) => a.college_id);
      }

      identity = {
        id: profile.id,
        email: profile.email,
        role: primaryRole,
        organizationId: orgId,
        studentId,
        collegeId,
        staffPermissions,
        assignedCollegeIds,
        accountStatus: profile.status,
        orgStatus,
      };

      if (cacheTtlSec > 0) {
        await setCachedJson(cacheKey, identity, cacheTtlSec);
      }
    }

    if (lbConfig.trafficControl.maintenanceMode && identity.role !== 'super_host') {
      res.status(503).json({
        error: lbConfig.trafficControl.maintenanceMessage,
        maintenanceMode: true,
      });
      return;
    }

    if (identity.accountStatus === 'suspended' || identity.accountStatus === 'archived') {
      res.status(403).json({ error: `Account is ${identity.accountStatus}` });
      return;
    }

    if (identity.role !== 'super_host' && (identity.orgStatus === 'suspended' || identity.orgStatus === 'archived')) {
      res.status(403).json({ error: `Organization is ${identity.orgStatus}` });
      return;
    }

    const authUser: AuthenticatedUser = {
      id: identity.id,
      email: identity.email,
      role: identity.role,
      organizationId: identity.organizationId,
      studentId: identity.studentId,
      collegeId: identity.collegeId,
      staffPermissions: identity.staffPermissions,
      assignedCollegeIds: identity.assignedCollegeIds,
      accessToken: token,
    };

    req.user = authUser;
    next();
  } catch (err) {
    next(err);
  }
}
