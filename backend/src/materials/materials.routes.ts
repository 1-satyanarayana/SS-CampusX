import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import { requireRole, requireStaffPermissionOrAdmin, resolveOrganizationId } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordAuditLog } from '../utils/audit.js';
import type { AuthenticatedRequest } from '../types/index.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
});

export const materialsRouter = Router();
materialsRouter.use(authenticateJWT);

// Subjects & Sub-subjects
materialsRouter.get('/subjects', requireRole('admin', 'staff', 'student', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();
    const [subjectsRes, subRes] = await Promise.all([
      supabase.from('subjects').select('*').eq('organization_id', orgId).order('name'),
      supabase.from('sub_subjects').select('*').eq('organization_id', orgId).order('name'),
    ]);
    const subjects = (subjectsRes.data ?? []).map((s) => ({
      ...s,
      subSubjects: (subRes.data ?? []).filter((sub) => sub.subject_id === s.id),
    }));
    res.json({ subjects });
  } catch (err) {
    next(err);
  }
});

materialsRouter.post(
  '/subjects',
  requireStaffPermissionOrAdmin('manage_materials'),
  validateBody(z.object({ name: z.string().min(2).max(120), code: z.string().max(30).optional(), description: z.string().max(400).optional() })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('subjects')
        .insert({
          organization_id: orgId,
          name: req.body.name.trim(),
          code: req.body.code?.trim() || null,
          description: req.body.description?.trim() || null,
          created_by: req.user!.id,
        })
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.status(201).json({ subject: data });
    } catch (err) {
      next(err);
    }
  }
);

materialsRouter.post(
  '/subjects/:subjectId/sub-subjects',
  requireStaffPermissionOrAdmin('manage_materials'),
  validateBody(z.object({ name: z.string().min(2).max(120), description: z.string().max(400).optional() })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('sub_subjects')
        .insert({
          organization_id: orgId,
          subject_id: String(req.params.subjectId),
          name: req.body.name.trim(),
          description: req.body.description?.trim() || null,
        })
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.status(201).json({ subSubject: data });
    } catch (err) {
      next(err);
    }
  }
);

// List materials (admin/staff see org materials; student sees ONLY assigned materials)
materialsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();

    if (req.user?.role === 'student') {
      const { data: student } = await supabase
        .from('students')
        .select('*')
        .eq('user_id', req.user.id)
        .single();
      if (!student) throw new AppError('Student record not found', 404);

      const { data: assignments } = await supabase
        .from('material_assignments')
        .select('material_id, branch_names, section_names, pass_out_years')
        .eq('organization_id', orgId)
        .eq('college_id', student.college_id);

      const eligibleIds = (assignments ?? [])
        .filter((a) => {
          const bOk = a.branch_names.length === 0 || a.branch_names.includes(student.branch_name);
          const sOk = a.section_names.length === 0 || a.section_names.includes(student.section_name);
          const yOk = a.pass_out_years.length === 0 || a.pass_out_years.includes(student.pass_out_year);
          return bOk && sOk && yOk;
        })
        .map((a) => a.material_id);

      if (eligibleIds.length === 0) {
        res.json({ materials: [] });
        return;
      }

      const { data: mats, error } = await supabase
        .from('materials')
        .select('*, subjects(id, name), sub_subjects(id, name)')
        .in('id', eligibleIds)
        .eq('is_archived', false)
        .order('upload_date', { ascending: false });
      if (error) throw new AppError(error.message, 400);
      res.json({ materials: mats ?? [] });
      return;
    }

    const { data: mats, error } = await supabase
      .from('materials')
      .select('*, subjects(id, name), sub_subjects(id, name), material_assignments(*, colleges(id, name))')
      .eq('organization_id', orgId)
      .eq('is_archived', false)
      .order('created_at', { ascending: false });
    if (error) throw new AppError(error.message, 400);
    res.json({ materials: mats ?? [] });
  } catch (err) {
    next(err);
  }
});

