-- 006_assessments_and_exam_engine.sql
-- Question Bank, Options, Assessments (General & Technical), Sections (1-10),
-- Exam Assignments, Attempts, Section State, Answers, Flags, Events, Submissions, Results, Manual Grading

CREATE TABLE IF NOT EXISTS question_bank (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL,
    sub_subject_id UUID REFERENCES sub_subjects(id) ON DELETE SET NULL,
    assessment_kind assessment_kind NOT NULL DEFAULT 'general',
    general_type general_question_type,
    technical_type technical_question_type,
    question_text TEXT NOT NULL,
    question_image_url TEXT,
    formula_latex TEXT,
    marks NUMERIC(8,2) NOT NULL DEFAULT 1 CHECK (marks >= 0),
    negative_marks NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (negative_marks >= 0),
    individual_timer_seconds INTEGER CHECK (individual_timer_seconds IS NULL OR individual_timer_seconds > 0),
    explanation TEXT,
    correct_answer JSONB NOT NULL DEFAULT '{}'::jsonb,
    requires_manual_grading BOOLEAN NOT NULL DEFAULT FALSE,
    -- Technical code / SQL / CLI / diagram configuration
    programming_language TEXT CHECK (programming_language IS NULL OR programming_language IN ('python', 'java', 'c', 'cpp', 'javascript', 'sql', 'bash', 'yaml', 'json')),
    starter_code TEXT,
    sample_test_cases JSONB NOT NULL DEFAULT '[]'::jsonb,
    hidden_test_cases JSONB NOT NULL DEFAULT '[]'::jsonb,
    execution_timeout_ms INTEGER NOT NULL DEFAULT 3000 CHECK (execution_timeout_ms BETWEEN 500 AND 15000),
    max_submission_bytes INTEGER NOT NULL DEFAULT 65536 CHECK (max_submission_bytes BETWEEN 1024 AND 524288),
    diagram_labels JSONB NOT NULL DEFAULT '[]'::jsonb,
    tags TEXT[] NOT NULL DEFAULT '{}',
    is_bank_item BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
        (assessment_kind = 'general' AND general_type IS NOT NULL) OR
        (assessment_kind = 'technical' AND technical_type IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS question_options (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    question_id UUID NOT NULL REFERENCES question_bank(id) ON DELETE CASCADE,
    option_key TEXT NOT NULL,
    option_text TEXT NOT NULL,
    option_image_url TEXT,
    formula_latex TEXT,
    is_correct BOOLEAN NOT NULL DEFAULT FALSE,
    match_pair_text TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE (question_id, option_key)
);

CREATE TABLE IF NOT EXISTS assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    assessment_kind assessment_kind NOT NULL DEFAULT 'general',
    title TEXT NOT NULL,
    subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL,
    subject_name TEXT NOT NULL,
    topic TEXT,
    description TEXT,
    instructions TEXT,
    exam_date DATE,
    opening_at TIMESTAMPTZ NOT NULL,
    closing_at TIMESTAMPTZ NOT NULL,
    total_duration_minutes INTEGER NOT NULL CHECK (total_duration_minutes > 0),
    total_marks NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (total_marks >= 0),
    pass_marks NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (pass_marks >= 0),
    negative_marking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    negative_marks_per_question NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (negative_marks_per_question >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts >= 1),
    random_questions BOOLEAN NOT NULL DEFAULT FALSE,
    shuffle_questions BOOLEAN NOT NULL DEFAULT FALSE,
    shuffle_options BOOLEAN NOT NULL DEFAULT FALSE,
    auto_submit BOOLEAN NOT NULL DEFAULT TRUE,
    allow_review_after_submit BOOLEAN NOT NULL DEFAULT FALSE,
    show_correct_answers_after_submit BOOLEAN NOT NULL DEFAULT FALSE,
    open_in_new_tab BOOLEAN NOT NULL DEFAULT FALSE,
    status assessment_status NOT NULL DEFAULT 'draft',
    created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (closing_at > opening_at)
);

CREATE TABLE IF NOT EXISTS assessment_sections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    section_number INTEGER NOT NULL CHECK (section_number BETWEEN 1 AND 10),
    section_name TEXT NOT NULL,
    section_topic TEXT,
    instructions TEXT,
    question_count INTEGER NOT NULL DEFAULT 0 CHECK (question_count >= 0),
    section_marks NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (section_marks >= 0),
    section_negative_marks NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (section_negative_marks >= 0),
    section_timer_minutes INTEGER CHECK (section_timer_minutes IS NULL OR section_timer_minutes > 0),
    has_optional_timer BOOLEAN NOT NULL DEFAULT FALSE,
    allow_question_navigation BOOLEAN NOT NULL DEFAULT TRUE,
    allow_question_review BOOLEAN NOT NULL DEFAULT TRUE,
    auto_switch_to_next BOOLEAN NOT NULL DEFAULT TRUE,
    prevent_return_to_completed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (assessment_id, section_number)
);

