-- 003_users_roles_and_staff_permissions.sql
-- Profiles, User Roles, Staff Permissions, Staff Assignments, Audit Logs

CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT,
    user_identifier TEXT,
    avatar_url TEXT,
    status account_status NOT NULL DEFAULT 'active',
    must_reset_password BOOLEAN NOT NULL DEFAULT FALSE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    role app_role NOT NULL,
    assigned_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, role, organization_id)
);

CREATE TABLE IF NOT EXISTS staff_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    staff_user_id TEXT NOT NULL,
    assigned_role_title TEXT NOT NULL DEFAULT 'Instructor',
    status account_status NOT NULL DEFAULT 'active',
    created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, staff_user_id)
);

CREATE TABLE IF NOT EXISTS staff_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_user_id UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    -- Examination Permissions
    create_exams BOOLEAN NOT NULL DEFAULT FALSE,
    edit_exams BOOLEAN NOT NULL DEFAULT FALSE,
    delete_exams BOOLEAN NOT NULL DEFAULT FALSE,
    publish_exams BOOLEAN NOT NULL DEFAULT FALSE,
    unpublish_exams BOOLEAN NOT NULL DEFAULT FALSE,
    assign_exams BOOLEAN NOT NULL DEFAULT FALSE,
    set_exam_dates BOOLEAN NOT NULL DEFAULT FALSE,
    set_time_limits BOOLEAN NOT NULL DEFAULT FALSE,
    set_attempt_limits BOOLEAN NOT NULL DEFAULT FALSE,
    manage_questions BOOLEAN NOT NULL DEFAULT FALSE,
    manage_answer_keys BOOLEAN NOT NULL DEFAULT FALSE,
    set_grading_rules BOOLEAN NOT NULL DEFAULT FALSE,
    set_pass_marks BOOLEAN NOT NULL DEFAULT FALSE,
    view_submissions BOOLEAN NOT NULL DEFAULT FALSE,
    grade_exams BOOLEAN NOT NULL DEFAULT FALSE,
    regrade_exams BOOLEAN NOT NULL DEFAULT FALSE,
    view_results BOOLEAN NOT NULL DEFAULT FALSE,
    export_results BOOLEAN NOT NULL DEFAULT FALSE,
    grant_extra_time BOOLEAN NOT NULL DEFAULT FALSE,
    grant_additional_attempts BOOLEAN NOT NULL DEFAULT FALSE,
    override_exam_settings BOOLEAN NOT NULL DEFAULT FALSE,
    manage_accommodations BOOLEAN NOT NULL DEFAULT FALSE,
    archive_exams BOOLEAN NOT NULL DEFAULT FALSE,
    -- Settings Permissions
    manage_exam_settings BOOLEAN NOT NULL DEFAULT FALSE,
    change_lms_logo BOOLEAN NOT NULL DEFAULT FALSE,
    manage_exam_tabs BOOLEAN NOT NULL DEFAULT FALSE,
    toggle_open_new_tab BOOLEAN NOT NULL DEFAULT FALSE,
    toggle_auto_submit BOOLEAN NOT NULL DEFAULT FALSE,
    configure_auto_submit_rules BOOLEAN NOT NULL DEFAULT FALSE,
    manage_attempts BOOLEAN NOT NULL DEFAULT FALSE,
    manage_exam_access BOOLEAN NOT NULL DEFAULT FALSE,
    -- Materials & Student View
    manage_materials BOOLEAN NOT NULL DEFAULT FALSE,
    view_students BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    college_id UUID NOT NULL, -- FK added after colleges table is created in 004
    branch_id UUID,          -- FK added in 004
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (staff_user_id, college_id, branch_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    actor_role app_role,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    ip_address TEXT,
    user_agent TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
