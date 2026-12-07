-- 002_organizations_and_billing.sql
-- Organizations, Settings, Subscription Plans, Subscriptions, Orders, Payments, Webhooks

CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_name TEXT NOT NULL,
    company_logo_url TEXT,
    company_address TEXT,
    contact_email TEXT NOT NULL,
    contact_phone TEXT,
    student_limit INTEGER NOT NULL DEFAULT 100 CHECK (student_limit >= 0),
    status account_status NOT NULL DEFAULT 'active',
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    archived_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS organization_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    academic_year TEXT NOT NULL DEFAULT '2026-2027',
    open_exam_in_new_tab BOOLEAN NOT NULL DEFAULT FALSE,
    enable_tab_switch_monitoring BOOLEAN NOT NULL DEFAULT TRUE,
    max_tab_switch_warnings INTEGER NOT NULL DEFAULT 3 CHECK (max_tab_switch_warnings >= 0),
    auto_submit_on_expiry BOOLEAN NOT NULL DEFAULT TRUE,
    auto_submit_on_tab_limit BOOLEAN NOT NULL DEFAULT FALSE,
    exam_tab_config JSONB NOT NULL DEFAULT '{"general_enabled": true, "technical_enabled": true}'::jsonb,
    notification_settings JSONB NOT NULL DEFAULT '{"email_results": true, "exam_reminders": true}'::jsonb,
    security_settings JSONB NOT NULL DEFAULT '{"require_password_reset_on_first_login": false, "session_timeout_minutes": 480}'::jsonb,
    exam_rules JSONB NOT NULL DEFAULT '{"show_explanations_after_submit": false, "allow_resume_interrupted": true}'::jsonb,
    updated_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    base_student_limit INTEGER NOT NULL CHECK (base_student_limit > 0),
    price_per_slot_monthly_paise INTEGER NOT NULL CHECK (price_per_slot_monthly_paise >= 0),
    base_monthly_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (base_monthly_price_paise >= 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    plan_id UUID REFERENCES subscription_plans(id) ON DELETE SET NULL,
    plan_name TEXT NOT NULL,
    student_limit INTEGER NOT NULL CHECK (student_limit >= 0),
    start_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expiry_date TIMESTAMPTZ NOT NULL,
    duration_months INTEGER NOT NULL DEFAULT 1 CHECK (duration_months > 0),
    status subscription_status NOT NULL DEFAULT 'active',
    razorpay_subscription_id TEXT,
    auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    admin_user_id UUID NOT NULL,
    razorpay_order_id TEXT NOT NULL UNIQUE,
    receipt TEXT NOT NULL UNIQUE,
    additional_slots INTEGER NOT NULL DEFAULT 0 CHECK (additional_slots >= 0),
    duration_months INTEGER NOT NULL DEFAULT 1 CHECK (duration_months > 0),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    purpose TEXT NOT NULL DEFAULT 'student_limit_upgrade',
    status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'attempted', 'paid', 'failed', 'expired')),
    notes JSONB NOT NULL DEFAULT '{}'::jsonb,
    idempotency_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
    payment_order_id UUID REFERENCES payment_orders(id) ON DELETE SET NULL,
    admin_user_id UUID NOT NULL,
    razorpay_payment_id TEXT UNIQUE,
    razorpay_order_id TEXT,
    razorpay_signature TEXT,
    gateway_reference TEXT,
    amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    status payment_status NOT NULL DEFAULT 'created',
    refund_status TEXT CHECK (refund_status IN ('none', 'partial', 'full')),
    refunded_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (refunded_amount_paise >= 0),
    duration_months INTEGER NOT NULL DEFAULT 1,
    slots_added INTEGER NOT NULL DEFAULT 0,
    invoice_number TEXT UNIQUE,
    failure_reason TEXT,
    verified_via_signature BOOLEAN NOT NULL DEFAULT FALSE,
    verified_via_webhook BOOLEAN NOT NULL DEFAULT FALSE,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES subscriptions(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    previous_limit INTEGER,
    new_limit INTEGER,
    previous_expiry TIMESTAMPTZ,
    new_expiry TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    actor_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    razorpay_event_id TEXT NOT NULL UNIQUE,
    event_type TEXT NOT NULL,
    razorpay_order_id TEXT,
    razorpay_payment_id TEXT,
    signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
    payload JSONB NOT NULL,
    processed BOOLEAN NOT NULL DEFAULT FALSE,
    processed_at TIMESTAMPTZ,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default subscription plans idempotently
INSERT INTO subscription_plans (code, name, description, base_student_limit, price_per_slot_monthly_paise, base_monthly_price_paise, features)
VALUES
    ('STARTER_1000', 'Starter Campus', 'Up to 1,000 students with General & Technical Exams', 1000, 1500, 999900, '{"max_colleges": 5, "technical_sandbox": true}'::jsonb),
    ('GROWTH_5000', 'Growth University', 'Up to 5,000 students with Multi-College Support', 5000, 1200, 2999900, '{"max_colleges": 25, "technical_sandbox": true}'::jsonb),
    ('ENTERPRISE_10000', 'Enterprise 10K', '10,000+ concurrent student exam readiness', 10000, 1000, 4999900, '{"max_colleges": 100, "technical_sandbox": true, "priority_workers": true}'::jsonb)
ON CONFLICT (code) DO NOTHING;
