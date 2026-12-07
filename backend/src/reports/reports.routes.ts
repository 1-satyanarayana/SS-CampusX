import { Router } from 'express';
import { authenticateJWT } from '../middleware/auth.js';
import { requireAnyStaffPermissionOrAdmin, requireRole, resolveOrganizationId } from '../middleware/rbac.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { buildExcelBuffer } from '../utils/excel.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthenticatedRequest } from '../types/index.js';

export const reportsRouter = Router();
reportsRouter.use(authenticateJWT);

reportsRouter.get(
  '/audit-logs',
  requireRole('admin', 'super_host'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      let query = supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (req.user!.role !== 'super_host') {
        const orgId = resolveOrganizationId(req);
        query = query.eq('organization_id', orgId);
      }

      const { data, error } = await query;
      if (error) throw new AppError(error.message, 400);
      res.json({ logs: data ?? [] });
    } catch (err) {
      next(err);
    }
  }
);

reportsRouter.get(
  '/organization-summary.xlsx',
  requireAnyStaffPermissionOrAdmin('export_results', 'view_results'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();

      const { data: colleges } = await supabase
        .from('colleges')
        .select('id, name, course')
        .eq('organization_id', orgId)
        .eq('is_archived', false);

      const summaryRows = [];
      for (const col of colleges ?? []) {
        const [{ count: studentCount }, { data: results }] = await Promise.all([
          supabase.from('students').select('id', { count: 'exact', head: true }).eq('college_id', col.id).eq('is_archived', false),
          supabase.from('assessment_results').select('percentage, passed').eq('college_id', col.id),
        ]);
        const avgPct =
          results && results.length > 0
            ? (results.reduce((a, b) => a + Number(b.percentage), 0) / results.length).toFixed(2)
            : '0.00';
        const passRate =
          results && results.length > 0
            ? ((results.filter((r) => r.passed).length / results.length) * 100).toFixed(2)
            : '0.00';

        summaryRows.push({
          College: col.name,
          Course: col.course,
          'Total Students': studentCount ?? 0,
          'Evaluated Attempts': results?.length ?? 0,
          'Average Percentage': `${avgPct}%`,
          'Pass Rate': `${passRate}%`,
        });
      }

      const buf = buildExcelBuffer(summaryRows, 'Organization_Summary');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="organization_summary.xlsx"');
      res.send(buf);
    } catch (err) {
      next(err);
    }
  }
);
