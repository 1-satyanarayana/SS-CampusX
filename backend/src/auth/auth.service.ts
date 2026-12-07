import { getSupabaseAdmin, getSupabaseAnon } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import { env } from '../config/env.js';
import { bootstrapSuperHost } from './bootstrap-superhost.js';
import crypto from 'node:crypto';
import type { AuthenticatedUser } from '../types/index.js';

export async function loginWithEmailOrUserId(identifier: string, password: string) {
  const supabaseAdmin = getSupabaseAdmin();
  const supabaseAnon = getSupabaseAnon();

  let emailToSignIn = identifier.trim().toLowerCase();

  // If identifier does not look like an email, look up student login_user_id or staff_user_id
  if (!emailToSignIn.includes('@')) {
    const { data: profileByIdentifier } = await supabaseAdmin
      .from('profiles')
      .select('email')
      .ilike('user_identifier', identifier.trim())
      .maybeSingle();

    if (profileByIdentifier?.email) {
      emailToSignIn = profileByIdentifier.email;
    } else {
      const { data: studentMatch } = await supabaseAdmin
        .from('students')
        .select('user_id')
        .ilike('login_user_id', identifier.trim())
        .eq('is_archived', false)
        .maybeSingle();

      const studentProfile = studentMatch?.user_id
        ? (
            await supabaseAdmin
              .from('profiles')
              .select('email')
              .eq('id', studentMatch.user_id)
              .maybeSingle()
          ).data
        : null;

      if (studentProfile?.email) {
        emailToSignIn = studentProfile.email;
      } else {
        throw new AppError('Invalid credentials', 401);
      }
    }
  }

  const { data, error } = await supabaseAnon.auth.signInWithPassword({
    email: emailToSignIn,
    password,
  });

  if (error || !data.session || !data.user) {
    throw new AppError(error?.message || 'Invalid credentials', 401);
  }

  let { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('id, email, full_name, organization_id, status, must_reset_password')
    .eq('id', data.user.id)
    .maybeSingle();

  // Auto-provision Super Host profile/role if recreated directly via Supabase Auth Dashboard
  if (!profile && data.user.email?.toLowerCase() === env.SUPER_HOST_EMAIL.toLowerCase()) {
    const { data: createdProfile } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: data.user.id,
          email: data.user.email.toLowerCase(),
          full_name: 'Platform Super Host',
          status: 'active',
          must_reset_password: false,
        },
        { onConflict: 'id' }
      )
      .select('id, email, full_name, organization_id, status, must_reset_password')
      .single();

    await supabaseAdmin.from('user_roles').upsert(
      {
        user_id: data.user.id,
        organization_id: null,
        role: 'super_host',
      },
      { onConflict: 'user_id,role,organization_id' }
    );
    profile = createdProfile;
  }

  if (!profile) {
    throw new AppError('User profile not found', 403);
  }
  if (profile.status === 'suspended' || profile.status === 'archived') {
    throw new AppError(`Your account is ${profile.status}`, 403);
  }

  await supabaseAdmin
    .from('profiles')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', data.user.id);

  const { data: roleRow } = await supabaseAdmin
    .from('user_roles')
    .select('role, organization_id')
    .eq('user_id', data.user.id)
    .limit(1)
    .single();

  return {
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt: data.session.expires_at,
    user: {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      role: roleRow?.role ?? 'student',
      organizationId: profile.organization_id,
      mustResetPassword: profile.must_reset_password,
    },
  };
}

export async function getCurrentUserContext(user: AuthenticatedUser) {
  const supabase = getSupabaseAdmin();

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  let organization = null;
  let settings = null;
  if (user.organizationId) {
    const [orgRes, settingsRes] = await Promise.all([
      supabase.from('organizations').select('*').eq('id', user.organizationId).single(),
      supabase.from('organization_settings').select('*').eq('organization_id', user.organizationId).maybeSingle(),
    ]);
    organization = orgRes.data;
    settings = settingsRes.data;
  }

  let student = null;
  if (user.role === 'student') {
    const { data: s } = await supabase
      .from('students')
      .select('*, colleges(id, name, address, course, logo_url)')
      .eq('user_id', user.id)
      .single();
    student = s;
  }

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    organizationId: user.organizationId,
    profile,
    organization,
    settings,
    student,
    staffPermissions: user.staffPermissions ?? null,
    assignedCollegeIds: user.assignedCollegeIds ?? [],
  };
}

export async function triggerSecureBootstrap(tokenHeader: string | undefined) {
  if (!env.SUPER_HOST_BOOTSTRAP_TOKEN) {
    throw new AppError('SUPER_HOST_BOOTSTRAP_TOKEN is not configured on the server', 503);
  }
  if (!tokenHeader) {
    throw new AppError('Missing bootstrap token', 401);
  }
  const expected = Buffer.from(env.SUPER_HOST_BOOTSTRAP_TOKEN, 'utf8');
  const actual = Buffer.from(tokenHeader, 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new AppError('Invalid bootstrap token', 403);
  }

  return bootstrapSuperHost({ sendInviteEmail: true });
}
