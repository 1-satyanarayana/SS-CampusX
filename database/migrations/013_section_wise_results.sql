-- 013_section_wise_results.sql
-- Persist section-wise result breakdown (questions, attempted, marks, percentage) on assessment_results

ALTER TABLE assessment_results
    ADD COLUMN IF NOT EXISTS section_results JSONB NOT NULL DEFAULT '[]'::jsonb;
