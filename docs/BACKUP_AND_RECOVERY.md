# Backup and Recovery Guide

## 1. Automated Database Backups (Supabase PostgreSQL)
- Enable **Daily Automated Backups** and **Point-in-Time Recovery (PITR)** in Supabase Project Settings → Database → Backups.
- Always take a logical snapshot before applying schema changes:
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --no-owner --file="backup_$(date +%Y%m%d_%H%M%S).dump"
  ```

## 2. Schema Migration Safety
- `database/scripts/run-migrations.mjs` tracks every applied SQL file in `public.schema_migrations` via SHA-256 checksums.
- Existing tables and production student/exam records are never overwritten by migrations.

## 3. Recovery Procedures
- **Single-table or Accidental Deletion**: Restore to a staging Supabase branch using PITR to the timestamp immediately prior to the incident, export affected rows, and merge back.
- **Server / Instance Crash During Active Exam**:
  - All confirmed answers are persisted in `student_exam_answers` in PostgreSQL.
  - Unsent answers remain in the student's browser `localStorage` queue (`lms_pending_answers_<attemptId>`) and flush automatically upon API recovery.
  - Background worker sweeps expired `in_progress` attempts every 30 seconds and performs idempotent evaluation.
- **Storage Bucket Recovery**: Enable versioning/replication on `materials-private` objects or mirror critical content to S3-compatible cold storage.
