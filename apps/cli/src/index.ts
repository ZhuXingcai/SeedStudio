import type { BatchMode } from '@seedstudio/orchestrator';
import { bootstrapCliMain, DEFAULT_CLI_IO, runCli, type CliIo } from './cli.js';

export interface CliSummary {
  readonly mode: BatchMode;
  readonly ok: boolean;
}

/** CLI package health summary preserved for downstream callers. */
export function getCliStubInfo(): CliSummary {
  return { mode: 'matrix', ok: true };
}

export { DEFAULT_CLI_IO, runCli, type CliIo };

bootstrapCliMain();
