import type { Request } from 'express';

export type AppRole = 'super_host' | 'admin' | 'staff' | 'student';

export type StaffPermissionKey =
  | 'create_exams'
  | 'edit_exams'
  | 'delete_exams'
  | 'publish_exams'
  | 'unpublish_exams'
  | 'assign_exams'
  | 'set_exam_dates'
  | 'set_time_limits'
  | 'set_attempt_limits'
  | 'manage_questions'
  | 'manage_answer_keys'
  | 'set_grading_rules'
  | 'set_pass_marks'
  | 'view_submissions'
  | 'grade_exams'
  | 'regrade_exams'
  | 'view_results'
  | 'export_results'
  | 'grant_extra_time'
  | 'grant_additional_attempts'
  | 'override_exam_settings'
  | 'manage_accommodations'
  | 'archive_exams'
  | 'manage_exam_settings'
  | 'change_lms_logo'
  | 'manage_exam_tabs'
  | 'toggle_open_new_tab'
  | 'toggle_auto_submit'
  | 'configure_auto_submit_rules'
  | 'manage_attempts'
  | 'manage_exam_access'
  | 'manage_materials'
  | 'view_students';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: AppRole;
  organizationId: string | null;
  studentId?: string | null;
  collegeId?: string | null;
  staffPermissions?: Record<StaffPermissionKey, boolean>;
  assignedCollegeIds?: string[];
  accessToken: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  rawBody?: Buffer;
}
