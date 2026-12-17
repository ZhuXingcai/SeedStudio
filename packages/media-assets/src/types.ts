import { z } from 'zod';

/** Supported aspect ratio identifiers across SeedStudio. */
export const ASPECT_RATIO_IDS = ['1:1', '4:5', '9:16', '16:9'] as const;
export const AspectRatioIdSchema = z.enum(ASPECT_RATIO_IDS);
export type AspectRatioId = z.infer<typeof AspectRatioIdSchema>;

/** Canonical pixel dimensions for each supported aspect ratio. */
export const ASPECT_RATIO_DIMENSIONS: Readonly<
  Record<AspectRatioId, { readonly width: number; readonly height: number }>
> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

/** Canonical numeric aspect ratios (`width / height`). */
export const ASPECT_RATIO_VALUES: Readonly<Record<AspectRatioId, number>> = {
  '1:1': 1,
  '4:5': 1080 / 1350,
  '9:16': 1080 / 1920,
  '16:9': 1920 / 1080,
};

/** Tight bounding box enclosing non-transparent foreground pixels. */
export const AlphaBoundsSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type AlphaBounds = z.infer<typeof AlphaBoundsSchema>;

/** Orientation-aware image metadata returned by `inspectImage`. */
export interface ImageMetadata {
  readonly width: number;
  readonly height: number;
  readonly format: string;
  readonly channels: number;
  readonly hasAlpha: boolean;
  readonly aspectRatio: number;
  readonly orientation?: number | undefined;
}

/** Validation constraints enforced by `validateImageAsset`. */
export interface ImageValidationConstraints {
  readonly allowedFormats?: readonly string[] | undefined;
  readonly minWidth?: number | undefined;
  readonly minHeight?: number | undefined;
  readonly maxWidth?: number | undefined;
  readonly maxHeight?: number | undefined;
  readonly expectedAspectRatio?: AspectRatioId | number | undefined;
  readonly aspectTolerance?: number | undefined;
  readonly requireAlpha?: boolean | undefined;
}

/** Result returned by `validateImageAsset`. */
export interface ImageValidationResult {
  readonly valid: boolean;
  readonly metadata: ImageMetadata | null;
  readonly errors: readonly string[];
}

/** Supported asset classifications inside the media registry. */
export const ASSET_KINDS = [
  'subject-raw',
  'subject-cutout',
  'scene-background',
  'composited-scene',
  'generated',
] as const;
export const AssetKindSchema = z.enum(ASSET_KINDS);
export type AssetKind = z.infer<typeof AssetKindSchema>;

/** Validated reference to an image asset on disk. */
export const AssetRefSchema = z.object({
  id: z.string().min(1),
  kind: AssetKindSchema,
  path: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.string().min(1),
  mimeType: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  hasAlpha: z.boolean(),
  alphaBounds: AlphaBoundsSchema.optional(),
  aspectRatio: AspectRatioIdSchema.optional(),
  sourceAssetId: z.string().min(1).optional(),
  providerId: z.string().min(1).optional(),
  tags: z.array(z.string()).optional(),
  createdAt: z.string().min(1),
});

/** Registered image asset metadata record. */
export interface AssetRef {
  readonly id: string;
  readonly kind: AssetKind;
  readonly path: string;
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
  readonly format: string;
  readonly mimeType: string;
  readonly bytes: number;
  readonly hasAlpha: boolean;
  readonly alphaBounds?: AlphaBounds | undefined;
  readonly aspectRatio?: AspectRatioId | undefined;
  readonly sourceAssetId?: string | undefined;
  readonly providerId?: string | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly createdAt: string;
}

/** Input brief passed to BYO-Agent or BYOK `AssetProvider` adapters. */
export const AssetBriefSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  aspectRatio: AspectRatioIdSchema,
  sceneSlot: z.string().min(1).optional(),
  styleHint: z.string().min(1).optional(),
  safeAreaHint: z.string().min(1).optional(),
  targetWidth: z.number().int().positive().optional(),
  targetHeight: z.number().int().positive().optional(),
  seed: z.number().int().optional(),
});

/** Brief describing a base scene image to generate. */
export interface AssetBrief {
  readonly id: string;
  readonly prompt: string;
  readonly aspectRatio: AspectRatioId;
  readonly sceneSlot?: string | undefined;
  readonly styleHint?: string | undefined;
  readonly safeAreaHint?: string | undefined;
  readonly targetWidth?: number | undefined;
  readonly targetHeight?: number | undefined;
  readonly seed?: number | undefined;
}

/** Generated asset descriptor returned by an `AssetProvider`. */
export interface GeneratedAsset {
  readonly path: string;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly mimeType?: string | undefined;
  readonly providerId?: string | undefined;
  readonly seed?: number | undefined;
  readonly metadata?: Readonly<Record<string, unknown>> | undefined;
}

/** Pluggable BYOK or local image generation provider contract. */
export interface AssetProvider {
  readonly id: string;
  generate(brief: AssetBrief, signal?: AbortSignal): Promise<GeneratedAsset>;
}

/** Error raised by `@seedstudio/media-assets`. */
export class MediaAssetError extends Error {
  readonly code:
    | 'INVALID_INPUT'
    | 'VALIDATION_FAILED'
    | 'EMPTY_CUTOUT'
    | 'MODEL_ASSET_MISSING'
    | 'NOT_FOUND'
    | 'PROVIDER_ERROR';

  constructor(
    code: MediaAssetError['code'],
    message: string,
    options?: { readonly cause?: unknown | undefined },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'MediaAssetError';
    this.code = code;
  }
}
