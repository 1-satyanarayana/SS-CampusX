import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import { env } from '../config/env.js';
import { deleteCachePattern } from '../config/redis.js';

export async function getSuperHostDashboard() {
  const supabase = getSupabaseAdmin();

  const [orgsRes, adminRolesRes, studentsRes, collegesRes, subsRes, paymentsRes, logsRes] =
    await Promise.all([
      supabase.from('organizations').select('id, status, created_at'),
      supabase.from('user_roles').select('user_id').eq('role', 'admin'),
      supabase.from('students').select('id', { count: 'exact', head: true }).eq('is_archived', false),
      supabase.from('colleges').select('id', { count: 'exact', head: true }).eq('is_archived', false),
      supabase.from('subscriptions').select('id, organization_id, status, expiry_date'),
      supabase
        .from('payments')
        .select('id, organization_id, amount_paise, currency, status, paid_at, created_at, invoice_number, razorpay_payment_id, slots_added, duration_months, organizations(company_name)')
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('audit_logs')
        .select('id, action, resource_type, resource_id, details, created_at, organization_id, organizations(company_name)')
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

  const orgs = orgsRes.data ?? [];
  const subs = subsRes.data ?? [];
  const payments = paymentsRes.data ?? [];
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const yearStart = new Date(now.getFullYear(), 0, 1);

  const activeSubs = subs.filter((s) => s.status === 'active' && new Date(s.expiry_date) >= now).length;
  const expiredSubs = subs.filter((s) => s.status === 'expired' || new Date(s.expiry_date) < now).length;

  const capturedPayments = payments.filter((p) => p.status === 'captured');
  const totalRevenuePaise = capturedPayments.reduce((acc, p) => acc + (p.amount_paise ?? 0), 0);
  const monthlyRevenuePaise = capturedPayments
    .filter((p) => p.paid_at && new Date(p.paid_at) >= monthStart)
    .reduce((acc, p) => acc + (p.amount_paise ?? 0), 0);
  const yearlyRevenuePaise = capturedPayments
    .filter((p) => p.paid_at && new Date(p.paid_at) >= yearStart)
    .reduce((acc, p) => acc + (p.amount_paise ?? 0), 0);

  // Build 6-month revenue chart data
  const revenueSeries: Array<{ month: string; revenueInr: number }> = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const nextD = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    const label = d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
    const sumPaise = capturedPayments
      .filter((p) => p.paid_at && new Date(p.paid_at) >= d && new Date(p.paid_at) < nextD)
      .reduce((acc, p) => acc + (p.amount_paise ?? 0), 0);
    revenueSeries.push({ month: label, revenueInr: Math.round(sumPaise / 100) });
  }

  const adminUserIds = [...new Set((adminRolesRes.data ?? []).map((r) => r.user_id))];
  const { data: adminProfiles } = adminUserIds.length
    ? await supabase.from('profiles').select('id, status').in('id', adminUserIds)
    : { data: [] };
  const adminProfileMap = new Map((adminProfiles ?? []).map((p) => [p.id, p]));
  const activeAdmins = (adminRolesRes.data ?? []).filter(
    (a) => adminProfileMap.get(a.user_id)?.status === 'active'
  ).length;

  return {
    metrics: {
      totalRegisteredCompanies: orgs.filter((o) => o.status !== 'archived').length,
      totalActiveAdmins: activeAdmins,
      totalStudents: studentsRes.count ?? 0,
      totalColleges: collegesRes.count ?? 0,
      totalActiveSubscriptions: activeSubs,
      expiredSubscriptions: expiredSubs,
      totalPaymentsCount: capturedPayments.length,
      totalRevenueInr: totalRevenuePaise / 100,
      monthlyRevenueInr: monthlyRevenuePaise / 100,
      yearlyRevenueInr: yearlyRevenuePaise / 100,
    },
    charts: {
      revenueSeries,
      subscriptionBreakdown: [
        { label: 'Active', count: activeSubs },
        { label: 'Expired', count: expiredSubs },
      ],
    },
    recentActivities: logsRes.data ?? [],
    paymentHistory: payments.slice(0, 25),
  };
}

export async function listAdminOrganizations(search?: string, statusFilter?: string) {
  const supabase = getSupabaseAdmin();

  let query = supabase
    .from('organizations')
    .select('*')
    .order('created_at', { ascending: false });

  if (statusFilter && statusFilter !== 'all') {
    query = query.eq('status', statusFilter);
  }
  if (search) {
    query = query.or(`company_name.ilike.%${search}%,contact_email.ilike.%${search}%`);
  }

  const { data: orgs, error } = await query;
  if (error) throw error;

  const orgIds = (orgs ?? []).map((o) => o.id);
  if (orgIds.length === 0) return [];

  const [subsRes, adminsRes, studentsRes] = await Promise.all([
    supabase
      .from('subscriptions')
      .select('*')
      .in('organization_id', orgIds)
      .order('created_at', { ascending: false }),
    supabase
      .from('user_roles')
      .select('user_id, organization_id')
      .in('organization_id', orgIds)
      .eq('role', 'admin'),
    supabase
      .from('students')
      .select('organization_id')
      .in('organization_id', orgIds)
      .eq('is_archived', false),
  ]);

  const adminUserIds = [...new Set((adminsRes.data ?? []).map((a) => a.user_id))];
  const { data: adminProfiles } = adminUserIds.length
    ? await supabase
        .from('profiles')
        .select('id, full_name, email, phone, status')
        .in('id', adminUserIds)
    : { data: [] };
  const adminProfileMap = new Map((adminProfiles ?? []).map((p) => [p.id, p]));

  const studentCountMap = new Map<string, number>();
  for (const s of studentsRes.data ?? []) {
    studentCountMap.set(s.organization_id, (studentCountMap.get(s.organization_id) ?? 0) + 1);
  }

  const now = new Date();
  return (orgs ?? []).map((org) => {
    const sub = (subsRes.data ?? []).find((s) => s.organization_id === org.id);
    const adminRole = (adminsRes.data ?? []).find((a) => a.organization_id === org.id);

    const studentsUsed = studentCountMap.get(org.id) ?? 0;
    const isSubExpired = sub ? sub.status === 'expired' || new Date(sub.expiry_date) < now : false;

    return {
      ...org,
      admin: adminRole ? adminProfileMap.get(adminRole.user_id) ?? null : null,
      subscription: sub ?? null,
      studentsUsed,
      availableStudents: Math.max(0, org.student_limit - studentsUsed),
      subscriptionComputedStatus: isSubExpired ? 'expired' : sub?.status ?? 'active',
    };
  });
}

export async function createAdminOrganization(input: {
  companyName: string;
  adminName: string;
  email: string;
  phoneNumber: string;
  setupMode: 'invite' | 'password';
  password?: string;
  studentLimit: number;
  subscriptionPlan?: string;
  subscriptionStartDate: string;
  subscriptionExpiryDate: string;
  subscriptionDurationMonths: number;
  accountStatus: 'active' | 'suspended' | 'pending_setup';
  pricePerStudentMonthlyInr?: number;
  monthlySubscriptionAmountInr?: number;
  actorId: string;
}) {
  const supabase = getSupabaseAdmin();
  const email = input.email.trim().toLowerCase();

  if (input.setupMode === 'password' && (!input.password || input.password.length < 8)) {
    throw new AppError('Password must be at least 8 characters when setupMode is password', 400);
  }

  let authUserId: string;
  let inviteLink: string | undefined;

  if (input.setupMode === 'invite') {
    const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
      type: 'invite',
      email,
      options: {
        redirectTo: `${env.FRONTEND_ORIGIN}/auth/set-password`,
        data: { role: 'admin', full_name: input.adminName },
      },
    });
    if (linkErr || !linkData.user) {
      throw new AppError(linkErr?.message || 'Failed to invite admin user', 400);
    }
    authUserId = linkData.user.id;
    inviteLink = linkData.properties?.action_link;
  } else {
    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      user_metadata: { role: 'admin', full_name: input.adminName },
    });
    if (createErr || !created.user) {
      throw new AppError(createErr?.message || 'Failed to create admin user', 400);
    }
    authUserId = created.user.id;
  }

  // Create organization
  const { data: org, error: orgErr } = await supabase
    .from('organizations')
    .insert({
      company_name: input.companyName.trim(),
      contact_email: email,
      contact_phone: input.phoneNumber.trim(),
      student_limit: input.studentLimit,
      price_per_slot_monthly_paise: Math.round((input.pricePerStudentMonthlyInr ?? 12) * 100),
      base_monthly_subscription_paise: Math.round((input.monthlySubscriptionAmountInr ?? 0) * 100),
      status: input.accountStatus,
      created_by: input.actorId,
    })
    .select('*')
    .single();

  if (orgErr || !org) {
    await supabase.auth.admin.deleteUser(authUserId);
    throw new AppError(orgErr?.message || 'Failed to create organization', 400);
  }

  // Provision settings, leaderboard settings, subscription, profile (must precede user_roles FK)
  const [settingsRes, lbRes, subRes, profileRes] = await Promise.all([
    supabase.from('organization_settings').insert({ organization_id: org.id, updated_by: input.actorId }),
    supabase.from('leaderboard_settings').insert({ organization_id: org.id, updated_by: input.actorId }),
    supabase.from('subscriptions').insert({
      organization_id: org.id,
      plan_name: input.subscriptionPlan || 'Standard',
      student_limit: input.studentLimit,
      start_date: input.subscriptionStartDate,
      expiry_date: input.subscriptionExpiryDate,
      duration_months: input.subscriptionDurationMonths,
      status: new Date(input.subscriptionExpiryDate) < new Date() ? 'expired' : 'active',
    }),
    supabase.from('profiles').upsert({
      id: authUserId,
      organization_id: org.id,
      email,
      full_name: input.adminName.trim(),
      phone: input.phoneNumber.trim(),
      status: input.accountStatus,
      must_reset_password: input.setupMode === 'invite',
    }),
  ]);

  const prepError = settingsRes.error || lbRes.error || subRes.error || profileRes.error;
  if (prepError) {
    throw new AppError(prepError.message, 400);
  }

  const { error: roleErr } = await supabase.from('user_roles').insert({
    user_id: authUserId,
    organization_id: org.id,
    role: 'admin',
    assigned_by: input.actorId,
  });
  if (roleErr) {
    throw new AppError(roleErr.message, 400);
  }

  return { organization: org, adminUserId: authUserId, inviteLink };
}

