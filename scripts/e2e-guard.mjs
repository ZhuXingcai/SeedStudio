/**
 * Local E2E execution gate for SeedStudio.
 * Enforces targeted test filters unless SEEDSTUDIO_FULL_E2E=1, caps workers
 * and BrowserContext concurrency, verifies cross-platform CPU/memory/loadavg
 * headroom, and records every verdict to scripts/.e2e-audit.log.
 */

import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const AUDIT_LOG = path.join(SCRIPT_DIR, '.e2e-audit.log');
const VITEST_ENTRY = path.join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs');

const LOAD_LIMIT = 10;
const CPU_RATIO_LIMIT = 0.85;
const MEM_RATIO_LIMIT = 0.92;
const MIN_FREE_MEM_BYTES = 512 * 1024 * 1024;
const WORKER_LIMIT = 2;
const CPU_SAMPLE_WINDOW_MS = 250;

/**
 * Parses `--runner=vitest|playwright` and returns the selected runner plus
 * remaining CLI arguments to forward.
 * @param {string[]} argv
 * @returns {{ runner: 'vitest' | 'playwright'; forwarded: string[]; error?: string }}
 */
function parseRunnerArgs(argv) {
  /** @type {'vitest' | 'playwright'} */
  let runner = 'vitest';
  /** @type {string[]} */
  const forwarded = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg.startsWith('--runner=')) {
      const value = arg.slice('--runner='.length).trim();
      if (value !== 'vitest' && value !== 'playwright') {
        return { runner, forwarded, error: `Unsupported runner "${value}". Use vitest or playwright.` };
      }
      runner = value;
      continue;
    }
    if (arg === '--runner') {
      const next = (argv[i + 1] ?? '').trim();
      if (next !== 'vitest' && next !== 'playwright') {
        return { runner, forwarded, error: `Unsupported runner "${next}". Use vitest or playwright.` };
      }
      runner = next;
      i += 1;
      continue;
    }
    forwarded.push(arg);
  }

  return { runner, forwarded };
}

/**
 * Checks whether CLI arguments include a targeted test filter flag with a non-empty pattern.
 * @param {string[]} args
 * @returns {boolean}
 */
function hasTargetedFilter(args) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '-t' || arg === '--testNamePattern' || arg === '-g' || arg === '--grep') {
      const next = args[i + 1];
      if (typeof next === 'string' && next.trim().length > 0 && !next.startsWith('-')) {
        return true;
      }
    }
    for (const prefix of ['--testNamePattern=', '-t=', '--grep=', '-g=']) {
      if (arg.startsWith(prefix) && arg.slice(prefix.length).trim().length > 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Extracts explicit worker count flags (`--workers`, `--maxWorkers`, `--max-workers`)
 * and `--fileParallelism` flags, validating every occurrence strictly against
 * `/^[1-9]\d*$/` and `WORKER_LIMIT`.
 * @param {string[]} args
 * @returns {{
 *   hasWorkerFlag: boolean;
 *   hasFileParallelismFlag: boolean;
 *   rejectFileParallelism: boolean;
 *   maxRequestedWorkers: number | null;
 *   invalidWorkerFlag: string | null;
 * }}
 */
function inspectWorkerFlags(args) {
  let hasWorkerFlag = false;
  let hasFileParallelismFlag = false;
  let rejectFileParallelism = false;
  /** @type {number | null} */
  let maxRequestedWorkers = null;
  /** @type {string | null} */
  let invalidWorkerFlag = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--fileParallelism' || arg === '--file-parallelism') {
      hasFileParallelismFlag = true;
      const next = (args[i + 1] ?? '').trim().toLowerCase();
      if (next !== 'false') {
        rejectFileParallelism = true;
      }
    } else if (arg.startsWith('--fileParallelism=') || arg.startsWith('--file-parallelism=')) {
      hasFileParallelismFlag = true;
      const rawValue = arg.slice(arg.indexOf('=') + 1).trim().toLowerCase();
      if (rawValue !== 'false') {
        rejectFileParallelism = true;
      }
    }

    for (const flag of ['--workers', '--maxWorkers', '--max-workers']) {
      /** @type {string | null} */
      let raw = null;
      if (arg === flag) {
        hasWorkerFlag = true;
        const next = args[i + 1];
        raw = typeof next === 'string' && !next.startsWith('-') ? next.trim() : '';
        if (typeof next === 'string' && !next.startsWith('-')) {
          i += 1;
        }
      } else if (arg.startsWith(`${flag}=`)) {
        hasWorkerFlag = true;
        raw = arg.slice(flag.length + 1).trim();
      }

      if (raw !== null) {
        if (!/^[1-9]\d*$/.test(raw)) {
          if (invalidWorkerFlag === null) {
            invalidWorkerFlag = `${flag}=${raw || '<missing>'}`;
          }
        } else {
          const parsed = Number(raw);
          maxRequestedWorkers = maxRequestedWorkers === null ? parsed : Math.max(maxRequestedWorkers, parsed);
        }
      }
    }
  }

  return {
    hasWorkerFlag,
    hasFileParallelismFlag,
    rejectFileParallelism,
    maxRequestedWorkers,
    invalidWorkerFlag,
  };
}

