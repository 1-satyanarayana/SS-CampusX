-- 009_exam_assignment_window.sql
-- College-specific exam opening and closing schedule on exam_assignments

ALTER TABLE exam_assignments
    ADD COLUMN IF NOT EXISTS opening_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS closing_at TIMESTAMPTZ;