export async function updateOrganizationBySuperHost(
  orgId: string,
  updates: {
    companyName?: string;
    phoneNumber?: string;
    studentLimit?: number;
    status?: 'active' | 'suspended' | 'archived';
    extendMonths?: number;
    newExpiryDate?: string;
    planName?: string;
    pricePerStudentMonthlyInr?: number;
    monthlySubscriptionAmountInr?: number;
  },
  actorId: string
) {
  const supabase = getSupabaseAdmin();

  const { data: existingOrg, error: fetchErr } = await supabase
    .from('organizations')
    .select('*')
    .eq('id', orgId)
    .single();

  if (fetchErr || !existingOrg) throw new AppError('Organization not found', 404);

  const orgPatch: Record<string, unknown> = {};
  if (updates.companyName) orgPatch.company_name = updates.companyName.trim();
  if (updates.phoneNumber) orgPatch.contact_phone = updates.phoneNumber.trim();
  if (typeof updates.studentLimit === 'number') orgPatch.student_limit = updates.studentLimit;
  if (typeof updates.pricePerStudentMonthlyInr === 'number') {
    orgPatch.price_per_slot_monthly_paise = Math.round(updates.pricePerStudentMonthlyInr * 100);
  }
  if (typeof updates.monthlySubscriptionAmountInr === 'number') {
    orgPatch.base_monthly_subscription_paise = Math.round(updates.monthlySubscriptionAmountInr * 100);
  }
  if (updates.status) {
    orgPatch.status = updates.status;
    if (updates.status === 'archived') {
      orgPatch.archived_at = new Date().toISOString();
    }
  }

  if (Object.keys(orgPatch).length > 0) {
    const { error: updateErr } = await supabase.from('organizations').update(orgPatch).eq('id', orgId);
    if (updateErr) throw new AppError(updateErr.message, 400);
  }

  if (updates.status === 'suspended' || updates.status === 'active') {
    await supabase
      .from('profiles')
      .update({ status: updates.status })
      .eq('organization_id', orgId);
    await deleteCachePattern('auth:identity:*');
  }

  const { data: latestSub } = await supabase
    .from('subscriptions')
    .select('*')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestSub && (updates.extendMonths || updates.newExpiryDate || typeof updates.studentLimit === 'number' || updates.planName)) {
    const nextExpiry = updates.newExpiryDate
      ? new Date(updates.newExpiryDate)
      : updates.extendMonths
        ? new Date(
            Math.max(new Date(latestSub.expiry_date).getTime(), Date.now()) +
              updates.extendMonths * 30 * 24 * 60 * 60 * 1000
          )
        : new Date(latestSub.expiry_date);

    await supabase
      .from('subscriptions')
      .update({
        student_limit: updates.studentLimit ?? latestSub.student_limit,
        expiry_date: nextExpiry.toISOString(),
        duration_months: latestSub.duration_months + (updates.extendMonths ?? 0),
        plan_name: updates.planName ?? latestSub.plan_name,
        status: nextExpiry < new Date() ? 'expired' : 'active',
      })
      .eq('id', latestSub.id);

    await supabase.from('subscription_events').insert({
      organization_id: orgId,
      subscription_id: latestSub.id,
      event_type: 'superhost_updated_subscription',
      previous_limit: existingOrg.student_limit,
      new_limit: updates.studentLimit ?? existingOrg.student_limit,
      previous_expiry: latestSub.expiry_date,
      new_expiry: nextExpiry.toISOString(),
      actor_id: actorId,
    });
  }

  return { updated: true };
}

