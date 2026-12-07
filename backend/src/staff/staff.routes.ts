import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import { requireRole, resolveOrganizationId } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { deleteCachePattern } from '../config/redis.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordAuditLog } from '../utils/audit.js';
import type { AuthenticatedRequest } from '../types/index.js';

export const staffRouter = Router();
staffRouter.use(authenticateJWT);

const permissionsShape = z
  .object({
    create_exams: z.boolean().default(false),
    edit_exams: z.boolean().default(false),
    delete_exams: z.boolean().default(false),
    publish_exams: z.boolean().default(false),
    unpublish_exams: z.boolean().default(false),
    assign_exams: z.boolean().default(false),
    set_exam_dates: z.boolean().default(false),
    set_time_limits: z.boolean().default(false),
    set_attempt_limits: z.boolean().default(false),
    manage_questions: z.boolean().default(false),
    manage_answer_keys: z.boolean().default(false),
    set_grading_rules: z.boolean().default(false),
    set_pass_marks: z.boolean().default(false),
    view_submissions: z.boolean().default(false),
    grade_exams: z.boolean().default(false),
    regrade_exams: z.boolean().default(false),
    view_results: z.boolean().default(false),
    export_results: z.boolean().default(false),
    grant_extra_time: z.boolean().default(false),
    grant_additional_attempts: z.boolean().default(false),
    override_exam_settings: z.boolean().default(false),
    manage_accommodations: z.boolean().default(false),
    archive_exams: z.boolean().default(false),
    manage_exam_settings: z.boolean().default(false),
    change_lms_logo: z.boolean().default(false),
    manage_exam_tabs: z.boolean().default(false),
    toggle_open_new_tab: z.boolean().default(false),
    toggle_auto_submit: z.boolean().default(false),
    configure_auto_submit_rules: z.boolean().default(false),
    manage_attempts: z.boolean().default(false),
    manage_exam_access: z.boolean().default(false),
    manage_materials: z.boolean().default(false),
    view_students: z.boolean().default(true),
  })
  .partial();

staffRouter.get('/', requireRole('admin', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();

    const { data: staffList, error } = await supabase
      .from('staff_profiles')
      .select('*')
      .eq('organization_id', orgId)
      .neq('status', 'archived')
      .order('created_at', { ascending: false });

    if (error) throw new AppError(error.message, 400);

    const userIds = (staffList ?? []).map((s) => s.user_id);
    if (userIds.length === 0) {
      res.json({ staff: [] });
      return;
    }

    const [profilesRes, permsRes, assignRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, full_name, email, phone, status, user_identifier')
        .in('id', userIds),
      supabase.from('staff_permissions').select('*').in('staff_user_id', userIds),
      supabase
        .from('staff_assignments')
        .select('*, colleges(id, name), branches(id, name)')
        .in('staff_user_id', userIds),
    ]);

    const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));
    const result = (staffList ?? [])
      .map((st) => {
        const profile = profileMap.get(st.user_id);
        if (!profile) return null;
        return {
          ...st,
          profiles: profile,
          permissions: (permsRes.data ?? []).find((p) => p.staff_user_id === st.user_id) ?? null,
          assignments: (assignRes.data ?? []).filter((a) => a.staff_user_id === st.user_id),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    res.json({ staff: result });
  } catch (err) {
    next(err);
  }
});

const createStaffSchema = z.object({
  staffName: z.string().min(2).max(150),
  email: z.string().email(),
  phoneNumber: z.string().min(6).max(30),
  userId: z.string().min(2).max(100),
  password: z.string().min(8).max(128),
  assignedCollegeIds: z.array(z.string().uuid()).min(1),
  assignedBranchId: z.string().uuid().optional().nullable(),
  assignedRole: z.string().min(2).max(100).default('Instructor'),
  permissions: permissionsShape.optional(),
});

staffRouter.post(
  '/',
  requireRole('admin', 'super_host'),
  validateBody(createStaffSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const email = req.body.email.trim().toLowerCase();

      const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
        email,
        password: req.body.password,
        email_confirm: true,
        user_metadata: { role: 'staff', full_name: req.body.staffName.trim() },
      });
      if (authErr || !authData.user) {
        throw new AppError(authErr?.message || 'Failed to create staff auth user', 400);
      }

      const staffUserId = authData.user.id;
      try {
        await supabase.from('profiles').upsert({
          id: staffUserId,
          organization_id: orgId,
          email,
          full_name: req.body.staffName.trim(),
          phone: req.body.phoneNumber.trim(),
          user_identifier: req.body.userId.trim(),
          status: 'active',
        });

        await supabase.from('user_roles').insert({
          user_id: staffUserId,
          organization_id: orgId,
          role: 'staff',
          assigned_by: req.user!.id,
        });

        const { data: staffProfile, error: spErr } = await supabase
          .from('staff_profiles')
          .insert({
            user_id: staffUserId,
            organization_id: orgId,
            staff_user_id: req.body.userId.trim(),
            assigned_role_title: req.body.assignedRole.trim(),
            status: 'active',
            created_by: req.user!.id,
          })
          .select('*')
          .single();
        if (spErr) throw new AppError(spErr.message, 400);

        await supabase.from('staff_permissions').insert({
          staff_user_id: staffUserId,
          organization_id: orgId,
          ...(req.body.permissions ?? {}),
          updated_by: req.user!.id,
        });

        const assignmentRows = (req.body.assignedCollegeIds as string[]).map((collegeId) => ({
          staff_user_id: staffUserId,
          organization_id: orgId,
          college_id: collegeId,
          branch_id: req.body.assignedBranchId ?? null,
        }));
        await supabase.from('staff_assignments').insert(assignmentRows);

        await recordAuditLog({
          req,
          organizationId: orgId,
          actorId: req.user!.id,
          action: 'create_staff',
          resourceType: 'staff',
          resourceId: staffUserId,
          details: { email, assignedRole: req.body.assignedRole },
        });

        res.status(201).json({ staff: staffProfile, userId: staffUserId });
      } catch (err) {
        await supabase.auth.admin.deleteUser(staffUserId);
        throw err;
      }
    } catch (err) {
      next(err);
    }
  }
);

