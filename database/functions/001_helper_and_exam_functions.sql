-- 001_helper_and_exam_functions.sql
-- Security-definer helper functions, triggers, student limit enforcement, and transactional billing/exam helpers

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- Security-definer helpers for RLS (avoid recursive policy evaluation)
CREATE OR REPLACE FUNCTION current_user_org_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT organization_id FROM profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION is_super_host()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM user_roles
        WHERE user_id = auth.uid() AND role = 'super_host'
    );
$$;

CREATE OR REPLACE FUNCTION has_org_role(target_org UUID, target_role app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM user_roles
        WHERE user_id = auth.uid()
          AND role = target_role
          AND (organization_id = target_org OR target_role = 'super_host')
    );
$$;

CREATE OR REPLACE FUNCTION is_org_admin_or_staff(target_org UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT is_super_host() OR EXISTS (
        SELECT 1 FROM user_roles
        WHERE user_id = auth.uid()
          AND organization_id = target_org
          AND role IN ('admin', 'staff')
    );
$$;

-- Enforce student limit atomically at database level before inserting into students
CREATE OR REPLACE FUNCTION enforce_org_student_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    org_limit INTEGER;
    current_count INTEGER;
    sub_status subscription_status;
    sub_expiry TIMESTAMPTZ;
BEGIN
    -- Lock organization row to prevent race conditions during concurrent bulk/manual imports
    SELECT student_limit INTO org_limit
    FROM organizations
    WHERE id = NEW.organization_id
    FOR UPDATE;

    IF org_limit IS NULL THEN
        RAISE EXCEPTION 'Organization % does not exist', NEW.organization_id;
    END IF;

    SELECT status, expiry_date INTO sub_status, sub_expiry
    FROM subscriptions
    WHERE organization_id = NEW.organization_id
    ORDER BY created_at DESC
    LIMIT 1;

    IF sub_status IS NOT NULL AND (sub_status = 'expired' OR sub_expiry < NOW()) THEN
        RAISE EXCEPTION 'Subscription expired; cannot create additional students';
    END IF;

    SELECT COUNT(*) INTO current_count
    FROM students
    WHERE organization_id = NEW.organization_id
      AND is_archived = FALSE;

    IF current_count >= org_limit THEN
        RAISE EXCEPTION 'Student limit reached (% / %)', current_count, org_limit;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_student_limit ON students;
CREATE TRIGGER trg_enforce_student_limit
BEFORE INSERT ON students
FOR EACH ROW
EXECUTE FUNCTION enforce_org_student_limit();

-- Transactional Razorpay payment capture & student limit upgrade
CREATE OR REPLACE FUNCTION apply_verified_payment_upgrade(
    p_order_id UUID,
    p_razorpay_payment_id TEXT,
    p_razorpay_order_id TEXT,
    p_razorpay_signature TEXT,
    p_verified_via_webhook BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_order payment_orders%ROWTYPE;
    v_existing_payment payments%ROWTYPE;
    v_org organizations%ROWTYPE;
    v_sub subscriptions%ROWTYPE;
    v_new_limit INTEGER;
    v_new_expiry TIMESTAMPTZ;
    v_invoice_no TEXT;
    v_payment_id UUID;
BEGIN
    SELECT * INTO v_order
    FROM payment_orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment order not found';
    END IF;

    -- Idempotent check: if payment already recorded as captured, return existing state
    SELECT * INTO v_existing_payment
    FROM payments
    WHERE razorpay_payment_id = p_razorpay_payment_id
       OR (payment_order_id = p_order_id AND status = 'captured')
    FOR UPDATE;

    IF FOUND THEN
        IF p_verified_via_webhook AND NOT v_existing_payment.verified_via_webhook THEN
            UPDATE payments
            SET verified_via_webhook = TRUE, updated_at = NOW()
            WHERE id = v_existing_payment.id;
        END IF;

        SELECT * INTO v_org FROM organizations WHERE id = v_order.organization_id;
        RETURN jsonb_build_object(
            'idempotent', TRUE,
            'payment_id', v_existing_payment.id,
            'invoice_number', v_existing_payment.invoice_number,
            'new_student_limit', v_org.student_limit
        );
    END IF;

    SELECT * INTO v_org
    FROM organizations
    WHERE id = v_order.organization_id
    FOR UPDATE;

    SELECT * INTO v_sub
    FROM subscriptions
    WHERE organization_id = v_order.organization_id
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;

    v_new_limit := v_org.student_limit + v_order.additional_slots;

    IF v_sub.id IS NOT NULL THEN
        v_new_expiry := GREATEST(v_sub.expiry_date, NOW()) + (v_order.duration_months || ' months')::interval;
        UPDATE subscriptions
        SET student_limit = v_new_limit,
            expiry_date = v_new_expiry,
            duration_months = v_sub.duration_months + v_order.duration_months,
            status = 'active',
            updated_at = NOW()
        WHERE id = v_sub.id;
    ELSE
        v_new_expiry := NOW() + (v_order.duration_months || ' months')::interval;
        INSERT INTO subscriptions (organization_id, plan_name, student_limit, start_date, expiry_date, duration_months, status)
        VALUES (v_order.organization_id, 'Custom Upgrade', v_new_limit, NOW(), v_new_expiry, v_order.duration_months, 'active')
        RETURNING * INTO v_sub;
    END IF;

    UPDATE organizations
    SET student_limit = v_new_limit,
        status = 'active',
        updated_at = NOW()
    WHERE id = v_order.organization_id;

    UPDATE payment_orders
    SET status = 'paid', updated_at = NOW()
    WHERE id = v_order.id;

    v_invoice_no := 'INV-' || TO_CHAR(NOW(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 8));

    INSERT INTO payments (
        organization_id, subscription_id, payment_order_id, admin_user_id,
        razorpay_payment_id, razorpay_order_id, razorpay_signature,
        gateway_reference, amount_paise, currency, status, refund_status,
        duration_months, slots_added, invoice_number,
        verified_via_signature, verified_via_webhook, paid_at
    ) VALUES (
        v_order.organization_id, v_sub.id, v_order.id, v_order.admin_user_id,
        p_razorpay_payment_id, p_razorpay_order_id, p_razorpay_signature,
        p_razorpay_payment_id, v_order.amount_paise, v_order.currency, 'captured', 'none',
        v_order.duration_months, v_order.additional_slots, v_invoice_no,
        (p_razorpay_signature IS NOT NULL), p_verified_via_webhook, NOW()
    )
    RETURNING id INTO v_payment_id;

    INSERT INTO subscription_events (
        organization_id, subscription_id, event_type,
        previous_limit, new_limit, previous_expiry, new_expiry, metadata, actor_id
    ) VALUES (
        v_order.organization_id, v_sub.id, 'limit_and_subscription_upgraded',
        v_org.student_limit, v_new_limit, v_sub.expiry_date, v_new_expiry,
        jsonb_build_object('razorpay_payment_id', p_razorpay_payment_id, 'slots_added', v_order.additional_slots),
        v_order.admin_user_id
    );

    RETURN jsonb_build_object(
        'idempotent', FALSE,
        'payment_id', v_payment_id,
        'invoice_number', v_invoice_no,
        'new_student_limit', v_new_limit,
        'new_expiry_date', v_new_expiry
    );
END;
$$;

-- Updated_at triggers for key tables
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'organizations', 'organization_settings', 'subscription_plans', 'subscriptions',
        'payment_orders', 'payments', 'profiles', 'staff_profiles', 'staff_permissions',
        'colleges', 'students', 'subjects', 'materials', 'material_assignments',
        'question_bank', 'assessments', 'assessment_sections', 'exam_assignments',
        'exam_attempts', 'assessment_results', 'manual_grading', 'uploaded_result_batches', 'uploaded_results'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON %I;', t, t);
        EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at();', t, t);
    END LOOP;
END;
$$;
