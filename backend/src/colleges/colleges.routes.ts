import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import { ensureStaffCollegeAccess, requireAnyStaffPermissionOrAdmin, requireRole, resolveOrganizationId } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordAuditLog } from '../utils/audit.js';
import type { AuthenticatedRequest } from '../types/index.js';

export const collegesRouter = Router();
collegesRouter.use(authenticateJWT);

// List colleges with card stats (Total Students, Branches, Sections, Staff)
collegesRouter.get(
  '/',
  requireRole('admin', 'staff', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();

      let query = supabase
        .from('colleges')
        .select('*')
        .eq('organization_id', orgId)
        .eq('is_archived', false)
        .order('created_at', { ascending: false });

      if (req.user?.role === 'staff' && req.user.assignedCollegeIds && req.user.assignedCollegeIds.length > 0) {
        query = query.in('id', req.user.assignedCollegeIds);
      }

      const { data: colleges, error } = await query;
      if (error) throw new AppError(error.message, 400);

      const collegeIds = (colleges ?? []).map((c) => c.id);
      if (collegeIds.length === 0) {
        res.json({ colleges: [] });
        return;
      }

      const [studentsRes, branchesRes, sectionsRes, staffRes] = await Promise.all([
        supabase.from('students').select('college_id, branch_name, section_name, pass_out_year').in('college_id', collegeIds).eq('is_archived', false),
        supabase.from('branches').select('id, college_id, name').in('college_id', collegeIds),
        supabase.from('sections').select('id, college_id, name, branch_id').in('college_id', collegeIds),
        supabase.from('staff_assignments').select('college_id, staff_user_id').in('college_id', collegeIds),
      ]);

      const cards = (colleges ?? []).map((c) => {
        const cStudents = (studentsRes.data ?? []).filter((s) => s.college_id === c.id);
        const cBranches = (branchesRes.data ?? []).filter((b) => b.college_id === c.id);
        const cSections = (sectionsRes.data ?? []).filter((s) => s.college_id === c.id);
        const uniqueStaff = new Set(
          (staffRes.data ?? []).filter((st) => st.college_id === c.id).map((st) => st.staff_user_id)
        );
        const uniqueYears = Array.from(new Set(cStudents.map((s) => s.pass_out_year))).sort((a, b) => a - b);

        return {
          ...c,
          totalStudents: cStudents.length,
          totalBranches: cBranches.length || new Set(cStudents.map((s) => s.branch_name)).size,
          totalSections: cSections.length || new Set(cStudents.map((s) => s.section_name)).size,
          totalStaff: uniqueStaff.size,
          branches: cBranches.map((b) => b.name),
          sections: Array.from(new Set(cSections.map((s) => s.name))),
          passOutYears: uniqueYears,
        };
      });

      res.json({ colleges: cards });
    } catch (err) {
      next(err);
    }
  }
);

const collegeSchema = z.object({
  name: z.string().min(2).max(200),
  address: z.string().min(2).max(500),
  course: z.string().min(2).max(150),
  logoUrl: z.string().url().optional().or(z.literal('')),
  contactDetails: z.string().max(300).optional(),
});

collegesRouter.post(
  '/',
  requireRole('admin', 'super_host'),
  validateBody(collegeSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();

      const { data, error } = await supabase
        .from('colleges')
        .insert({
          organization_id: orgId,
          name: req.body.name.trim(),
          address: req.body.address.trim(),
          course: req.body.course.trim(),
          logo_url: req.body.logoUrl || null,
          contact_details: req.body.contactDetails || null,
          created_by: req.user!.id,
        })
        .select('*')
        .single();

      if (error) throw new AppError(error.message, 400);

      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'create_college',
        resourceType: 'college',
        resourceId: data.id,
        details: { name: data.name },
      });

      res.status(201).json({ college: data });
    } catch (err) {
      next(err);
    }
  }
);

collegesRouter.patch(
  '/:collegeId',
  requireRole('admin', 'super_host'),
  validateBody(collegeSchema.partial()),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const collegeId = String(req.params.collegeId);

      const patch: Record<string, unknown> = {};
      if (req.body.name) patch.name = req.body.name.trim();
      if (req.body.address) patch.address = req.body.address.trim();
      if (req.body.course) patch.course = req.body.course.trim();
      if (req.body.logoUrl !== undefined) patch.logo_url = req.body.logoUrl || null;
      if (req.body.contactDetails !== undefined) patch.contact_details = req.body.contactDetails || null;

      const { data, error } = await supabase
        .from('colleges')
        .update(patch)
        .eq('id', collegeId)
        .eq('organization_id', orgId)
        .select('*')
        .single();

      if (error) throw new AppError(error.message, 400);
      res.json({ college: data });
    } catch (err) {
      next(err);
    }
  }
);

collegesRouter.delete(
  '/:collegeId',
  requireRole('admin', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const collegeId = String(req.params.collegeId);

      const { error } = await supabase
        .from('colleges')
        .update({ is_archived: true, archived_at: new Date().toISOString() })
        .eq('id', collegeId)
        .eq('organization_id', orgId);

      if (error) throw new AppError(error.message, 400);
      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'archive_college',
        resourceType: 'college',
        resourceId: collegeId,
      });
      res.json({ archived: true });
    } catch (err) {
      next(err);
    }
  }
);

// Branches & Sections metadata inside a college
collegesRouter.get(
  '/:collegeId/structure',
  requireAnyStaffPermissionOrAdmin('view_students', 'assign_exams', 'manage_materials'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      ensureStaffCollegeAccess(req, collegeId);
      const supabase = getSupabaseAdmin();

      const [branchesRes, sectionsRes, batchesRes] = await Promise.all([
        supabase.from('branches').select('*').eq('organization_id', orgId).eq('college_id', collegeId).order('name'),
        supabase.from('sections').select('*').eq('organization_id', orgId).eq('college_id', collegeId).order('name'),
        supabase.from('batches').select('*').eq('organization_id', orgId).eq('college_id', collegeId).order('pass_out_year'),
      ]);

      res.json({
        branches: branchesRes.data ?? [],
        sections: sectionsRes.data ?? [],
        batches: batchesRes.data ?? [],
      });
    } catch (err) {
      next(err);
    }
  }
);

collegesRouter.post(
  '/:collegeId/branches',
  requireRole('admin', 'super_host'),
  validateBody(z.object({ name: z.string().min(1).max(100), code: z.string().max(20).optional() })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('branches')
        .upsert(
          { organization_id: orgId, college_id: collegeId, name: req.body.name.trim(), code: req.body.code?.trim() || null },
          { onConflict: 'college_id,name' }
        )
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.status(201).json({ branch: data });
    } catch (err) {
      next(err);
    }
  }
);

collegesRouter.post(
  '/:collegeId/sections',
  requireRole('admin', 'super_host'),
  validateBody(z.object({ name: z.string().min(1).max(50), branchId: z.string().uuid().optional() })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('sections')
        .upsert(
          {
            organization_id: orgId,
            college_id: collegeId,
            branch_id: req.body.branchId ?? null,
            name: req.body.name.trim(),
          },
          { onConflict: 'college_id,branch_id,name' }
        )
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.status(201).json({ section: data });
    } catch (err) {
      next(err);
    }
  }
);
