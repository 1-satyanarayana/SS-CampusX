-- 001_extensions_and_enums.sql
-- Core PostgreSQL extensions and domain enums for Multi-College LMS

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $$ BEGIN
    CREATE TYPE app_role AS ENUM ('super_host', 'admin', 'staff', 'student');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE account_status AS ENUM ('active', 'suspended', 'archived', 'pending_setup');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE subscription_status AS ENUM ('active', 'expired', 'cancelled', 'trial', 'past_due');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE payment_status AS ENUM ('created', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE assessment_kind AS ENUM ('general', 'technical');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE assessment_status AS ENUM ('draft', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE attempt_status AS ENUM ('in_progress', 'submitted', 'auto_submitted', 'expired', 'evaluated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE grading_status AS ENUM ('pending', 'auto_graded', 'manual_pending', 'graded', 'regraded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE import_job_status AS ENUM ('queued', 'processing', 'completed', 'completed_with_errors', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE general_question_type AS ENUM (
        'multiple_choice',
        'multiple_select',
        'true_false',
        'matching',
        'fill_in_blank',
        'short_answer',
        'essay',
        'ordering',
        'labeling',
        'calculation',
        'case_study',
        'definition',
        'practical'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE technical_question_type AS ENUM (
        'tech_multiple_choice',
        'tech_multiple_select',
        'code_completion',
        'code_tracing',
        'debugging',
        'write_code',
        'sql_query',
        'command_line',
        'configuration',
        'network_diagram',
        'troubleshooting',
        'tech_calculation',
        'tech_short_explanation'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
