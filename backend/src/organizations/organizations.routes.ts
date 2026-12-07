import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import { requireRole, resolveOrganizationId } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../utils/audit.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { buildMultiSheetExcelBuffer } from '../utils/excel.js';
import { AppError } from '../middleware/errorHandler.js';
import { env } from '../config/env.js';
import type { AuthenticatedRequest } from '../types/index.js';
import {
  createAdminOrganization,
  getAdminOrganizationDashboard,
  getSuperHostDashboard,
  listAdminOrganizations,
  updateOrganizationBySuperHost,
} from './organizations.service.js';

export const organizationsRouter = Router();
organizationsRouter.use(authenticateJWT);

// Super Host Dashboard
organizationsRouter.get(
  '/superhost/dashboard',
  requireRole('super_host'),
  async (_req, res, next) => {
    try {
      const data = await getSuperHostDashboard();
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

// List all Admin Organizations
organizationsRouter.get(
  '/superhost/admins',
  requireRole('super_host'),
  async (req, res, next) => {
    try {
      const search = req.query.search ? String(req.query.search) : undefined;
      const status = req.query.status ? String(req.query.status) : undefined;
      const admins = await listAdminOrganizations(search, status);
      res.json({ admins });
    } catch (err) {
      next(err);
    }
  }
);

const createAdminSchema = z.object({
  companyName: z.string().min(2).max(200),
  adminName: z.string().min(2).max(150),
  email: z.string().email(),
  phoneNumber: z.string().min(6).max(30),
  setupMode: z.enum(['invite', 'password']).default('invite'),
  password: z.string().min(8).max(128).optional(),
  studentLimit: z.coerce.number().int().min(1).max(1000000),
  subscriptionPlan: z.string().min(1).max(100).optional().default('Standard'),
  subscriptionStartDate: z.string().min(4),
  subscriptionExpiryDate: z.string().min(4),
  subscriptionDurationMonths: z.coerce.number().int().min(1).max(120),
  accountStatus: z.enum(['active', 'suspended', 'pending_setup']).default('active'),
  pricePerStudentMonthlyInr: z.coerce.number().min(0).max(100000).default(12),
  monthlySubscriptionAmountInr: z.coerce.number().min(0).max(10000000).default(0),
});

organizationsRouter.post(
  '/superhost/admins',
  requireRole('super_host'),
  validateBody(createAdminSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const created = await createAdminOrganization({
        ...req.body,
        actorId: req.user!.id,
      });
      await recordAuditLog({
        req,
        organizationId: created.organization.id,
        actorId: req.user!.id,
        action: 'create_admin_organization',
        resourceType: 'organization',
        resourceId: created.organization.id,
        details: { companyName: req.body.companyName, studentLimit: req.body.studentLimit },
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  }
);

const updateAdminSchema = z.object({
  companyName: z.string().min(2).max(200).optional(),
  phoneNumber: z.string().min(6).max(30).optional(),
  studentLimit: z.coerce.number().int().min(1).max(1000000).optional(),
  status: z.enum(['active', 'suspended', 'archived']).optional(),
  extendMonths: z.coerce.number().int().min(1).max(120).optional(),
  newExpiryDate: z.string().optional(),
  planName: z.string().optional(),
  pricePerStudentMonthlyInr: z.coerce.number().min(0).max(100000).optional(),
  monthlySubscriptionAmountInr: z.coerce.number().min(0).max(10000000).optional(),
});

organizationsRouter.patch(
  '/superhost/admins/:orgId',
  requireRole('super_host'),
  validateBody(updateAdminSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await updateOrganizationBySuperHost(
        String(req.params.orgId),
        req.body,
        req.user!.id
      );
      await recordAuditLog({
        req,
        organizationId: String(req.params.orgId),
        actorId: req.user!.id,
        action: 'update_admin_organization',
        resourceType: 'organization',
        resourceId: String(req.params.orgId),
        details: req.body,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  '/superhost/admins/:orgId/reset-password',
  requireRole('super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const orgId = String(req.params.orgId);
      const { data: org } = await supabase
        .from('organizations')
        .select('contact_email')
        .eq('id', orgId)
        .single();
      if (!org) {
        res.status(404).json({ error: 'Organization not found' });
        return;
      }
      const { data: linkData, error } = await supabase.auth.admin.generateLink({
        type: 'recovery',
        email: org.contact_email,
        options: { redirectTo: `${env.FRONTEND_ORIGIN}/auth/set-password` },
      });
      if (error) throw error;
      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'reset_admin_password',
        resourceType: 'organization',
        resourceId: orgId,
      });
      res.json({
        message: 'Password reset link generated',
        email: org.contact_email,
        actionLink: linkData.properties?.action_link,
      });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  '/superhost/admins/:orgId/payments',
  requireRole('super_host'),
  async (req, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('payments')
        .select('*')
        .eq('organization_id', String(req.params.orgId))
        .order('created_at', { ascending: false });
      if (error) throw error;
      res.json({ payments: data ?? [] });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  '/superhost/admins/:orgId/export',
  requireRole('super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = String(req.params.orgId);
      const supabase = getSupabaseAdmin();

      const { data: org, error: orgErr } = await supabase
        .from('organizations')
        .select('*')
        .eq('id', orgId)
        .single();
      if (orgErr || !org) throw new AppError('Organization not found', 404);

      const [
        adminRolesRes,
        subRes,
        collegesRes,
        studentsRes,
        staffRes,
        examsRes,
        materialsRes,
        paymentsRes,
      ] = await Promise.all([
        supabase.from('user_roles').select('user_id').eq('organization_id', orgId).eq('role', 'admin').limit(1),
        supabase.from('subscriptions').select('*').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(1),
        supabase.from('colleges').select('id, name, course, address, contact_details, created_at').eq('organization_id', orgId).eq('is_archived', false).order('name'),
        supabase.from('students').select('roll_number, student_name, college_id, branch_name, section_name, pass_out_year, login_user_id, created_at').eq('organization_id', orgId).eq('is_archived', false).order('roll_number'),
        supabase.from('staff_profiles').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).neq('status', 'archived'),
        supabase.from('assessments').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('is_archived', false),
        supabase.from('materials').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('is_archived', false),
        supabase.from('payments').select('*').eq('organization_id', orgId).order('created_at', { ascending: false }),
      ]);

      const adminUserId = adminRolesRes.data?.[0]?.user_id;
      const adminProfile = adminUserId
        ? (await supabase.from('profiles').select('full_name, email, phone, status').eq('id', adminUserId).maybeSingle()).data
        : null;

      const sub = subRes.data?.[0];
      const colleges = collegesRes.data ?? [];
      const collegeNameById = new Map(colleges.map((c) => [c.id, c.name]));
      const students = studentsRes.data ?? [];
      const payments = paymentsRes.data ?? [];

      const studentCountByCollege = new Map<string, number>();
      for (const s of students) {
        studentCountByCollege.set(s.college_id, (studentCountByCollege.get(s.college_id) ?? 0) + 1);
      }

      const capturedInr = payments
        .filter((p) => p.status === 'captured')
        .reduce((sum, p) => sum + Number(p.amount_paise || 0) / 100, 0);

      const summaryRows = [
        {
          'Company Name': org.company_name,
          'Org Status': org.status,
          'Contact Email': org.contact_email,
          'Contact Phone': org.contact_phone || '',
          'Company Address': org.company_address || '',
          'Admin Name': adminProfile?.full_name || '',
          'Admin Email': adminProfile?.email || org.contact_email,
          'Admin Status': adminProfile?.status || org.status,
          'Student Limit': org.student_limit,
          'Students Enrolled': students.length,
          'Available Slots': Math.max(0, org.student_limit - students.length),
          'Rate Per Student/Mo (INR)': Number(org.price_per_slot_monthly_paise ?? 1200) / 100,
          'Monthly Subscription (INR)': Number(org.base_monthly_subscription_paise ?? 0) / 100,
          'Subscription Status': sub?.status || 'active',
          'Subscription Expiry': sub?.expiry_date ? new Date(sub.expiry_date).toISOString().slice(0, 10) : '',
          'Total Colleges': colleges.length,
          'Total Staff': staffRes.count ?? 0,
          'Total Assessments': examsRes.count ?? 0,
          'Total Materials': materialsRes.count ?? 0,
          'Total Captured Payments (INR)': capturedInr,
        },
      ];

      const collegeRows = colleges.map((c) => ({
        'College Name': c.name,
        Course: c.course,
        Address: c.address,
        'Contact Details': c.contact_details || '',
        'Enrolled Students': studentCountByCollege.get(c.id) ?? 0,
        'Created Date': c.created_at ? new Date(c.created_at).toISOString().slice(0, 10) : '',
      }));

      const studentRows = students.map((s) => ({
        'Roll Number': s.roll_number,
        'Student Name': s.student_name,
        College: collegeNameById.get(s.college_id) || '',
        Branch: s.branch_name,
        Section: s.section_name,
        'Pass-out Year': s.pass_out_year,
        'Login User ID': s.login_user_id,
      }));

      const paymentRows = payments.map((p) => ({
        'Invoice Number': p.invoice_number || '',
        'Razorpay Order ID': p.razorpay_order_id || '',
        'Razorpay Payment ID': p.razorpay_payment_id || '',
        'Amount (INR)': Number(p.amount_paise || 0) / 100,
        'Slots Added': p.slots_added ?? 0,
        'Duration (Months)': p.duration_months ?? 1,
        Status: p.status,
        Date: (p.paid_at || p.created_at) ? new Date(String(p.paid_at || p.created_at)).toISOString().slice(0, 10) : '',
      }));

      const buffer = buildMultiSheetExcelBuffer([
        { name: 'Admin_Summary', rows: summaryRows },
        { name: 'Colleges', rows: collegeRows },
        { name: 'Students', rows: studentRows },
        { name: 'Payments', rows: paymentRows },
      ]);

      const safeFile = org.company_name.replace(/[^a-zA-Z0-9_-]+/g, '_');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFile}_admin_data.xlsx"`);
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

// Admin & Staff Dashboard for their own organization
organizationsRouter.get(
  '/my/dashboard',
  requireRole('admin', 'staff', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const dashboard = await getAdminOrganizationDashboard(orgId);
      res.json(dashboard);
    } catch (err) {
      next(err);
    }
  }
);
