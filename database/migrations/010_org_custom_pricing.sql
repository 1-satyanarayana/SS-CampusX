-- 010_org_custom_pricing.sql
-- Super-Host-configured per-student monthly slot price & monthly base subscription fee per organization

ALTER TABLE organizations
    ADD COLUMN IF NOT EXISTS price_per_slot_monthly_paise INTEGER NOT NULL DEFAULT 1200 CHECK (price_per_slot_monthly_paise >= 0),
    ADD COLUMN IF NOT EXISTS base_monthly_subscription_paise INTEGER NOT NULL DEFAULT 0 CHECK (base_monthly_subscription_paise >= 0);
