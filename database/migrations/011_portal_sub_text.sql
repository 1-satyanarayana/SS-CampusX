-- 011_portal_sub_text.sql
-- Add configurable organization portal header sub-text managed in Admin Settings

ALTER TABLE organization_settings
    ADD COLUMN IF NOT EXISTS portal_sub_text TEXT NOT NULL DEFAULT '';