// Upload material with multi-file support to private Supabase Storage
materialsRouter.post(
  '/',
  requireStaffPermissionOrAdmin('manage_materials'),
  upload.array('files', 10),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const files = (req.files as Express.Multer.File[]) ?? [];
      const { subjectId, subSubjectId, title, description, uploadDate } = req.body;

      if (!subjectId || !title) {
        throw new AppError('subjectId and title are required', 400);
      }

      const uploadedAttachments: Array<{
        path: string;
        name: string;
        mime: string;
        sizeBytes: number;
        kind: 'pdf' | 'image' | 'document';
      }> = [];

      for (const file of files) {
        const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `${orgId}/materials/${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeName}`;
        const { error: uploadErr } = await supabase.storage
          .from('materials-private')
          .upload(storagePath, file.buffer, {
            contentType: file.mimetype,
            upsert: false,
          });
        if (uploadErr) throw new AppError(`File upload failed: ${uploadErr.message}`, 400);

        const kind = file.mimetype === 'application/pdf'
          ? 'pdf'
          : file.mimetype.startsWith('image/')
            ? 'image'
            : 'document';

        uploadedAttachments.push({
          path: storagePath,
          name: file.originalname,
          mime: file.mimetype,
          sizeBytes: file.size,
          kind,
        });
      }

      const primary = uploadedAttachments.find((a) => a.kind === 'pdf') ?? uploadedAttachments[0] ?? null;

      const { data: material, error } = await supabase
        .from('materials')
        .insert({
          organization_id: orgId,
          subject_id: subjectId,
          sub_subject_id: subSubjectId || null,
          title: String(title).trim(),
          description: description ? String(description).trim() : null,
          upload_date: uploadDate || new Date().toISOString().slice(0, 10),
          primary_file_path: primary?.path ?? null,
          primary_file_name: primary?.name ?? null,
          primary_file_mime: primary?.mime ?? null,
          primary_file_size_bytes: primary?.sizeBytes ?? null,
          attachments: uploadedAttachments,
          uploaded_by: req.user!.id,
        })
        .select('*')
        .single();

      if (error) throw new AppError(error.message, 400);

      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'upload_material',
        resourceType: 'material',
        resourceId: material.id,
        details: { title: material.title, fileCount: uploadedAttachments.length },
      });

      res.status(201).json({ material });
    } catch (err) {
      next(err);
    }
  }
);

// Replace / Update material
materialsRouter.patch(
  '/:materialId',
  requireStaffPermissionOrAdmin('manage_materials'),
  upload.array('files', 10),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const materialId = String(req.params.materialId);
      const supabase = getSupabaseAdmin();
      const files = (req.files as Express.Multer.File[]) ?? [];

      const patch: Record<string, unknown> = {};
      if (req.body.title) patch.title = String(req.body.title).trim();
      if (req.body.description !== undefined) patch.description = String(req.body.description).trim();
      if (req.body.subjectId) patch.subject_id = req.body.subjectId;
      if (req.body.subSubjectId !== undefined) patch.sub_subject_id = req.body.subSubjectId || null;

      if (files.length > 0) {
        const uploadedAttachments = [];
        for (const file of files) {
          const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storagePath = `${orgId}/materials/${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeName}`;
          const { error: uploadErr } = await supabase.storage
            .from('materials-private')
            .upload(storagePath, file.buffer, { contentType: file.mimetype });
          if (uploadErr) throw new AppError(uploadErr.message, 400);
          const kind = file.mimetype === 'application/pdf' ? 'pdf' : file.mimetype.startsWith('image/') ? 'image' : 'document';
          uploadedAttachments.push({ path: storagePath, name: file.originalname, mime: file.mimetype, sizeBytes: file.size, kind });
        }
        const primary = uploadedAttachments[0];
        patch.primary_file_path = primary.path;
        patch.primary_file_name = primary.name;
        patch.primary_file_mime = primary.mime;
        patch.primary_file_size_bytes = primary.sizeBytes;
        patch.attachments = uploadedAttachments;
      }

      const { data, error } = await supabase
        .from('materials')
        .update(patch)
        .eq('id', materialId)
        .eq('organization_id', orgId)
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.json({ material: data });
    } catch (err) {
      next(err);
    }
  }
);

