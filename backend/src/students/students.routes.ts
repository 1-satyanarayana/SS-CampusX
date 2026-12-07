import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import {
  ensureStaffCollegeAccess,
  requireAnyStaffPermissionOrAdmin,
  requireRole,
  resolveOrganizationId,
} from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { getPagination } from '../utils/pagination.js';
import { buildExcelBuffer } from '../utils/excel.js';
import { recordAuditLog } from '../utils/audit.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthenticatedRequest } from '../types/index.js';
import {
  commitStudentImportBatch,
  createSingleStudent,
  generateStudentTemplateExcel,
  issueOneTimeCredentialReset,
  previewStudentExcelImport,
} from './students.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export const studentsRouter = Router();
studentsRouter.use(authenticateJWT);

// Download Excel template
studentsRouter.get('/template', requireRole('admin', 'staff', 'super_host'), (_req, res) => {
  const buf = generateStudentTemplateExcel();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="student_upload_template.xlsx"');
  res.send(buf);
});

// List students in a college with search & filters
studentsRouter.get(
  '/college/:collegeId',
  requireAnyStaffPermissionOrAdmin('view_students', 'assign_exams', 'view_results'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      ensureStaffCollegeAccess(req, collegeId);
      const supabase = getSupabaseAdmin();
      const { from, to, page, pageSize } = getPagination(req, 200);

      let query = supabase
        .from('students')
        .select('*', { count: 'exact' })
        .eq('organization_id', orgId)
        .eq('college_id', collegeId)
        .eq('is_archived', false)
        .order('roll_number', { ascending: true })
        .range(from, to);

      if (req.query.branch) query = query.eq('branch_name', String(req.query.branch));
      if (req.query.section) query = query.eq('section_name', String(req.query.section));
      if (req.query.year) query = query.eq('pass_out_year', Number(req.query.year));
      if (req.query.search) {
        const s = String(req.query.search);
        query = query.or(`roll_number.ilike.%${s}%,student_name.ilike.%${s}%,login_user_id.ilike.%${s}%`);
      }

      const { data, count, error } = await query;
      if (error) throw new AppError(error.message, 400);

      res.json({
        students: data ?? [],
        pagination: { page, pageSize, total: count ?? 0 },
      });
    } catch (err) {
      next(err);
    }
  }
);

const createStudentSchema = z.object({
  rollNumber: z.string().min(1).max(60),
  studentName: z.string().min(2).max(150),
  branch: z.string().min(1).max(100),
  section: z.string().min(1).max(50),
  passOutYear: z.coerce.number().int().min(2000).max(2100),
  userId: z.string().min(2).max(100),
  password: z.string().min(6).max(128),
});

studentsRouter.post(
  '/college/:collegeId',
  requireRole('admin', 'super_host'),
  validateBody(createStudentSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      const student = await createSingleStudent({
        organizationId: orgId,
        collegeId,
        ...req.body,
        actorId: req.user!.id,
      });
      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'create_student',
        resourceType: 'student',
        resourceId: student.id,
        details: { collegeId, rollNumber: student.roll_number },
      });
      res.status(201).json({ student });
    } catch (err) {
      next(err);
    }
  }
);

// Preview Excel Upload
studentsRouter.post(
  '/college/:collegeId/import/preview',
  requireRole('admin', 'super_host'),
  upload.single('file'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.file) throw new AppError('Excel file is required', 400);
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      const preview = await previewStudentExcelImport(orgId, collegeId, req.file.buffer);
      res.json(preview);
    } catch (err) {
      next(err);
    }
  }
);

const commitImportSchema = z.object({
  fileName: z.string().min(1),
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int(),
        rollNumber: z.string().min(1),
        studentName: z.string().min(1),
        branch: z.string().min(1),
        section: z.string().min(1),
        passOutYear: z.coerce.number().int().min(2000).max(2100),
        userId: z.string().min(1),
        password: z.string().min(6),
      })
    )
    .min(1)
    .max(5000),
});

