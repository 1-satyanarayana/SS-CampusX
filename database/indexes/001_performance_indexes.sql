-- 001_performance_indexes.sql
-- Composite & partial indexes engineered for 10,000+ concurrent student exam traffic

-- Organizations & Billing
CREATE INDEX IF NOT EXISTS idx_subscriptions_org_status_expiry ON subscriptions (organization_id, status, expiry_date DESC);
CREATE INDEX IF NOT EXISTS idx_payment_orders_org_status ON payment_orders (organization_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_org_status_paid ON payments (organization_id, status, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_razorpay_order ON payments (razorpay_order_id);

-- Users & Staff
CREATE INDEX IF NOT EXISTS idx_profiles_org_status ON profiles (organization_id, status);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_org_role ON user_roles (user_id, organization_id, role);
CREATE INDEX IF NOT EXISTS idx_staff_assignments_staff_college ON staff_assignments (staff_user_id, college_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created ON audit_logs (organization_id, created_at DESC);

-- Colleges & Students
CREATE INDEX IF NOT EXISTS idx_colleges_org_archived ON colleges (organization_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_students_org_college_active ON students (organization_id, college_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_students_eligibility ON students (college_id, branch_name, section_name, pass_out_year) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_students_user_id ON students (user_id);
CREATE INDEX IF NOT EXISTS idx_student_import_errors_job ON student_import_errors (job_id, row_number);

-- Materials
CREATE INDEX IF NOT EXISTS idx_materials_org_subject ON materials (organization_id, subject_id, sub_subject_id) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_material_assignments_college ON material_assignments (college_id, material_id);
CREATE INDEX IF NOT EXISTS idx_material_assignments_gin_branches ON material_assignments USING GIN (branch_names);
CREATE INDEX IF NOT EXISTS idx_material_assignments_gin_sections ON material_assignments USING GIN (section_names);
CREATE INDEX IF NOT EXISTS idx_material_assignments_gin_years ON material_assignments USING GIN (pass_out_years);

-- Assessments & High-Concurrency Exam Engine
CREATE INDEX IF NOT EXISTS idx_question_bank_org_kind ON question_bank (organization_id, assessment_kind, subject_id);
CREATE INDEX IF NOT EXISTS idx_assessments_org_status_window ON assessments (organization_id, assessment_kind, status, opening_at, closing_at);
CREATE INDEX IF NOT EXISTS idx_assessment_sections_exam ON assessment_sections (assessment_id, section_number);
CREATE INDEX IF NOT EXISTS idx_assessment_questions_section ON assessment_questions (section_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_exam_assignments_college_exam ON exam_assignments (college_id, assessment_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_exam ON exam_attempts (student_id, assessment_id, attempt_number DESC);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_active_deadline ON exam_attempts (status, server_deadline_at) WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS idx_exam_attempt_sections_attempt ON exam_attempt_sections (attempt_id, section_number);
CREATE INDEX IF NOT EXISTS idx_student_exam_answers_attempt_q ON student_exam_answers (attempt_id, assessment_question_id);
CREATE INDEX IF NOT EXISTS idx_student_exam_answers_student ON student_exam_answers (student_id, attempt_id);
CREATE INDEX IF NOT EXISTS idx_exam_events_attempt ON exam_events (attempt_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_assessment_results_org_college_exam ON assessment_results (organization_id, college_id, assessment_id, percentage DESC);
CREATE INDEX IF NOT EXISTS idx_assessment_results_student ON assessment_results (student_id, evaluated_at DESC);
CREATE INDEX IF NOT EXISTS idx_manual_grading_pending ON manual_grading (organization_id, status) WHERE status = 'manual_pending';

-- Uploaded Results & Notifications
CREATE INDEX IF NOT EXISTS idx_uploaded_results_college_subject ON uploaded_results (college_id, subject_name, exam_date DESC) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_uploaded_results_student ON uploaded_results (student_id, exam_date DESC) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_announcements_org_active ON announcements (organization_id, is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_idempotency_expires ON idempotency_keys (expires_at);