/**
 * Reads aggregate CPU tick totals across all logical cores.
 * @returns {{ idle: number; total: number }}
 */
function readCpuTotals() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  return { idle, total };
}

/**
 * Parses a finite numeric override from environment variables when present.
 * @param {string | undefined} raw
 * @returns {number | null}
 */
function parseEnvNumber(raw) {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Samples cross-platform CPU usage, memory availability, and POSIX 1-minute load average.
 * Supports deterministic test overrides via SEEDSTUDIO_E2E_FORCE_LOAD,
 * SEEDSTUDIO_E2E_FORCE_CPU, and SEEDSTUDIO_E2E_FORCE_FREE_MB.
 * @param {boolean} skipDelay
 * @returns {Promise<{ loadAvg1m: number | null; cpuUsageRatio: number; freeMemBytes: number; totalMemBytes: number; usedMemRatio: number }>}
 */
async function sampleSystemLoad(skipDelay) {
  const forcedLoad = parseEnvNumber(process.env.SEEDSTUDIO_E2E_FORCE_LOAD);
  const forcedCpu = parseEnvNumber(process.env.SEEDSTUDIO_E2E_FORCE_CPU);
  const forcedFreeMb = parseEnvNumber(process.env.SEEDSTUDIO_E2E_FORCE_FREE_MB);

  let cpuUsageRatio = 0;
  if (forcedCpu !== null) {
    cpuUsageRatio = Math.max(0, Math.min(1, forcedCpu));
  } else if (!skipDelay) {
    const t0 = readCpuTotals();
    await delay(CPU_SAMPLE_WINDOW_MS);
    const t1 = readCpuTotals();
    const deltaTotal = t1.total - t0.total;
    const deltaIdle = t1.idle - t0.idle;
    if (deltaTotal > 0) {
      cpuUsageRatio = Math.max(0, Math.min(1, 1 - deltaIdle / deltaTotal));
    }
  }

  const totalMemBytes = os.totalmem();
  const freeMemBytes = forcedFreeMb !== null
    ? Math.max(0, forcedFreeMb * 1024 * 1024)
    : os.freemem();
  const usedMemRatio = totalMemBytes > 0
    ? Math.max(0, Math.min(1, 1 - freeMemBytes / totalMemBytes))
    : 0;

  // INVARIANT(SEED-001): Windows os.loadavg() always returns [0, 0, 0], so treat non-forced win32 loadavg as null and rely on CPU delta + memory guards.
  const loadAvg1m = forcedLoad !== null
    ? forcedLoad
    : process.platform === 'win32'
      ? null
      : (os.loadavg()[0] ?? 0);

  return { loadAvg1m, cpuUsageRatio, freeMemBytes, totalMemBytes, usedMemRatio };
}

/**
 * Appends one structured decision line to scripts/.e2e-audit.log.
 * @param {'ALLOWED' | 'ALLOWED-FULL' | 'REFUSED'} verdict
 * @param {'vitest' | 'playwright'} runner
 * @param {string} note
 * @param {{ loadAvg1m: number | null; cpuUsageRatio: number; freeMemBytes: number; usedMemRatio: number }} metrics
 * @param {string[]} rawArgs
 */
function writeAuditLog(verdict, runner, note, metrics, rawArgs) {
  mkdirSync(path.dirname(AUDIT_LOG), { recursive: true });
  const loadLabel = metrics.loadAvg1m !== null ? metrics.loadAvg1m.toFixed(2) : 'win-na';
  const cpuPct = Math.round(metrics.cpuUsageRatio * 100);
  const memPct = Math.round(metrics.usedMemRatio * 100);
  const freeMb = Math.round(metrics.freeMemBytes / (1024 * 1024));
  const line = `${new Date().toISOString()} platform=${process.platform} load=${loadLabel} cpu=${cpuPct}% mem=${memPct}% freeMB=${freeMb} verdict=${verdict} runner=${runner} ${note} :: ${rawArgs.join(' ')}\n`;
  appendFileSync(AUDIT_LOG, line, 'utf8');
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const parsed = parseRunnerArgs(rawArgs);
  const forcedFull = process.env.SEEDSTUDIO_FULL_E2E === '1';

  if (parsed.error) {
    const quick = await sampleSystemLoad(true);
    writeAuditLog('REFUSED', parsed.runner, parsed.error, quick, rawArgs);
    console.error(`Refused: ${parsed.error}`);
    process.exit(1);
  }

  const { runner, forwarded } = parsed;

  if (!hasTargetedFilter(forwarded) && !forcedFull) {
    const quick = await sampleSystemLoad(true);
    writeAuditLog('REFUSED', runner, 'full suite without SEEDSTUDIO_FULL_E2E=1', quick, rawArgs);
    console.error(
      'Refused: full E2E runs are reserved for CI (SEEDSTUDIO_FULL_E2E=1).\n'
      + 'Run a targeted test instead:\n'
      + '  node scripts/e2e-guard.mjs e2e/<spec>.test.ts -t "test name"\n'
      + '  node scripts/e2e-guard.mjs --runner=playwright <spec> -g "test name"',
    );
    process.exit(1);
  }

  const workerFlags = inspectWorkerFlags(forwarded);
  if (!forcedFull && workerFlags.invalidWorkerFlag !== null) {
    const quick = await sampleSystemLoad(true);
    writeAuditLog(
      'REFUSED',
      runner,
      `invalid worker flag "${workerFlags.invalidWorkerFlag}" (must match /^[1-9]\\d*$/)`,
      quick,
      rawArgs,
    );
    console.error(
      `Refused: invalid worker flag "${workerFlags.invalidWorkerFlag}". Local worker flags must be positive integers <= ${WORKER_LIMIT}.`,
    );
    process.exit(1);
  }
  if (!forcedFull && workerFlags.rejectFileParallelism) {
    const quick = await sampleSystemLoad(true);
    writeAuditLog(
      'REFUSED',
      runner,
      'fileParallelism enabled without SEEDSTUDIO_FULL_E2E=1',
      quick,
      rawArgs,
    );
    console.error('Refused: --fileParallelism=true is reserved for CI (SEEDSTUDIO_FULL_E2E=1).');
    process.exit(1);
  }
  if (workerFlags.maxRequestedWorkers !== null && workerFlags.maxRequestedWorkers > WORKER_LIMIT && !forcedFull) {
    const quick = await sampleSystemLoad(true);
    writeAuditLog(
      'REFUSED',
      runner,
      `requested workers=${workerFlags.maxRequestedWorkers} exceeds WORKER_LIMIT=${WORKER_LIMIT}`,
      quick,
      rawArgs,
    );
    console.error(
      `Refused: requested worker count (${workerFlags.maxRequestedWorkers}) exceeds local WORKER_LIMIT=${WORKER_LIMIT}.`,
    );
    process.exit(1);
  }

  const metrics = await sampleSystemLoad(false);
  /** @type {string[]} */
  const overloadReasons = [];
  if (metrics.loadAvg1m !== null && metrics.loadAvg1m >= LOAD_LIMIT) {
    overloadReasons.push(`loadavg=${metrics.loadAvg1m.toFixed(2)} >= ${LOAD_LIMIT}`);
  }
  if (metrics.cpuUsageRatio >= CPU_RATIO_LIMIT) {
    overloadReasons.push(`cpu=${Math.round(metrics.cpuUsageRatio * 100)}% >= ${Math.round(CPU_RATIO_LIMIT * 100)}%`);
  }
  if (metrics.usedMemRatio >= MEM_RATIO_LIMIT) {
    overloadReasons.push(`mem=${Math.round(metrics.usedMemRatio * 100)}% >= ${Math.round(MEM_RATIO_LIMIT * 100)}%`);
  }
  if (metrics.freeMemBytes < MIN_FREE_MEM_BYTES) {
    overloadReasons.push(`freeMB=${Math.round(metrics.freeMemBytes / (1024 * 1024))} < ${MIN_FREE_MEM_BYTES / (1024 * 1024)}`);
  }

  if (overloadReasons.length > 0) {
    const reason = overloadReasons.join('; ');
    writeAuditLog('REFUSED', runner, `host overload (${reason})`, metrics, rawArgs);
    console.error(`Refused: host resource guard triggered (${reason}). Wait until the machine is quieter or run in CI.`);
    process.exit(1);
  }

  const finalArgs = [...forwarded];
  if (runner === 'vitest') {
    if (!workerFlags.hasWorkerFlag && !forcedFull) {
      finalArgs.push(`--maxWorkers=${WORKER_LIMIT}`);
    }
    if (!workerFlags.hasFileParallelismFlag && !forcedFull) {
      finalArgs.push('--fileParallelism=false');
    }
  } else if (!workerFlags.hasWorkerFlag && !forcedFull) {
    finalArgs.push(`--workers=${WORKER_LIMIT}`);
  }

  writeAuditLog(
    forcedFull ? 'ALLOWED-FULL' : 'ALLOWED',
    runner,
    forcedFull ? 'explicit SEEDSTUDIO_FULL_E2E=1' : 'targeted run',
    metrics,
    rawArgs,
  );

  /** @type {NodeJS.ProcessEnv} */
  const childEnv = {
    ...process.env,
    SEEDSTUDIO_MAX_CONTEXTS: forcedFull && process.env.SEEDSTUDIO_MAX_CONTEXTS
      ? process.env.SEEDSTUDIO_MAX_CONTEXTS
      : String(WORKER_LIMIT),
  };

  if (runner === 'vitest') {
    const hasConfig = finalArgs.some((arg) => arg === '--config' || arg === '-c' || arg.startsWith('--config='));
    const vitestArgs = hasConfig
      ? [VITEST_ENTRY, 'run', ...finalArgs]
      : [VITEST_ENTRY, 'run', '--config', 'e2e/vitest.config.ts', ...finalArgs];
    const result = spawnSync(process.execPath, vitestArgs, {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      env: childEnv,
    });
    process.exit(result.status ?? 1);
  }

  const playwrightCli = path.join(REPO_ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  if (existsSync(playwrightCli)) {
    const result = spawnSync(process.execPath, [playwrightCli, 'test', ...finalArgs], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      env: childEnv,
    });
    if (result.error) {
      console.error(`Failed to launch Playwright CLI: ${result.error.message}`);
    }
    process.exit(result.status ?? 1);
  }

  const execDir = path.dirname(process.execPath);
  const corepackCandidates = [
    path.join(execDir, 'node_modules', 'corepack', 'dist', 'corepack.js'),
    path.resolve(execDir, '..', 'lib', 'node_modules', 'corepack', 'dist', 'corepack.js'),
  ];
  const corepackJs = corepackCandidates.find((candidate) => existsSync(candidate));
  const result = corepackJs
    ? spawnSync(process.execPath, [corepackJs, 'pnpm', 'exec', 'playwright', 'test', ...finalArgs], {
        cwd: REPO_ROOT,
        stdio: 'inherit',
        env: childEnv,
      })
    : spawnSync(process.platform === 'win32' ? 'corepack.cmd' : 'corepack', ['pnpm', 'exec', 'playwright', 'test', ...finalArgs], {
        cwd: REPO_ROOT,
        stdio: 'inherit',
        env: childEnv,
        shell: process.platform === 'win32',
      });
  if (result.error) {
    console.error(`Failed to launch Playwright runner: ${result.error.message}`);
  }
  process.exit(result.status ?? 1);
}

await main();