export async function getAdminOrganizationDashboard(organizationId: string) {
  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  const [orgRes, subRes, collegesRes, studentsRes, activeStudentsRes, staffRes, materialsRes, examsRes, pendingResultsRes] =
    await Promise.all([
      supabase.from('organizations').select('*').eq('id', organizationId).single(),
      supabase
        .from('subscriptions')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from('colleges').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('is_archived', false),
      supabase.from('students').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('is_archived', false),
      supabase.from('students').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('is_archived', false).eq('status', 'active'),
      supabase.from('staff_profiles').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).neq('status', 'archived'),
      supabase.from('materials').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('is_archived', false),
      supabase.from('assessments').select('id, status, opening_at, closing_at').eq('organization_id', organizationId).neq('status', 'archived'),
      supabase.from('manual_grading').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('status', 'manual_pending'),
    ]);

  const org = orgRes.data;
  if (!org) throw new AppError('Organization not found', 404);

  const exams = examsRes.data ?? [];
  const activeExams = exams.filter(
    (e) => e.status === 'published' && e.opening_at <= nowIso && e.closing_at >= nowIso
  ).length;
  const completedExams = exams.filter((e) => e.closing_at < nowIso).length;

  const totalStudents = studentsRes.count ?? 0;
  const sub = subRes.data;
  const isExpired = sub ? sub.status === 'expired' || new Date(sub.expiry_date) < new Date() : false;

  return {
    organization: org,
    subscription: sub
      ? {
          ...sub,
          computedStatus: isExpired ? 'expired' : sub.status,
        }
      : null,
    stats: {
      totalColleges: collegesRes.count ?? 0,
      totalStudents,
      activeStudents: activeStudentsRes.count ?? 0,
      totalStaff: staffRes.count ?? 0,
      totalMaterials: materialsRes.count ?? 0,
      totalExams: exams.length,
      activeExams,
      completedExams,
      pendingResults: pendingResultsRes.count ?? 0,
      studentLimit: org.student_limit,
      availableStudentSlots: Math.max(0, org.student_limit - totalStudents),
    },
  };
}
