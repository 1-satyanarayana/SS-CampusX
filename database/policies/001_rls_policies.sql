-- 001_rls_policies.sql
-- Row Level Security enabled on EVERY exposed table
-- Strict organization isolation, college/staff scoping, and student self-only access

-- 1. Enable RLS on all tables
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'organizations', 'organization_settings', 'subscription_plans', 'subscriptions',
        'payment_orders', 'payments', 'subscription_events', 'payment_webhook_events',
        'profiles', 'user_roles', 'staff_profiles', 'staff_permissions', 'staff_assignments', 'audit_logs',
        'colleges', 'branches', 'sections', 'batches', 'students', 'student_import_jobs', 'student_import_errors',
        'subjects', 'sub_subjects', 'materials', 'material_assignments',
        'question_bank', 'question_options', 'assessments', 'assessment_sections', 'assessment_questions',
        'exam_assignments', 'exam_accommodations', 'exam_attempts', 'exam_attempt_sections',
        'student_exam_answers', 'exam_review_flags', 'exam_events', 'exam_submissions',
        'assessment_results', 'manual_grading',
        'uploaded_result_batches', 'uploaded_results', 'result_import_jobs', 'result_import_errors',
        'announcements', 'notifications', 'leaderboard_settings',
        'background_jobs', 'idempotency_keys', 'system_settings'
    ]
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    END LOOP;
END;
$$;

-- Helper: Drop and recreate policies safely
-- Organizations
DROP POLICY IF EXISTS org_select_policy ON organizations;
CREATE POLICY org_select_policy ON organizations FOR SELECT TO authenticated
USING (is_super_host() OR id = current_user_org_id());

DROP POLICY IF EXISTS org_superhost_manage ON organizations;
CREATE POLICY org_superhost_manage ON organizations FOR ALL TO authenticated
USING (is_super_host()) WITH CHECK (is_super_host());

-- Organization Settings
DROP POLICY IF EXISTS org_settings_select ON organization_settings;
CREATE POLICY org_settings_select ON organization_settings FOR SELECT TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id());

DROP POLICY IF EXISTS org_settings_admin_update ON organization_settings;
CREATE POLICY org_settings_admin_update ON organization_settings FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

-- Subscription Plans (readable by all authenticated users)
DROP POLICY IF EXISTS plans_read ON subscription_plans;
CREATE POLICY plans_read ON subscription_plans FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS plans_superhost ON subscription_plans;
CREATE POLICY plans_superhost ON subscription_plans FOR ALL TO authenticated
USING (is_super_host()) WITH CHECK (is_super_host());

-- Subscriptions, Payment Orders, Payments, Subscription Events
DROP POLICY IF EXISTS subs_org_read ON subscriptions;
CREATE POLICY subs_org_read ON subscriptions FOR SELECT TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS subs_superhost ON subscriptions;
CREATE POLICY subs_superhost ON subscriptions FOR ALL TO authenticated
USING (is_super_host()) WITH CHECK (is_super_host());

DROP POLICY IF EXISTS orders_org_read ON payment_orders;
CREATE POLICY orders_org_read ON payment_orders FOR SELECT TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS payments_org_read ON payments;
CREATE POLICY payments_org_read ON payments FOR SELECT TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS sub_events_org_read ON subscription_events;
CREATE POLICY sub_events_org_read ON subscription_events FOR SELECT TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS webhooks_superhost ON payment_webhook_events;
CREATE POLICY webhooks_superhost ON payment_webhook_events FOR SELECT TO authenticated
USING (is_super_host());

-- Profiles & Roles
DROP POLICY IF EXISTS profiles_self_or_org_admin ON profiles;
CREATE POLICY profiles_self_or_org_admin ON profiles FOR SELECT TO authenticated
USING (
    id = auth.uid()
    OR is_super_host()
    OR (organization_id = current_user_org_id() AND is_org_admin_or_staff(organization_id))
);

DROP POLICY IF EXISTS profiles_self_update ON profiles;
CREATE POLICY profiles_self_update ON profiles FOR UPDATE TO authenticated
USING (id = auth.uid() OR is_super_host())
WITH CHECK (id = auth.uid() OR is_super_host());

DROP POLICY IF EXISTS roles_read ON user_roles;
CREATE POLICY roles_read ON user_roles FOR SELECT TO authenticated
USING (user_id = auth.uid() OR is_super_host() OR has_org_role(organization_id, 'admin'));

