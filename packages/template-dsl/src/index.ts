import type { FreeformDocument } from '@seedstudio/canvas-engine';
import type { LocaleId, RatioId } from './schemas/primitives.js';

export {
  FREEFORM_DOCUMENT_VERSION,
  FREEFORM_NODE_TYPES,
  normalizeFreeformDocument,
  reduceFreeformDocument,
  type FreeformAction,
  type FreeformDocument,
  type FreeformSceneNode,
  type FreeformSlide,
} from '@seedstudio/canvas-engine';
export * from './schemas/index.js';
export * from './safeRecord.js';
export * from './ratioRule.js';
export * from './textFit.js';
export * from './auditContext.js';
export * from './compiler.js';
export * from './register.js';
export * from './frameworks/index.js';

export interface CompiledTemplateStub {
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly documentV44: FreeformDocument | null;
}
