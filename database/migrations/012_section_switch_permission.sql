-- 012_section_switch_permission.sql
-- Add section-level free switching permission managed by Admin/Staff in Exam Builder

ALTER TABLE assessment_sections
    ADD COLUMN IF NOT EXISTS allow_section_switch BOOLEAN NOT NULL DEFAULT TRUE;