CREATE TABLE IF NOT EXISTS assessment_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    section_id UUID NOT NULL REFERENCES assessment_sections(id) ON DELETE CASCADE,
    question_id UUID NOT NULL REFERENCES question_bank(id) ON DELETE RESTRICT,
    sort_order INTEGER NOT NULL DEFAULT 1,
    marks_override NUMERIC(8,2) CHECK (marks_override IS NULL OR marks_override >= 0),
    negative_marks_override NUMERIC(8,2) CHECK (negative_marks_override IS NULL OR negative_marks_override >= 0),
    timer_seconds_override INTEGER CHECK (timer_seconds_override IS NULL OR timer_seconds_override > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (section_id, question_id)
);

CREATE TABLE IF NOT EXISTS exam_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    college_id UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
    branch_names TEXT[] NOT NULL DEFAULT '{}',
    section_names TEXT[] NOT NULL DEFAULT '{}',
    pass_out_years INTEGER[] NOT NULL DEFAULT '{}',
    student_ids UUID[] NOT NULL DEFAULT '{}', -- optional individual selection
    extra_time_minutes INTEGER NOT NULL DEFAULT 0 CHECK (extra_time_minutes >= 0),
    additional_attempts INTEGER NOT NULL DEFAULT 0 CHECK (additional_attempts >= 0),
    assigned_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (assessment_id, college_id)
);

CREATE TABLE IF NOT EXISTS exam_accommodations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    extra_time_minutes INTEGER NOT NULL DEFAULT 0 CHECK (extra_time_minutes >= 0),
    additional_attempts INTEGER NOT NULL DEFAULT 0 CHECK (additional_attempts >= 0),
    notes TEXT,
    granted_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (assessment_id, student_id)
);

CREATE TABLE IF NOT EXISTS exam_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    college_id UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
    status attempt_status NOT NULL DEFAULT 'in_progress',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    server_deadline_at TIMESTAMPTZ NOT NULL,
    submitted_at TIMESTAMPTZ,
    current_section_number INTEGER NOT NULL DEFAULT 1,
    question_order JSONB NOT NULL DEFAULT '{}'::jsonb, -- { sectionId: [assessmentQuestionId...] }
    option_order JSONB NOT NULL DEFAULT '{}'::jsonb,   -- { questionId: [optionKey...] }
    tab_switch_count INTEGER NOT NULL DEFAULT 0,
    last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (assessment_id, student_id, attempt_number)
);

CREATE TABLE IF NOT EXISTS exam_attempt_sections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    section_id UUID NOT NULL REFERENCES assessment_sections(id) ON DELETE CASCADE,
    section_number INTEGER NOT NULL,
    started_at TIMESTAMPTZ,
    section_deadline_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (attempt_id, section_id)
);

CREATE TABLE IF NOT EXISTS student_exam_answers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    assessment_question_id UUID NOT NULL REFERENCES assessment_questions(id) ON DELETE CASCADE,
    question_id UUID NOT NULL REFERENCES question_bank(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    answer_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    code_submission TEXT,
    code_language TEXT,
    sandbox_result JSONB,
    is_cleared BOOLEAN NOT NULL DEFAULT FALSE,
    client_sequence BIGINT NOT NULL DEFAULT 1,
    client_saved_at TIMESTAMPTZ,
    server_saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_correct BOOLEAN,
    marks_awarded NUMERIC(8,2) NOT NULL DEFAULT 0,
    UNIQUE (attempt_id, assessment_question_id)
);

CREATE TABLE IF NOT EXISTS exam_review_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    assessment_question_id UUID NOT NULL REFERENCES assessment_questions(id) ON DELETE CASCADE,
    is_marked_for_review BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (attempt_id, assessment_question_id)
);

CREATE TABLE IF NOT EXISTS exam_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    event_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exam_submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    attempt_id UUID NOT NULL UNIQUE REFERENCES exam_attempts(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    submission_mode TEXT NOT NULL CHECK (submission_mode IN ('manual', 'auto_timer', 'auto_section', 'admin_force')),
    idempotency_key TEXT UNIQUE,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assessment_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    attempt_id UUID NOT NULL UNIQUE REFERENCES exam_attempts(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    college_id UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
    total_marks NUMERIC(10,2) NOT NULL,
    auto_graded_marks NUMERIC(10,2) NOT NULL DEFAULT 0,
    manual_graded_marks NUMERIC(10,2) NOT NULL DEFAULT 0,
    obtained_marks NUMERIC(10,2) NOT NULL DEFAULT 0,
    percentage NUMERIC(5,2) NOT NULL DEFAULT 0,
    passed BOOLEAN NOT NULL DEFAULT FALSE,
    grading_status grading_status NOT NULL DEFAULT 'pending',
    published_to_student BOOLEAN NOT NULL DEFAULT TRUE,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS manual_grading (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    result_id UUID NOT NULL REFERENCES assessment_results(id) ON DELETE CASCADE,
    answer_id UUID NOT NULL UNIQUE REFERENCES student_exam_answers(id) ON DELETE CASCADE,
    assessment_question_id UUID NOT NULL REFERENCES assessment_questions(id) ON DELETE CASCADE,
    max_marks NUMERIC(8,2) NOT NULL,
    awarded_marks NUMERIC(8,2),
    feedback TEXT,
    status grading_status NOT NULL DEFAULT 'manual_pending',
    graded_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    graded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
