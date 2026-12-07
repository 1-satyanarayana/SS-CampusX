import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  ensureStaffCollegeAccess,
  requireAnyStaffPermissionOrAdmin,
  requireRole,
  requireStaffPermissionOrAdmin,
} from '../../backend/src/middleware/rbac.js';
import type { AuthenticatedRequest } from '../../backend/src/types/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function mockRes() {
  const res: Record<string, unknown> = { statusCode: 200, body: null };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: unknown) => {
    res.body = body;
    return res;
  };
  return res as unknown as Parameters<ReturnType<typeof requireRole>>[1] & { statusCode: number };
}

describe('RBAC & Staff Permission Enforcement', () => {
  it('blocks non-superhost from super_host route', () => {
    const req = { user: { id: 'u1', role: 'admin', organizationId: 'org1' } } as unknown as AuthenticatedRequest;
    const res = mockRes();
    const next = vi.fn();
    requireRole('super_host')(req, res, next);
    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('enforces granular staff permissions and allows admin', () => {
    const staffWithoutPerm = {
      user: {
        id: 's1',
        role: 'staff',
        organizationId: 'org1',
        staffPermissions: { create_exams: false, publish_exams: false },
      },
    } as unknown as AuthenticatedRequest;
    const res1 = mockRes();
    const next1 = vi.fn();
    requireStaffPermissionOrAdmin('create_exams')(staffWithoutPerm, res1, next1);
    expect(res1.statusCode).toBe(403);
    expect(next1).not.toHaveBeenCalled();

    const staffWithPerm = {
      user: {
        id: 's2',
        role: 'staff',
        organizationId: 'org1',
        staffPermissions: { create_exams: true },
      },
    } as unknown as AuthenticatedRequest;
    const res2 = mockRes();
    const next2 = vi.fn();
    requireAnyStaffPermissionOrAdmin('create_exams', 'edit_exams')(staffWithPerm, res2, next2);
    expect(next2).toHaveBeenCalled();
  });

  it('restricts staff access to assigned colleges only', () => {
    const req = {
      user: {
        id: 's1',
        role: 'staff',
        organizationId: 'org1',
        assignedCollegeIds: ['col-1'],
      },
    } as unknown as AuthenticatedRequest;
    expect(() => ensureStaffCollegeAccess(req, 'col-1')).not.toThrow();
    expect(() => ensureStaffCollegeAccess(req, 'col-2')).toThrow(/not assigned to this college/);
  });
});

describe('SQL Schema, RLS Coverage & Secret Hygiene Audit', () => {
  it('defines all required Supabase tables and enables RLS on every table', async () => {
    const migrationsDir = path.join(rootDir, 'database', 'migrations');
    const files = (await fs.readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    const allSql = (
      await Promise.all(files.map((f) => fs.readFile(path.join(migrationsDir, f), 'utf8')))
    ).join('\n');

    const requiredTables = [
      'organizations', 'organization_settings', 'subscription_plans', 'subscriptions',
      'payments', 'payment_orders', 'payment_webhook_events',
      'profiles', 'user_roles', 'staff_permissions', 'staff_assignments', 'audit_logs',
      'colleges', 'branches', 'sections', 'batches', 'students', 'student_import_jobs', 'student_import_errors',
      'subjects', 'sub_subjects', 'materials', 'material_assignments',
      'question_bank', 'question_options', 'assessments', 'assessment_sections', 'assessment_questions',
      'exam_assignments', 'exam_attempts', 'exam_attempt_sections', 'student_exam_answers',
      'exam_review_flags', 'exam_events', 'exam_submissions', 'assessment_results', 'manual_grading',
      'uploaded_results', 'result_import_jobs', 'result_import_errors',
      'announcements', 'notifications', 'leaderboard_settings',
      'background_jobs', 'idempotency_keys', 'system_settings',
    ];

    for (const tbl of requiredTables) {
      expect(allSql).toContain(`CREATE TABLE IF NOT EXISTS ${tbl}`);
    }

    const rlsSql = await fs.readFile(path.join(rootDir, 'database', 'policies', '001_rls_policies.sql'), 'utf8');
    for (const tbl of requiredTables) {
      expect(rlsSql).toContain(`'${tbl}'`);
    }
    expect(rlsSql).toContain('ENABLE ROW LEVEL SECURITY');
  });

  it('never exposes SUPABASE_SERVICE_ROLE_KEY or RAZORPAY_KEY_SECRET in frontend source', async () => {
    const frontendSrc = path.join(rootDir, 'frontend', 'src');
    async function walk(dir: string): Promise<string[]> {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const paths: string[] = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) paths.push(...(await walk(full)));
        else paths.push(full);
      }
      return paths;
    }

    const files = await walk(frontendSrc);
    for (const f of files) {
      const content = await fs.readFile(f, 'utf8');
      expect(content).not.toContain('SERVICE_ROLE_KEY');
      expect(content).not.toContain('RAZORPAY_KEY_SECRET');
      expect(content).not.toContain('RAZORPAY_WEBHOOK_SECRET');
    }
  });
});