-- Staff Tables
DROP POLICY IF EXISTS staff_profiles_org ON staff_profiles;
CREATE POLICY staff_profiles_org ON staff_profiles FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin') OR user_id = auth.uid())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS staff_permissions_org ON staff_permissions;
CREATE POLICY staff_permissions_org ON staff_permissions FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin') OR staff_user_id = auth.uid())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS staff_assignments_org ON staff_assignments;
CREATE POLICY staff_assignments_org ON staff_assignments FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin') OR staff_user_id = auth.uid())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

-- Audit logs (read-only to org admin and super host)
DROP POLICY IF EXISTS audit_logs_read ON audit_logs;
CREATE POLICY audit_logs_read ON audit_logs FOR SELECT TO authenticated
USING (is_super_host() OR (organization_id = current_user_org_id() AND has_org_role(organization_id, 'admin')));

-- Colleges, Branches, Sections, Batches
DROP POLICY IF EXISTS colleges_org_read ON colleges;
CREATE POLICY colleges_org_read ON colleges FOR SELECT TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id());

DROP POLICY IF EXISTS colleges_admin_write ON colleges;
CREATE POLICY colleges_admin_write ON colleges FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS branches_org ON branches;
CREATE POLICY branches_org ON branches FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS sections_org ON sections;
CREATE POLICY sections_org ON sections FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS batches_org ON batches;
CREATE POLICY batches_org ON batches FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

-- Students: students only see their own row; admin/assigned staff see org/college students
DROP POLICY IF EXISTS students_select ON students;
CREATE POLICY students_select ON students FOR SELECT TO authenticated
USING (
    is_super_host()
    OR user_id = auth.uid()
    OR has_org_role(organization_id, 'admin')
    OR (
        has_org_role(organization_id, 'staff')
        AND EXISTS (
            SELECT 1 FROM staff_assignments sa
            WHERE sa.staff_user_id = auth.uid() AND sa.college_id = students.college_id
        )
    )
);

DROP POLICY IF EXISTS students_admin_write ON students;
CREATE POLICY students_admin_write ON students FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS student_imports_admin ON student_import_jobs;
CREATE POLICY student_imports_admin ON student_import_jobs FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS student_import_errors_admin ON student_import_errors;
CREATE POLICY student_import_errors_admin ON student_import_errors FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

-- Subjects & Materials
DROP POLICY IF EXISTS subjects_org_read ON subjects;
CREATE POLICY subjects_org_read ON subjects FOR SELECT TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id());

DROP POLICY IF EXISTS subjects_admin_write ON subjects;
CREATE POLICY subjects_admin_write ON subjects FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS sub_subjects_org_read ON sub_subjects;
CREATE POLICY sub_subjects_org_read ON sub_subjects FOR SELECT TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id());

DROP POLICY IF EXISTS sub_subjects_admin_write ON sub_subjects;
CREATE POLICY sub_subjects_admin_write ON sub_subjects FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

-- Materials: Admin/Staff in org can read/manage per permission; Students can only read assigned materials
DROP POLICY IF EXISTS materials_select ON materials;
CREATE POLICY materials_select ON materials FOR SELECT TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (
        SELECT 1
        FROM students s
        JOIN material_assignments ma ON ma.material_id = materials.id AND ma.college_id = s.college_id
        WHERE s.user_id = auth.uid()
          AND s.organization_id = materials.organization_id
          AND s.is_archived = FALSE
          AND (cardinality(ma.branch_names) = 0 OR s.branch_name = ANY(ma.branch_names))
          AND (cardinality(ma.section_names) = 0 OR s.section_name = ANY(ma.section_names))
          AND (cardinality(ma.pass_out_years) = 0 OR s.pass_out_year = ANY(ma.pass_out_years))
    )
);

DROP POLICY IF EXISTS materials_write ON materials;
CREATE POLICY materials_write ON materials FOR ALL TO authenticated
USING (
    is_super_host()
    OR has_org_role(organization_id, 'admin')
    OR EXISTS (SELECT 1 FROM staff_permissions sp WHERE sp.staff_user_id = auth.uid() AND sp.organization_id = materials.organization_id AND sp.manage_materials = TRUE)
)
WITH CHECK (
    is_super_host()
    OR has_org_role(organization_id, 'admin')
    OR EXISTS (SELECT 1 FROM staff_permissions sp WHERE sp.staff_user_id = auth.uid() AND sp.organization_id = materials.organization_id AND sp.manage_materials = TRUE)
);

