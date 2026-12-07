import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { PageLoader } from '../components/ui/Primitives';
import type { AppRole } from '../types';

export function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles: AppRole[];
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();

  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.profile?.must_reset_password) return <Navigate to="/auth/set-password" replace />;

  if (!allowedRoles.includes(user.role)) {
    const redirectMap: Record<AppRole, string> = {
      super_host: '/superhost',
      admin: '/admin',
      staff: '/staff',
      student: '/student',
    };
    return <Navigate to={redirectMap[user.role] || '/login'} replace />;
  }

  return <>{children}</>;
}