studentsRouter.post(
  '/college/:collegeId/import/commit',
  requireRole('admin', 'super_host'),
  validateBody(commitImportSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      const result = await commitStudentImportBatch({
        organizationId: orgId,
        collegeId,
        fileName: req.body.fileName,
        rows: req.body.rows,
        actorId: req.user!.id,
      });
      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'bulk_import_students',
        resourceType: 'student_import_job',
        resourceId: result.jobId,
        details: { importedRows: result.importedRows, failedRows: result.failedRows },
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// Download failed-row report
studentsRouter.get(
  '/imports/:jobId/failed-report',
  requireRole('admin', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { data: errors, error } = await supabase
        .from('student_import_errors')
        .select('*')
        .eq('job_id', String(req.params.jobId))
        .eq('organization_id', orgId)
        .order('row_number', { ascending: true });
      if (error) throw new AppError(error.message, 400);

      const rows = (errors ?? []).map((e) => ({
        'Row Number': e.row_number,
        'Roll Number': e.roll_number ?? '',
        'User ID': e.login_user_id ?? '',
        Error: e.error_message,
      }));
      const buf = buildExcelBuffer(rows, 'Failed_Rows');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="failed_rows_${req.params.jobId}.xlsx"`);
      res.send(buf);
    } catch (err) {
      next(err);
    }
  }
);

// College-wise Excel export (NEVER exports passwords!)
studentsRouter.get(
  '/college/:collegeId/export',
  requireAnyStaffPermissionOrAdmin('view_students', 'export_results'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      ensureStaffCollegeAccess(req, collegeId);
      const supabase = getSupabaseAdmin();

      const { data: students, error } = await supabase
        .from('students')
        .select('roll_number, student_name, branch_name, section_name, pass_out_year, login_user_id, status')
        .eq('organization_id', orgId)
        .eq('college_id', collegeId)
        .eq('is_archived', false)
        .order('roll_number', { ascending: true });

      if (error) throw new AppError(error.message, 400);

      const excelRows = (students ?? []).map((s) => ({
        'Roll Number': s.roll_number,
        Name: s.student_name,
        Branch: s.branch_name,
        Section: s.section_name,
        'Pass-out Year': s.pass_out_year,
        'User ID': s.login_user_id,
        Status: s.status,
      }));

      const buf = buildExcelBuffer(excelRows, 'College_Students');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="college_students_${collegeId}.xlsx"`);
      res.send(buf);
    } catch (err) {
      next(err);
    }
  }
);

studentsRouter.patch(
  '/:studentId',
  requireRole('admin', 'super_host'),
  validateBody(
    z.object({
      studentName: z.string().min(2).max(150).optional(),
      branchName: z.string().min(1).max(100).optional(),
      sectionName: z.string().min(1).max(50).optional(),
      passOutYear: z.coerce.number().int().min(2000).max(2100).optional(),
      status: z.enum(['active', 'suspended']).optional(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const studentId = String(req.params.studentId);
      const supabase = getSupabaseAdmin();

      const patch: Record<string, unknown> = {};
      if (req.body.studentName) patch.student_name = req.body.studentName.trim();
      if (req.body.branchName) patch.branch_name = req.body.branchName.trim();
      if (req.body.sectionName) patch.section_name = req.body.sectionName.trim();
      if (req.body.passOutYear) patch.pass_out_year = req.body.passOutYear;
      if (req.body.status) patch.status = req.body.status;

      const { data, error } = await supabase
        .from('students')
        .update(patch)
        .eq('id', studentId)
        .eq('organization_id', orgId)
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.json({ student: data });
    } catch (err) {
      next(err);
    }
  }
);

studentsRouter.post(
  '/:studentId/reset-password',
  requireRole('admin', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const result = await issueOneTimeCredentialReset(String(req.params.studentId), orgId);
      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'reset_student_password',
        resourceType: 'student',
        resourceId: String(req.params.studentId),
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

studentsRouter.delete(
  '/:studentId',
  requireRole('admin', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const studentId = String(req.params.studentId);

      const { data: student, error } = await supabase
        .from('students')
        .update({ is_archived: true, status: 'archived', archived_at: new Date().toISOString() })
        .eq('id', studentId)
        .eq('organization_id', orgId)
        .select('user_id')
        .single();
      if (error) throw new AppError(error.message, 400);

      if (student?.user_id) {
        await supabase.from('profiles').update({ status: 'archived' }).eq('id', student.user_id);
      }
      res.json({ archived: true });
    } catch (err) {
      next(err);
    }
  }
);
