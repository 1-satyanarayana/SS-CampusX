#!/usr/bin/env node
/**
 * Ordered PostgreSQL Migration Runner for Supabase / PostgreSQL.
 * Tracks applied files in `schema_migrations` so existing production data is never overwritten.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
let pg;
try {
  pg = require('pg');
} catch {
  pg = require(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../backend/node_modules/pg'));
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbRoot = path.resolve(__dirname, '..');

async function loadEnv() {
  const envCandidates = [
    path.resolve(dbRoot, '..', '.env'),
    path.resolve(dbRoot, '..', 'backend', '.env'),
  ];
  for (const envPath of envCandidates) {
    try {
      const raw = await fs.readFile(envPath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (!process.env[key]) process.env[key] = val;
      }
    } catch {
      // Optional .env file
    }
  }
}

async function listSqlFiles(subDir) {
  const full = path.join(dbRoot, subDir);
  const entries = await fs.readdir(full);
  return entries
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => ({ name: `${subDir}/${f}`, fullPath: path.join(full, f) }));
}

async function run() {
  await loadEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('ERROR: DATABASE_URL is required to run migrations.');
    console.error('Set DATABASE_URL to your Supabase PostgreSQL connection string (Direct or Session pooler).');
    process.exit(1);
  }

  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
  });

  await client.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        name TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const orderedFiles = [
      ...(await listSqlFiles('migrations')),
      ...(await listSqlFiles('functions')),
      ...(await listSqlFiles('indexes')),
      ...(await listSqlFiles('policies')),
    ];

    for (const file of orderedFiles) {
      const sql = await fs.readFile(file.fullPath, 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');

      const existing = await client.query(
        'SELECT checksum FROM public.schema_migrations WHERE name = $1',
        [file.name]
      );

      // Functions, indexes, and policies are idempotent and re-applied if checksum changes.
      const isMutableScript = !file.name.startsWith('migrations/');
      if (existing.rows.length > 0) {
        if (existing.rows[0].checksum === checksum) {
          console.log(`[SKIP] ${file.name} (already applied)`);
          continue;
        }
        if (!isMutableScript) {
          console.warn(`[WARN] ${file.name} already applied with different checksum; skipping to protect production data.`);
          continue;
        }
      }

      console.log(`[APPLY] ${file.name}...`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO public.schema_migrations (name, checksum)
           VALUES ($1, $2)
           ON CONFLICT (name) DO UPDATE SET checksum = EXCLUDED.checksum, applied_at = NOW()`,
          [file.name, checksum]
        );
        await client.query('COMMIT');
        console.log(`[OK] ${file.name}`);
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`[FAIL] ${file.name}:`, err.message);
        throw err;
      }
    }

    console.log('All database migrations, functions, indexes, and RLS policies applied successfully.');
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