DROP POLICY IF EXISTS material_assignments_policy ON material_assignments;
CREATE POLICY material_assignments_policy ON material_assignments FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

-- Assessments & Questions
DROP POLICY IF EXISTS question_bank_policy ON question_bank;
CREATE POLICY question_bank_policy ON question_bank FOR ALL TO authenticated
USING (is_super_host() OR is_org_admin_or_staff(organization_id))
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

DROP POLICY IF EXISTS question_options_policy ON question_options;
CREATE POLICY question_options_policy ON question_options FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

DROP POLICY IF EXISTS assessments_select ON assessments;
CREATE POLICY assessments_select ON assessments FOR SELECT TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR (
        status = 'published'
        AND EXISTS (
            SELECT 1
            FROM students s
            JOIN exam_assignments ea ON ea.assessment_id = assessments.id AND ea.college_id = s.college_id
            WHERE s.user_id = auth.uid()
              AND s.organization_id = assessments.organization_id
              AND s.is_archived = FALSE
              AND (cardinality(ea.branch_names) = 0 OR s.branch_name = ANY(ea.branch_names))
              AND (cardinality(ea.section_names) = 0 OR s.section_name = ANY(ea.section_names))
              AND (cardinality(ea.pass_out_years) = 0 OR s.pass_out_year = ANY(ea.pass_out_years))
              AND (cardinality(ea.student_ids) = 0 OR s.id = ANY(ea.student_ids))
        )
    )
);

DROP POLICY IF EXISTS assessments_write ON assessments;
CREATE POLICY assessments_write ON assessments FOR ALL TO authenticated
USING (is_super_host() OR is_org_admin_or_staff(organization_id))
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

DROP POLICY IF EXISTS assessment_sections_policy ON assessment_sections;
CREATE POLICY assessment_sections_policy ON assessment_sections FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

DROP POLICY IF EXISTS assessment_questions_policy ON assessment_questions;
CREATE POLICY assessment_questions_policy ON assessment_questions FOR ALL TO authenticated
USING (is_super_host() OR is_org_admin_or_staff(organization_id))
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

DROP POLICY IF EXISTS exam_assignments_policy ON exam_assignments;
CREATE POLICY exam_assignments_policy ON exam_assignments FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

DROP POLICY IF EXISTS exam_accommodations_policy ON exam_accommodations;
CREATE POLICY exam_accommodations_policy ON exam_accommodations FOR ALL TO authenticated
USING (is_super_host() OR is_org_admin_or_staff(organization_id) OR EXISTS (SELECT 1 FROM students s WHERE s.id = exam_accommodations.student_id AND s.user_id = auth.uid()))
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

-- Exam Attempts, Answers, Flags, Events, Submissions
DROP POLICY IF EXISTS exam_attempts_policy ON exam_attempts;
CREATE POLICY exam_attempts_policy ON exam_attempts FOR ALL TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = exam_attempts.student_id AND s.user_id = auth.uid())
)
WITH CHECK (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = exam_attempts.student_id AND s.user_id = auth.uid())
);

DROP POLICY IF EXISTS exam_attempt_sections_policy ON exam_attempt_sections;
CREATE POLICY exam_attempt_sections_policy ON exam_attempt_sections FOR ALL TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM exam_attempts ea JOIN students s ON s.id = ea.student_id WHERE ea.id = exam_attempt_sections.attempt_id AND s.user_id = auth.uid())
)
WITH CHECK (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM exam_attempts ea JOIN students s ON s.id = ea.student_id WHERE ea.id = exam_attempt_sections.attempt_id AND s.user_id = auth.uid())
);

DROP POLICY IF EXISTS student_answers_policy ON student_exam_answers;
CREATE POLICY student_answers_policy ON student_exam_answers FOR ALL TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = student_exam_answers.student_id AND s.user_id = auth.uid())
)
WITH CHECK (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = student_exam_answers.student_id AND s.user_id = auth.uid())
);

DROP POLICY IF EXISTS review_flags_policy ON exam_review_flags;
CREATE POLICY review_flags_policy ON exam_review_flags FOR ALL TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM exam_attempts ea JOIN students s ON s.id = ea.student_id WHERE ea.id = exam_review_flags.attempt_id AND s.user_id = auth.uid())
)
WITH CHECK (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM exam_attempts ea JOIN students s ON s.id = ea.student_id WHERE ea.id = exam_review_flags.attempt_id AND s.user_id = auth.uid())
);

