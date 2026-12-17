import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { getRepoRoot, resolveCliEntryPath } from './liveGate.js';

export interface CliRunOptions {
  readonly cwd?: string | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface CliRunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly json: unknown;
}

function tryParseJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const lines = trimmed.split(/\r?\n/).reverse();
    for (const line of lines) {
      const candidate = line.trim();
      if (candidate.startsWith('{') || candidate.startsWith('[')) {
        try {
          return JSON.parse(candidate) as unknown;
        } catch {
          continue;
        }
      }
    }
    return null;
  }
}

/**
 * Executes the external SeedStudio CLI entrypoint in a child Node process and
 * returns captured stdout, stderr, exit code, duration, and parsed JSON output.
 */
export async function runCli(
  args: readonly string[],
  options: CliRunOptions = {},
): Promise<CliRunResult> {
  const entryPath = resolveCliEntryPath();
  const cwd = options.cwd ?? getRepoRoot();
  const timeoutMs = options.timeoutMs ?? 60_000;
  const startedAt = performance.now();

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...(options.env ?? {}),
  };

  return new Promise<CliRunResult>((resolve, reject) => {
    const child = spawn(process.execPath, [entryPath, ...args], {
      cwd,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      signal: AbortSignal.timeout(timeoutMs),
    });

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutChunks.push(chunk);
    });
    child.stderr.on('data', (chunk: string) => {
      stderrChunks.push(chunk);
    });

    child.on('error', (error: Error) => {
      reject(error);
    });

    child.on('close', (code: number | null) => {
      const stdout = stdoutChunks.join('');
      const stderr = stderrChunks.join('');
      resolve({
        exitCode: code ?? 1,
        stdout,
        stderr,
        durationMs: Math.round(performance.now() - startedAt),
        json: tryParseJson(stdout),
      });
    });
  });
}

/** Runs `seedstudio template register --html <path> [--ratios ...] [--json]`. */
export function cliTemplateRegister(
  params: {
    readonly htmlPath: string;
    readonly ratios?: readonly string[] | undefined;
    readonly json?: boolean | undefined;
    readonly extraArgs?: readonly string[] | undefined;
  },
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['template', 'register', '--html', params.htmlPath];
  if (params.ratios && params.ratios.length > 0) {
    args.push('--ratios', params.ratios.join(','));
  }
  if (params.extraArgs) args.push(...params.extraArgs);
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}

/** Runs `seedstudio template list [--mode ...] [--ratio ...] [--json]`. */
export function cliTemplateList(
  params: {
    readonly mode?: 'matrix' | 'series' | undefined;
    readonly ratio?: string | undefined;
    readonly json?: boolean | undefined;
  } = {},
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['template', 'list'];
  if (params.mode) args.push('--mode', params.mode);
  if (params.ratio) args.push('--ratio', params.ratio);
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}

/** Runs `seedstudio batch plan --mode <mode> --config <path> [--json]`. */
export function cliBatchPlan(
  params: {
    readonly mode: 'matrix' | 'series';
    readonly configPath: string;
    readonly json?: boolean | undefined;
  },
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['batch', 'plan', '--mode', params.mode, '--config', params.configPath];
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}

/** Runs `seedstudio batch attach --batch <id> --assets <paths...> [--json]`. */
export function cliBatchAttach(
  params: {
    readonly batchId: string;
    readonly assets: readonly string[];
    readonly json?: boolean | undefined;
  },
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['batch', 'attach', '--batch', params.batchId, '--assets', ...params.assets];
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}

/** Runs `seedstudio batch run --batch <id> [--retry-failed-only] [--json]`. */
export function cliBatchRun(
  params: {
    readonly batchId: string;
    readonly retryFailedOnly?: boolean | undefined;
    readonly json?: boolean | undefined;
  },
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['batch', 'run', '--batch', params.batchId];
  if (params.retryFailedOnly) args.push('--retry-failed-only');
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}

/** Runs `seedstudio batch audit --batch <id> [--json]`. */
export function cliBatchAudit(
  params: {
    readonly batchId: string;
    readonly json?: boolean | undefined;
  },
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['batch', 'audit', '--batch', params.batchId];
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}

/** Runs `seedstudio batch export --batch <id> --out <dir> [--json]`. */
export function cliBatchExport(
  params: {
    readonly batchId: string;
    readonly outDir: string;
    readonly json?: boolean | undefined;
  },
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['batch', 'export', '--batch', params.batchId, '--out', params.outDir];
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}

/** Runs `seedstudio eval run --out <dir> [--json]`. */
export function cliEvalRun(
  params: {
    readonly outDir: string;
    readonly json?: boolean | undefined;
    readonly extraArgs?: readonly string[] | undefined;
  },
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['eval', 'run', '--out', params.outDir];
  if (params.extraArgs) args.push(...params.extraArgs);
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}

/** Runs `seedstudio check --file <path> [--json]`. */
export function cliCheck(
  params: {
    readonly filePath: string;
    readonly json?: boolean | undefined;
  },
  options?: CliRunOptions,
): Promise<CliRunResult> {
  const args = ['check', '--file', params.filePath];
  if (params.json !== false) args.push('--json');
  return runCli(args, options);
}