staffRouter.patch(
  '/:staffUserId',
  requireRole('admin', 'super_host'),
  validateBody(
    z.object({
      staffName: z.string().min(2).max(150).optional(),
      phoneNumber: z.string().min(6).max(30).optional(),
      assignedRole: z.string().min(2).max(100).optional(),
      status: z.enum(['active', 'suspended']).optional(),
      assignedCollegeIds: z.array(z.string().uuid()).optional(),
      permissions: permissionsShape.optional(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const staffUserId = String(req.params.staffUserId);
      const supabase = getSupabaseAdmin();

      if (req.body.staffName || req.body.phoneNumber || req.body.status) {
        const profilePatch: Record<string, unknown> = {};
        if (req.body.staffName) profilePatch.full_name = req.body.staffName.trim();
        if (req.body.phoneNumber) profilePatch.phone = req.body.phoneNumber.trim();
        if (req.body.status) profilePatch.status = req.body.status;
        await supabase.from('profiles').update(profilePatch).eq('id', staffUserId).eq('organization_id', orgId);
      }

      if (req.body.assignedRole || req.body.status) {
        const spPatch: Record<string, unknown> = {};
        if (req.body.assignedRole) spPatch.assigned_role_title = req.body.assignedRole.trim();
        if (req.body.status) spPatch.status = req.body.status;
        await supabase.from('staff_profiles').update(spPatch).eq('user_id', staffUserId).eq('organization_id', orgId);
      }

      if (req.body.permissions) {
        await supabase
          .from('staff_permissions')
          .upsert(
            {
              staff_user_id: staffUserId,
              organization_id: orgId,
              ...req.body.permissions,
              updated_by: req.user!.id,
            },
            { onConflict: 'staff_user_id' }
          );
      }

      if (req.body.assignedCollegeIds) {
        await supabase.from('staff_assignments').delete().eq('staff_user_id', staffUserId).eq('organization_id', orgId);
        if (req.body.assignedCollegeIds.length > 0) {
          await supabase.from('staff_assignments').insert(
            (req.body.assignedCollegeIds as string[]).map((collegeId) => ({
              staff_user_id: staffUserId,
              organization_id: orgId,
              college_id: collegeId,
            }))
          );
        }
      }

      await deleteCachePattern(`auth:identity:${staffUserId}`);
      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'update_staff_permissions',
        resourceType: 'staff',
        resourceId: staffUserId,
        details: req.body,
      });

      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  }
);

staffRouter.post(
  '/:staffUserId/reset-password',
  requireRole('admin', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const staffUserId = String(req.params.staffUserId);
      const supabase = getSupabaseAdmin();

      const { data: profile } = await supabase
        .from('profiles')
        .select('id, email')
        .eq('id', staffUserId)
        .eq('organization_id', orgId)
        .single();
      if (!profile) throw new AppError('Staff member not found', 404);

      const tempPassword = `Stf!${crypto.randomBytes(6).toString('base64url')}`;
      const { error } = await supabase.auth.admin.updateUserById(staffUserId, { password: tempPassword });
      if (error) throw new AppError(error.message, 400);

      await supabase.from('profiles').update({ must_reset_password: true }).eq('id', staffUserId);
      res.json({ oneTimeTemporaryPassword: tempPassword, email: profile.email });
    } catch (err) {
      next(err);
    }
  }
);

staffRouter.post(
  '/:staffUserId/revoke-permissions',
  requireRole('admin', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const staffUserId = String(req.params.staffUserId);
      const supabase = getSupabaseAdmin();

      await supabase
        .from('staff_permissions')
        .update({
          create_exams: false, edit_exams: false, delete_exams: false, publish_exams: false,
          unpublish_exams: false, assign_exams: false, set_exam_dates: false, set_time_limits: false,
          set_attempt_limits: false, manage_questions: false, manage_answer_keys: false, set_grading_rules: false,
          set_pass_marks: false, view_submissions: false, grade_exams: false, regrade_exams: false,
          view_results: false, export_results: false, grant_extra_time: false, grant_additional_attempts: false,
          override_exam_settings: false, manage_accommodations: false, archive_exams: false,
          manage_exam_settings: false, change_lms_logo: false, manage_exam_tabs: false,
          toggle_open_new_tab: false, toggle_auto_submit: false, configure_auto_submit_rules: false,
          manage_attempts: false, manage_exam_access: false, manage_materials: false, view_students: false,
          updated_by: req.user!.id,
        })
        .eq('staff_user_id', staffUserId)
        .eq('organization_id', orgId);

      await deleteCachePattern(`auth:identity:${staffUserId}`);
      res.json({ revoked: true });
    } catch (err) {
      next(err);
    }
  }
);