DROP POLICY IF EXISTS exam_events_policy ON exam_events;
CREATE POLICY exam_events_policy ON exam_events FOR ALL TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = exam_events.student_id AND s.user_id = auth.uid())
)
WITH CHECK (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = exam_events.student_id AND s.user_id = auth.uid())
);

DROP POLICY IF EXISTS exam_submissions_policy ON exam_submissions;
CREATE POLICY exam_submissions_policy ON exam_submissions FOR ALL TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = exam_submissions.student_id AND s.user_id = auth.uid())
)
WITH CHECK (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = exam_submissions.student_id AND s.user_id = auth.uid())
);

-- Assessment Results & Manual Grading
DROP POLICY IF EXISTS assessment_results_policy ON assessment_results;
CREATE POLICY assessment_results_policy ON assessment_results FOR SELECT TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR (published_to_student = TRUE AND EXISTS (SELECT 1 FROM students s WHERE s.id = assessment_results.student_id AND s.user_id = auth.uid()))
);

DROP POLICY IF EXISTS manual_grading_policy ON manual_grading;
CREATE POLICY manual_grading_policy ON manual_grading FOR ALL TO authenticated
USING (is_super_host() OR is_org_admin_or_staff(organization_id))
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

-- Uploaded Results
DROP POLICY IF EXISTS uploaded_batches_policy ON uploaded_result_batches;
CREATE POLICY uploaded_batches_policy ON uploaded_result_batches FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS uploaded_results_select ON uploaded_results;
CREATE POLICY uploaded_results_select ON uploaded_results FOR SELECT TO authenticated
USING (
    is_super_host()
    OR is_org_admin_or_staff(organization_id)
    OR EXISTS (SELECT 1 FROM students s WHERE s.id = uploaded_results.student_id AND s.user_id = auth.uid())
);

DROP POLICY IF EXISTS uploaded_results_write ON uploaded_results;
CREATE POLICY uploaded_results_write ON uploaded_results FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS result_import_jobs_policy ON result_import_jobs;
CREATE POLICY result_import_jobs_policy ON result_import_jobs FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS result_import_errors_policy ON result_import_errors;
CREATE POLICY result_import_errors_policy ON result_import_errors FOR ALL TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'))
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

-- Announcements, Notifications, Leaderboard Settings
DROP POLICY IF EXISTS announcements_policy ON announcements;
CREATE POLICY announcements_policy ON announcements FOR SELECT TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id());

DROP POLICY IF EXISTS announcements_write ON announcements;
CREATE POLICY announcements_write ON announcements FOR ALL TO authenticated
USING (is_super_host() OR is_org_admin_or_staff(organization_id))
WITH CHECK (is_super_host() OR is_org_admin_or_staff(organization_id));

DROP POLICY IF EXISTS notifications_policy ON notifications;
CREATE POLICY notifications_policy ON notifications FOR ALL TO authenticated
USING (user_id = auth.uid() OR is_super_host())
WITH CHECK (user_id = auth.uid() OR is_super_host());

DROP POLICY IF EXISTS leaderboard_settings_policy ON leaderboard_settings;
CREATE POLICY leaderboard_settings_policy ON leaderboard_settings FOR ALL TO authenticated
USING (is_super_host() OR organization_id = current_user_org_id())
WITH CHECK (is_super_host() OR has_org_role(organization_id, 'admin'));

-- Infrastructure tables: Super Host & server service_role only
DROP POLICY IF EXISTS background_jobs_policy ON background_jobs;
CREATE POLICY background_jobs_policy ON background_jobs FOR SELECT TO authenticated
USING (is_super_host() OR has_org_role(organization_id, 'admin'));

DROP POLICY IF EXISTS idempotency_keys_policy ON idempotency_keys;
CREATE POLICY idempotency_keys_policy ON idempotency_keys FOR SELECT TO authenticated
USING (actor_id = auth.uid() OR is_super_host());

DROP POLICY IF EXISTS system_settings_policy ON system_settings;
CREATE POLICY system_settings_policy ON system_settings FOR ALL TO authenticated
USING (is_super_host()) WITH CHECK (is_super_host());