// Assign material to college with multi-branch, multi-section, multi-year filters
materialsRouter.post(
  '/:materialId/assign',
  requireStaffPermissionOrAdmin('manage_materials'),
  validateBody(
    z.object({
      collegeId: z.string().uuid(),
      branchNames: z.array(z.string()).default([]),
      sectionNames: z.array(z.string()).default([]),
      passOutYears: z.array(z.coerce.number().int()).default([]),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const materialId = String(req.params.materialId);
      const supabase = getSupabaseAdmin();

      const { data: assignment, error } = await supabase
        .from('material_assignments')
        .upsert(
          {
            organization_id: orgId,
            material_id: materialId,
            college_id: req.body.collegeId,
            branch_names: req.body.branchNames,
            section_names: req.body.sectionNames,
            pass_out_years: req.body.passOutYears,
            assigned_by: req.user!.id,
          },
          { onConflict: 'material_id,college_id' }
        )
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);

      // Create announcement ticker item for students
      const { data: mat } = await supabase.from('materials').select('title').eq('id', materialId).single();
      await supabase.from('announcements').insert({
        organization_id: orgId,
        college_id: req.body.collegeId,
        title: 'New Study Material Uploaded',
        message: `${mat?.title ?? 'Study material'} is now available in your Materials Library.`,
        announcement_type: 'material_uploaded',
        target_route: '/student/materials',
        target_resource_id: materialId,
        created_by: req.user!.id,
      });

      res.json({ assignment });
    } catch (err) {
      next(err);
    }
  }
);

// Generate short-lived authorized signed download URL from private bucket
materialsRouter.get('/:materialId/download-url', async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const materialId = String(req.params.materialId);
    const requestedPath = req.query.path ? String(req.query.path) : undefined;
    const supabase = getSupabaseAdmin();

    const { data: material, error } = await supabase
      .from('materials')
      .select('*')
      .eq('id', materialId)
      .eq('organization_id', orgId)
      .eq('is_archived', false)
      .single();
    if (error || !material) throw new AppError('Material not found', 404);

    if (req.user?.role === 'student') {
      const { data: student } = await supabase.from('students').select('*').eq('user_id', req.user.id).single();
      if (!student) throw new AppError('Forbidden', 403);
      const { data: assignment } = await supabase
        .from('material_assignments')
        .select('*')
        .eq('material_id', materialId)
        .eq('college_id', student.college_id)
        .maybeSingle();

      if (!assignment) throw new AppError('You do not have access to this material', 403);
      const bOk = assignment.branch_names.length === 0 || assignment.branch_names.includes(student.branch_name);
      const sOk = assignment.section_names.length === 0 || assignment.section_names.includes(student.section_name);
      const yOk = assignment.pass_out_years.length === 0 || assignment.pass_out_years.includes(student.pass_out_year);
      if (!bOk || !sOk || !yOk) throw new AppError('You do not have access to this material', 403);
    }

    const attachments = (material.attachments as Array<{ path: string; name: string }>) ?? [];
    const targetPath = requestedPath && attachments.some((a) => a.path === requestedPath)
      ? requestedPath
      : material.primary_file_path;

    if (!targetPath) throw new AppError('No file attached to this material', 404);

    const { data: signed, error: signErr } = await supabase.storage
      .from('materials-private')
      .createSignedUrl(targetPath, 300);
    if (signErr || !signed) throw new AppError(signErr?.message || 'Unable to create download URL', 400);

    res.json({ signedUrl: signed.signedUrl, expiresInSeconds: 300 });
  } catch (err) {
    next(err);
  }
});

materialsRouter.delete(
  '/:materialId',
  requireStaffPermissionOrAdmin('manage_materials'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      await supabase
        .from('materials')
        .update({ is_archived: true })
        .eq('id', String(req.params.materialId))
        .eq('organization_id', orgId);
      res.json({ removed: true });
    } catch (err) {
      next(err);
    }
  }
);
