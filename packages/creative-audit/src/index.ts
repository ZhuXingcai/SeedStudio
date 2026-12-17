import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { RatioId } from '@seedstudio/template-dsl';

export { LAYOUT_ISSUE_KINDS } from '@seedstudio/canvas-engine';
export {
  browserMaxContexts,
  checkDocument,
  closeSharedBrowser,
  configureSharedBrowserPool,
  renderDocument,
  renderHtmlNative,
  renderPreviews,
  type CheckResult,
  type CheckSuccess,
  type RenderHtmlNativeOptions,
  type RenderHtmlNativeResult,
  type RenderOptions,
  type RenderPreview,
  type RenderResult,
} from '@seedstudio/canvas-engine/render-node';
export * from './rules.js';
export * from './auditContext.js';
export * from './marketingRules.js';
export * from './auditor.js';
export * from './contactSheet.js';
export * from './evalFixtures.js';
export * from './evalRunner.js';

export interface AuditTarget {
  readonly ratio: RatioId;
}

export interface EncodedImagePayload {
  readonly data: string;
  readonly mimeType: 'image/png' | 'image/jpeg';
}

/** Read a rendered PNG or JPEG image artifact from disk as base64 for MCP image blocks. */
export async function readImageArtifactBase64(filePath: string): Promise<EncodedImagePayload> {
  const bytes = await readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mimeType: 'image/png' | 'image/jpeg' =
    ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
  return {
    data: bytes.toString('base64'),
    mimeType,
  };
}
