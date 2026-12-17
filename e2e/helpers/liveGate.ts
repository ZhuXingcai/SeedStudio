import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export type LiveSurface = 'cli' | 'mcp' | 'web' | 'docker' | 'eval';

const HELPERS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HELPERS_DIR, '..', '..');

/** Returns the absolute SeedStudio repository root path. */
export function getRepoRoot(): string {
  return REPO_ROOT;
}

/** Returns true when Mode B live surface E2E execution is explicitly enabled. */
export function isLiveE2eFlagEnabled(): boolean {
  return process.env.SEEDSTUDIO_E2E_RUN_LIVE === '1';
}

/** Resolves the built or configured CLI entrypoint path when present. */
export function resolveCliEntryPath(): string {
  const override = process.env.SEEDSTUDIO_CLI_ENTRY?.trim();
  if (override) return path.resolve(override);
  return path.join(REPO_ROOT, 'apps', 'cli', 'dist', 'index.mjs');
}

/** Resolves the built or configured MCP server entrypoint path when present. */
export function resolveMcpEntryPath(): string {
  const override = process.env.SEEDSTUDIO_MCP_ENTRY?.trim();
  if (override) return path.resolve(override);
  return path.join(REPO_ROOT, 'apps', 'mcp-server', 'dist', 'index.mjs');
}

/** Resolves the live Review Dashboard HTTP URL when configured. */
export function resolveWebBaseUrl(): string | null {
  const url = process.env.SEEDSTUDIO_WEB_URL?.trim();
  return url && url.length > 0 ? url : null;
}

/**
 * Checks whether an opaque-box live surface is enabled for Mode B E2E execution.
 * Never imports internal workspace source files; checks explicit env flags and
 * external built entrypoints / configured HTTP endpoints only.
 */
export function isLiveSurfaceEnabled(surface: LiveSurface): boolean {
  if (!isLiveE2eFlagEnabled()) return false;
  switch (surface) {
    case 'cli':
    case 'eval':
      return existsSync(resolveCliEntryPath());
    case 'mcp':
      return existsSync(resolveMcpEntryPath());
    case 'web':
      return resolveWebBaseUrl() !== null;
    case 'docker':
      return (
        process.env.SEEDSTUDIO_E2E_RUN_DOCKER === '1'
        && existsSync(path.join(REPO_ROOT, 'Dockerfile'))
      );
  }
}

/** Returns a human-readable diagnostic explaining why a live surface is gated. */
export function describeLiveSurfaceGate(surface: LiveSurface): string {
  if (!isLiveE2eFlagEnabled()) {
    return 'Mode B gated: set SEEDSTUDIO_E2E_RUN_LIVE=1 after building M4/M5 targets.';
  }
  switch (surface) {
    case 'cli':
    case 'eval':
      return `CLI dist missing at ${resolveCliEntryPath()} (build apps/cli or set SEEDSTUDIO_CLI_ENTRY).`;
    case 'mcp':
      return `MCP dist missing at ${resolveMcpEntryPath()} (build apps/mcp-server or set SEEDSTUDIO_MCP_ENTRY).`;
    case 'web':
      return 'SEEDSTUDIO_WEB_URL is not configured for live Web Review Dashboard tests.';
    case 'docker':
      return 'Docker smoke requires SEEDSTUDIO_E2E_RUN_DOCKER=1 and Dockerfile at repo root.';
  }
}
