import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import sharp from 'sharp';
import {
  ASPECT_RATIO_VALUES,
  MediaAssetError,
  type ImageMetadata,
  type ImageValidationConstraints,
  type ImageValidationResult,
} from './types';

const DEFAULT_ALLOWED_FORMATS: readonly string[] = ['png', 'jpeg', 'webp', 'tiff', 'avif'];
const DEFAULT_ASPECT_TOLERANCE = 0.03;

/** Inspects an image on disk and reports EXIF-orientation-normalized dimensions. */
export async function inspectImage(inputPath: string): Promise<ImageMetadata> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(inputPath).metadata();
  } catch (error) {
    throw new MediaAssetError('INVALID_INPUT', `Failed to read image metadata from "${inputPath}"`, {
      cause: error,
    });
  }

  const rawWidth = meta.width ?? 0;
  const rawHeight = meta.height ?? 0;
  if (rawWidth <= 0 || rawHeight <= 0) {
    throw new MediaAssetError('INVALID_INPUT', `Image "${inputPath}" has invalid dimensions`);
  }

  const orientation = meta.orientation;
  const swapsAxes = orientation !== undefined && orientation >= 5 && orientation <= 8;
  const width = swapsAxes ? rawHeight : rawWidth;
  const height = swapsAxes ? rawWidth : rawHeight;
  const format = (meta.format ?? 'unknown').toLowerCase();
  const channels = meta.channels ?? 0;
  const hasAlpha = Boolean(meta.hasAlpha);

  return {
    width,
    height,
    format,
    channels,
    hasAlpha,
    aspectRatio: width / height,
    ...(orientation !== undefined ? { orientation } : {}),
  };
}

/** Computes the lowercase hex SHA-256 digest for a file on disk. */
export async function computeSha256(filePath: string): Promise<string> {
  const buf = await fs.readFile(filePath);
  return createHash('sha256').update(buf).digest('hex');
}

/** Validates an image file against format, pixel dimension, alpha, and aspect constraints. */
export async function validateImageAsset(
  inputPath: string,
  constraints?: ImageValidationConstraints,
): Promise<ImageValidationResult> {
  let metadata: ImageMetadata;
  try {
    metadata = await inspectImage(inputPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { valid: false, metadata: null, errors: [message] };
  }

  const errors: string[] = [];
  const allowedFormats = constraints?.allowedFormats ?? DEFAULT_ALLOWED_FORMATS;
  if (!allowedFormats.map((fmt) => fmt.toLowerCase()).includes(metadata.format)) {
    errors.push(
      `Unsupported image format "${metadata.format}"; allowed: ${allowedFormats.join(', ')}`,
    );
  }

  if (constraints?.minWidth !== undefined && metadata.width < constraints.minWidth) {
    errors.push(`Image width ${metadata.width}px is below minWidth ${constraints.minWidth}px`);
  }
  if (constraints?.minHeight !== undefined && metadata.height < constraints.minHeight) {
    errors.push(`Image height ${metadata.height}px is below minHeight ${constraints.minHeight}px`);
  }
  if (constraints?.maxWidth !== undefined && metadata.width > constraints.maxWidth) {
    errors.push(`Image width ${metadata.width}px exceeds maxWidth ${constraints.maxWidth}px`);
  }
  if (constraints?.maxHeight !== undefined && metadata.height > constraints.maxHeight) {
    errors.push(`Image height ${metadata.height}px exceeds maxHeight ${constraints.maxHeight}px`);
  }
  if (constraints?.requireAlpha && !metadata.hasAlpha) {
    errors.push('Image is required to have an alpha channel');
  }

  if (constraints?.expectedAspectRatio !== undefined) {
    const targetRatio =
      typeof constraints.expectedAspectRatio === 'number'
        ? constraints.expectedAspectRatio
        : ASPECT_RATIO_VALUES[constraints.expectedAspectRatio];
    const tolerance = constraints.aspectTolerance ?? DEFAULT_ASPECT_TOLERANCE;
    const relativeDiff = Math.abs(metadata.aspectRatio - targetRatio) / targetRatio;
    if (relativeDiff > tolerance) {
      errors.push(
        `Aspect ratio ${metadata.aspectRatio.toFixed(4)} deviates from expected ${targetRatio.toFixed(4)} by ${(relativeDiff * 100).toFixed(2)}% (max ${(tolerance * 100).toFixed(2)}%)`,
      );
    }
  }

  return {
    valid: errors.length === 0,
    metadata,
    errors,
  };
}

/** Validates an image asset and throws `MediaAssetError` on any constraint violation. */
export async function assertValidImageAsset(
  inputPath: string,
  constraints?: ImageValidationConstraints,
): Promise<ImageMetadata> {
  const result = await validateImageAsset(inputPath, constraints);
  if (!result.valid || !result.metadata) {
    throw new MediaAssetError(
      'VALIDATION_FAILED',
      `Image validation failed for "${inputPath}": ${result.errors.join('; ')}`,
    );
  }
  return result.metadata;
}
