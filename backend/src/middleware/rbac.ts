import type { NextFunction, Response } from 'express';
import type { AppRole, AuthenticatedRequest, StaffPermissionKey } from '../types/index.js';

export function requireRole(...allowedRoles: AppRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient role permissions' });
      return;
    }
    next();
  };
}

export function requireStaffPermissionOrAdmin(...permissions: StaffPermissionKey[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (user.role === 'super_host' || user.role === 'admin') {
      next();
      return;
    }
    if (user.role === 'staff' && user.staffPermissions) {
      const hasAll = permissions.every((perm) => Boolean(user.staffPermissions?.[perm]));
      if (hasAll) {
        next();
        return;
      }
    }
    res.status(403).json({
      error: `Missing required permission(s): ${permissions.join(', ')}`,
    });
  };
}

export function requireAnyStaffPermissionOrAdmin(...permissions: StaffPermissionKey[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (user.role === 'super_host' || user.role === 'admin') {
      next();
      return;
    }
    if (user.role === 'staff' && user.staffPermissions) {
      const hasAny = permissions.some((perm) => Boolean(user.staffPermissions?.[perm]));
      if (hasAny) {
        next();
        return;
      }
    }
    res.status(403).json({
      error: `Missing one of required permissions: ${permissions.join(', ')}`,
    });
  };
}

export function resolveOrganizationId(req: AuthenticatedRequest): string {
  if (!req.user) {
    throw new Error('User not authenticated');
  }
  if (req.user.role === 'super_host') {
    const explicitOrg =
      (req.params.organizationId as string | undefined) ||
      (req.query.organizationId as string | undefined) ||
      (req.body?.organizationId as string | undefined);
    if (explicitOrg) return explicitOrg;
  }
  if (!req.user.organizationId) {
    throw new Error('Organization context is missing for current user');
  }
  return req.user.organizationId;
}

export function ensureStaffCollegeAccess(req: AuthenticatedRequest, collegeId: string): void {
  if (!req.user) throw new Error('User not authenticated');
  if (req.user.role === 'staff') {
    const allowed = req.user.assignedCollegeIds ?? [];
    if (allowed.length > 0 && !allowed.includes(collegeId)) {
      const err = new Error('Staff member is not assigned to this college') as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }
  }
}
