import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from 'vitest';
import { getRepoRoot } from './helpers/liveGate.js';

const REPO_ROOT = getRepoRoot();
const GUARD_PATH = path.join(REPO_ROOT, 'scripts', 'e2e-guard.mjs');
const AUDIT_LOG_PATH = path.join(REPO_ROOT, 'scripts', '.e2e-audit.log');

function readAuditLog(): string {
  if (!existsSync(AUDIT_LOG_PATH)) return '';
  return readFileSync(AUDIT_LOG_PATH, 'utf8');
}

function runGuard(
  args: readonly string[],
  envOverrides: Readonly<Record<string, string | undefined>> = {},
) {
  const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
  delete cleanEnv.SEEDSTUDIO_FULL_E2E;
  delete cleanEnv.SEEDSTUDIO_E2E_FORCE_LOAD;
  delete cleanEnv.SEEDSTUDIO_E2E_FORCE_CPU;
  delete cleanEnv.SEEDSTUDIO_E2E_FORCE_FREE_MB;

  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete cleanEnv[key];
    } else {
      cleanEnv[key] = value;
    }
  }

  const beforeLog = readAuditLog();
  const result = spawnSync(process.execPath, [GUARD_PATH, ...args], {
    cwd: REPO_ROOT,
    env: cleanEnv,
    encoding: 'utf8',
    timeout: 45_000,
  });
  const afterLog = readAuditLog();
  const appendedLog = afterLog.slice(beforeLog.length);

  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    appendedLog,
  };
}

describe('scripts/e2e-guard.mjs local resource & filter gate', () => {
  it('e2e-guard refuses unfiltered full run without SEEDSTUDIO_FULL_E2E=1', () => {
    const res = runGuard(['e2e/fixtures.test.ts']);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('SEEDSTUDIO_FULL_E2E=1');
    expect(res.appendedLog).toContain('verdict=REFUSED');
    expect(res.appendedLog).toContain('full suite without SEEDSTUDIO_FULL_E2E=1');
  });

  it('e2e-guard refuses --workers=4 exceeding WORKER_LIMIT=2', () => {
    const res = runGuard(['e2e/fixtures.test.ts', '-t', 'golden-eval-30', '--workers=4']);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('WORKER_LIMIT=2');
    expect(res.appendedLog).toContain('verdict=REFUSED');
    expect(res.appendedLog).toContain('requested workers=4 exceeds WORKER_LIMIT=2');
  });

  it('e2e-guard refuses unsupported runner flags', () => {
    const res = runGuard(['--runner=mocha', 'e2e/fixtures.test.ts', '-t', 'golden-eval-30']);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('Unsupported runner');
    expect(res.appendedLog).toContain('verdict=REFUSED');
  });

  it('e2e-guard refuses execution when SEEDSTUDIO_E2E_FORCE_LOAD >= 10', () => {
    const res = runGuard(
      ['e2e/fixtures.test.ts', '-t', 'golden-eval-30'],
      { SEEDSTUDIO_E2E_FORCE_LOAD: '12' },
    );
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('loadavg=12.00 >= 10');
    expect(res.appendedLog).toContain('verdict=REFUSED');
    expect(res.appendedLog).toContain('load=12.00');
  });

  it('e2e-guard refuses execution when SEEDSTUDIO_E2E_FORCE_CPU >= 0.85', () => {
    const res = runGuard(
      ['e2e/fixtures.test.ts', '-t', 'golden-eval-30'],
      { SEEDSTUDIO_E2E_FORCE_CPU: '0.90' },
    );
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('cpu=90% >= 85%');
    expect(res.appendedLog).toContain('verdict=REFUSED');
    expect(res.appendedLog).toContain('cpu=90%');
  });

  it('e2e-guard refuses execution when SEEDSTUDIO_E2E_FORCE_FREE_MB < 512', () => {
    const res = runGuard(
      ['e2e/fixtures.test.ts', '-t', 'golden-eval-30'],
      { SEEDSTUDIO_E2E_FORCE_FREE_MB: '128' },
    );
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('freeMB=128 < 512');
    expect(res.appendedLog).toContain('verdict=REFUSED');
    expect(res.appendedLog).toContain('freeMB=128');
  });

  it('e2e-guard refuses --runner=playwright unfiltered run without -g', () => {
    const res = runGuard(['--runner=playwright', 'apps/web/e2e/review.spec.ts']);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('SEEDSTUDIO_FULL_E2E=1');
    expect(res.appendedLog).toContain('verdict=REFUSED runner=playwright');
  });

  it('e2e-guard allows targeted Vitest run and records ALLOWED audit entry', () => {
    const res = runGuard(
      ['e2e/fixtures.test.ts', '-t', 'golden-eval-30 exposes valid thresholds'],
      { SEEDSTUDIO_E2E_FORCE_LOAD: '0.5', SEEDSTUDIO_E2E_FORCE_CPU: '0.10' },
    );
    expect(res.status).toBe(0);
    expect(res.appendedLog).toContain('verdict=ALLOWED runner=vitest targeted run');
  });

  it('e2e-guard refuses non-integer and bypass worker flags locally', () => {
    const cases: ReadonlyArray<{ readonly args: readonly string[]; readonly expectedNote: string }> = [
      {
        args: ['e2e/fixtures.test.ts', '-t', 'golden-eval-30', '--maxWorkers=auto'],
        expectedNote: 'invalid worker flag "--maxWorkers=auto"',
      },
      {
        args: ['e2e/fixtures.test.ts', '-t', 'golden-eval-30', '--maxWorkers=1e2'],
        expectedNote: 'invalid worker flag "--maxWorkers=1e2"',
      },
      {
        args: ['e2e/fixtures.test.ts', '-t', 'golden-eval-30', '--workers=0'],
        expectedNote: 'invalid worker flag "--workers=0"',
      },
      {
        args: ['e2e/fixtures.test.ts', '-t', 'golden-eval-30', '--workers=100%'],
        expectedNote: 'invalid worker flag "--workers=100%"',
      },
      {
        args: ['e2e/fixtures.test.ts', '-t', 'golden-eval-30', '--workers'],
        expectedNote: 'invalid worker flag "--workers=<missing>"',
      },
      {
        args: ['e2e/fixtures.test.ts', '-t', 'golden-eval-30', '--workers=8', '--workers=1'],
        expectedNote: 'requested workers=8 exceeds WORKER_LIMIT=2',
      },
      {
        args: ['e2e/fixtures.test.ts', '-t', 'golden-eval-30', '--fileParallelism=true'],
        expectedNote: 'fileParallelism enabled without SEEDSTUDIO_FULL_E2E=1',
      },
    ];

    for (const testCase of cases) {
      const res = runGuard(testCase.args, {
        SEEDSTUDIO_E2E_FORCE_LOAD: '0.5',
        SEEDSTUDIO_E2E_FORCE_CPU: '0.10',
      });
      expect(res.status).toBe(1);
      expect(res.appendedLog).toContain('verdict=REFUSED');
      expect(res.appendedLog).toContain(testCase.expectedNote);
    }
  });

  it('e2e-guard --runner=playwright targeted run launches without Windows EINVAL', () => {
    const res = runGuard(
      ['--runner=playwright', 'e2e/guard.test.ts', '-g', 'nonexistent-playwright-spec'],
      { SEEDSTUDIO_E2E_FORCE_LOAD: '0.5', SEEDSTUDIO_E2E_FORCE_CPU: '0.10' },
    );
    expect(res.appendedLog).toContain('verdict=ALLOWED runner=playwright targeted run');
    expect(res.stderr).not.toContain('EINVAL');
  });
});
