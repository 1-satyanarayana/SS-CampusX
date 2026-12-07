#!/usr/bin/env tsx
/**
 * One-time secure Super Host bootstrap script.
 * Creates kvvsn232@gmail.com in Supabase Auth via invite/recovery (NO hardcoded password)
 * and provisions profiles + user_roles with role='super_host'.
 */
import { env, isSupabaseConfigured } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';

export async function bootstrapSuperHost(options?: { sendInviteEmail?: boolean }): Promise<{
  userId: string;
  email: string;
  actionLink?: string;
  alreadyExisted: boolean;
}> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase credentials are not configured.');
  }

  const supabase = getSupabaseAdmin();
  const email = env.SUPER_HOST_EMAIL.toLowerCase();

  const { data: existingList, error: listErr } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listErr) throw listErr;

  let authUser = existingList.users.find((u) => u.email?.toLowerCase() === email);
  let alreadyExisted = Boolean(authUser);
  let actionLink: string | undefined;

  if (!authUser) {
    if (options?.sendInviteEmail) {
      const { data: inviteData, error: inviteErr } = await supabase.auth.admin.inviteUserByEmail(email, {
        redirectTo: `${env.FRONTEND_ORIGIN}/auth/set-password`,
        data: { role: 'super_host', full_name: 'Super Host' },
      });
      if (inviteErr) throw inviteErr;
      authUser = inviteData.user;
    } else {
      const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
        type: 'invite',
        email,
        options: {
          redirectTo: `${env.FRONTEND_ORIGIN}/auth/set-password`,
          data: { role: 'super_host', full_name: 'Super Host' },
        },
      });
      if (linkErr) throw linkErr;
      authUser = linkData.user;
      actionLink = linkData.properties?.action_link;
    }
  }

  if (!authUser) {
    throw new Error('Failed to resolve Super Host user in Supabase Auth');
  }

  await supabase.from('profiles').upsert(
    {
      id: authUser.id,
      email,
      full_name: 'Platform Super Host',
      status: 'active',
      must_reset_password: !alreadyExisted,
    },
    { onConflict: 'id' }
  );

  const { data: existingRole } = await supabase
    .from('user_roles')
    .select('id')
    .eq('user_id', authUser.id)
    .eq('role', 'super_host')
    .maybeSingle();

  if (!existingRole) {
    await supabase.from('user_roles').insert({
      user_id: authUser.id,
      organization_id: null,
      role: 'super_host',
    });
  }

  return {
    userId: authUser.id,
    email,
    actionLink,
    alreadyExisted,
  };
}

// CLI execution
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('bootstrap-superhost.ts')) {
  bootstrapSuperHost({ sendInviteEmail: process.argv.includes('--send-email') })
    .then((res) => {
      console.log('Super Host Bootstrap Result:', {
        userId: res.userId,
        email: res.email,
        alreadyExisted: res.alreadyExisted,
      });
      if (res.actionLink) {
        console.log('\nOne-time secure password setup & verification link:');
        console.log(res.actionLink);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('Bootstrap failed:', err.message);
      process.exit(1);
    });
}
