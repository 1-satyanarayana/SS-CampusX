import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import initSqlJs from 'sql.js';
import { env } from '../config/env.js';

const execFileAsync = promisify(execFile);

export interface TestCase {
  input: string;
  expectedOutput: string;
  sqlSetup?: string;
}

export interface TestCaseResult {
  index: number;
  passed: boolean;
  actualOutput: string;
  expectedOutput: string;
  error?: string;
}

export interface SandboxExecutionResult {
  executed: boolean;
  language: string;
  passedCount: number;
  totalCount: number;
  results: TestCaseResult[];
  sandboxNotice?: string;
}

let sqlJsPromise: ReturnType<typeof initSqlJs> | null = null;
function getSqlJs() {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs();
  }
  return sqlJsPromise;
}

/**
 * Isolated SQL execution inside an ephemeral in-memory WASM SQLite instance.
 * Never touches the main Supabase PostgreSQL database.
 */
async function executeSqlInSandbox(query: string, testCases: TestCase[]): Promise<SandboxExecutionResult> {
  const SQL = await getSqlJs();
  const cases = testCases.length > 0 ? testCases : [{ input: '', expectedOutput: '' }];
  const results: TestCaseResult[] = [];

  // Block dangerous multi-statement or pragma/attach calls
  const normalized = query.trim();
  if (/\b(ATTACH|DETACH|PRAGMA)\b/i.test(normalized)) {
    return {
      executed: false,
      language: 'sql',
      passedCount: 0,
      totalCount: cases.length,
      results: cases.map((tc, i) => ({
        index: i,
        passed: false,
        actualOutput: '',
        expectedOutput: tc.expectedOutput,
        error: 'Disallowed SQL statement in sandbox',
      })),
    };
  }

  for (let i = 0; i < cases.length; i++) {
    const tc = cases[i];
    const db = new SQL.Database();
    try {
      if (tc.sqlSetup) {
        db.run(tc.sqlSetup);
      }
      if (tc.input) {
        db.run(tc.input);
      }
      const res = db.exec(normalized);
      const formatted = res
        .map((r) => [r.columns.join('|'), ...r.values.map((row) => row.join('|'))].join('\n'))
        .join('\n')
        .trim();
      const expected = tc.expectedOutput.trim();
      results.push({
        index: i,
        passed: expected ? formatted === expected : true,
        actualOutput: formatted || '(0 rows)',
        expectedOutput: expected,
      });
    } catch (err) {
      results.push({
        index: i,
        passed: false,
        actualOutput: '',
        expectedOutput: tc.expectedOutput.trim(),
        error: (err as Error).message,
      });
    } finally {
      db.close();
    }
  }

  return {
    executed: true,
    language: 'sql',
    passedCount: results.filter((r) => r.passed).length,
    totalCount: results.length,
    results,
  };
}

/**
 * Isolated JavaScript execution in a separate child Node process with vm context + stripped env + timeout.
 */
async function executeJsInSubprocess(
  code: string,
  stdinInput: string,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  const runnerScript = `
    const vm = require('node:vm');
    const code = process.env.__LMS_CODE || '';
    const input = process.env.__LMS_INPUT || '';
    const logs = [];
    const sandbox = {
      INPUT: input,
      readLine: (() => { const lines = input.split(/\\r?\\n/); let idx = 0; return () => lines[idx++] ?? ''; })(),
      console: {
        log: (...args) => logs.push(args.map((a) => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')),
      },
    };
    const context = vm.createContext(sandbox);
    vm.runInContext(code, context, { timeout: ${Math.min(timeoutMs, 3000)} });
    process.stdout.write(logs.join('\\n'));
  `;

  const { stdout, stderr } = await execFileAsync(process.execPath, ['--max-old-space-size=64', '-e', runnerScript], {
    timeout: timeoutMs,
    maxBuffer: env.CODE_SANDBOX_MAX_OUTPUT_BYTES,
    env: {
      __LMS_CODE: code,
      __LMS_INPUT: stdinInput,
    },
  });
  return { stdout, stderr };
}

/**
 * Execute student code in an isolated temp workspace subprocess (never eval inside Express).
 */
export async function runCodeInIsolatedSandbox(params: {
  language: string;
  code: string;
  testCases: TestCase[];
  timeoutMs?: number;
  maxBytes?: number;
}): Promise<SandboxExecutionResult> {
  const maxBytes = params.maxBytes ?? 65536;
  if (Buffer.byteLength(params.code, 'utf8') > maxBytes) {
    return {
      executed: false,
      language: params.language,
      passedCount: 0,
      totalCount: params.testCases.length,
      results: [],
      sandboxNotice: `Submission exceeds maximum allowed size (${maxBytes} bytes).`,
    };
  }

  const lang = params.language.toLowerCase();
  if (lang === 'sql') {
    return executeSqlInSandbox(params.code, params.testCases);
  }

  const timeoutMs = Math.min(params.timeoutMs ?? env.CODE_SANDBOX_TIMEOUT_MS, 5000);
  const cases = params.testCases.length > 0 ? params.testCases : [{ input: '', expectedOutput: '' }];
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lms-sandbox-'));
  const results: TestCaseResult[] = [];

  try {
    for (let i = 0; i < cases.length; i++) {
      const tc = cases[i];
      try {
        let actual = '';
        if (lang === 'javascript') {
          const out = await executeJsInSubprocess(params.code, tc.input, timeoutMs);
          actual = out.stdout.trim();
        } else if (lang === 'python') {
          const scriptPath = path.join(tmpDir, 'main.py');
          await fs.writeFile(scriptPath, params.code, 'utf8');
          const { stdout } = await execFileAsync('python3', ['-I', scriptPath], {
            cwd: tmpDir,
            timeout: timeoutMs,
            maxBuffer: env.CODE_SANDBOX_MAX_OUTPUT_BYTES,
            env: { PATH: process.env.PATH ?? '' },
          }).catch(async () =>
            execFileAsync('python', ['-I', scriptPath], {
              cwd: tmpDir,
              timeout: timeoutMs,
              maxBuffer: env.CODE_SANDBOX_MAX_OUTPUT_BYTES,
              env: { PATH: process.env.PATH ?? '' },
            })
          );
          actual = stdout.trim();
        } else {
          return {
            executed: false,
            language: lang,
            passedCount: 0,
            totalCount: cases.length,
            results: [],
            sandboxNotice: `Runtime execution for ${lang} requires the sandbox worker container; submission saved for automated/manual review.`,
          };
        }

        const expected = tc.expectedOutput.trim();
        results.push({
          index: i,
          passed: expected ? actual === expected : true,
          actualOutput: actual,
          expectedOutput: expected,
        });
      } catch (err) {
        const msg = (err as Error).message;
        if (msg.includes('ENOENT') || msg.includes('cannot be accessed')) {
          return {
            executed: false,
            language: lang,
            passedCount: 0,
            totalCount: cases.length,
            results: [],
            sandboxNotice: `${lang} runtime is not available on this host; execute via Docker sandbox worker.`,
          };
        }
        results.push({
          index: i,
          passed: false,
          actualOutput: '',
          expectedOutput: tc.expectedOutput.trim(),
          error: msg,
        });
      }
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }

  return {
    executed: true,
    language: lang,
    passedCount: results.filter((r) => r.passed).length,
    totalCount: results.length,
    results,
  };
}
