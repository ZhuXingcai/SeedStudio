import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { removeBackground } from '@imgly/background-removal-node';
import sharp from 'sharp';
import { MediaAssetError, type AlphaBounds } from './types';

/** Options controlling local key-free ONNX background removal. */
export interface RemoveBackgroundOptions {
  readonly outputPath?: string | undefined;
  readonly model?: 'small' | 'medium' | undefined;
  readonly alphaThreshold?: number | undefined;
  readonly snapOpaqueThreshold?: number | undefined;
  readonly snapTransparentThreshold?: number | undefined;
  readonly trimToAlphaBounds?: boolean | undefined;
  readonly preserveOriginalRgb?: boolean | undefined;
}

/** Output summary returned by `removeBackgroundLocal`. */
export interface RemoveBackgroundResult {
  readonly cutoutPath: string;
  readonly width: number;
  readonly height: number;
  readonly alphaBounds: AlphaBounds;
  readonly opaquePixelRatio: number;
}

/**
 * Resolves the `file://` directory URL containing `@imgly/background-removal-node`
 * bundled ONNX models and `resources.json`.
 */
export function resolveImglyPublicPath(): string {
  // INVARIANT(SEED-008): @imgly/background-removal-node exports only ".", never "./package.json".
  const require = createRequire(import.meta.url);
  const entryPath = require.resolve('@imgly/background-removal-node');
  const distDir = path.dirname(entryPath);
  const resourcesPath = path.join(distDir, 'resources.json');

  if (!fsSync.existsSync(resourcesPath)) {
    throw new MediaAssetError(
      'MODEL_ASSET_MISSING',
      `Expected @imgly resources.json at "${resourcesPath}"`,
    );
  }

  const dirWithSlash = distDir.endsWith(path.sep) ? distDir : `${distDir}${path.sep}`;
  return pathToFileURL(dirWithSlash).href;
}

/** Computes the tight bounding box of pixels whose alpha meets `threshold`. */
export function computeAlphaBounds(
  rawRgba: Buffer | Uint8Array,
  width: number,
  height: number,
  threshold = 16,
): AlphaBounds {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const alpha = rawRgba[(rowOffset + x) * 4 + 3] ?? 0;
      if (alpha >= threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    throw new MediaAssetError(
      'EMPTY_CUTOUT',
      `Segmented cutout mask has no foreground pixels at alpha >= ${threshold}`,
    );
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

function defaultCutoutPath(inputPath: string): string {
  const parsed = path.parse(inputPath);
  return path.join(parsed.dir, `${parsed.name}.cutout.png`);
}

/**
 * Performs local key-free subject segmentation via `@imgly/background-removal-node`
 * while preserving original oriented RGB pixels bit-for-bit on opaque foreground regions.
 */
export async function removeBackgroundLocal(
  inputPath: string,
  options?: RemoveBackgroundOptions,
): Promise<RemoveBackgroundResult> {
  const model = options?.model ?? 'medium';
  const alphaThreshold = options?.alphaThreshold ?? 16;
  const snapOpaqueThreshold = options?.snapOpaqueThreshold ?? 245;
  const snapTransparentThreshold = options?.snapTransparentThreshold ?? 8;
  const preserveOriginalRgb = options?.preserveOriginalRgb !== false;
  const trimToAlphaBounds = options?.trimToAlphaBounds === true;

  // INVARIANT(SEED-008): Single sharp@~0.32.4 process avoids libvips 0xC0000005 ABI collision; pre-rotating and wrapping as image/png Blob normalizes EXIF and Windows paths.
  let origRaw: Buffer;
  let origInfo: sharp.OutputInfo;
  try {
    const decoded = await sharp(inputPath)
      .rotate()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    origRaw = decoded.data;
    origInfo = decoded.info;
  } catch (error) {
    if (error instanceof MediaAssetError) {
      throw error;
    }
    throw new MediaAssetError('INVALID_INPUT', `Failed to read input image "${inputPath}"`, {
      cause: error,
    });
  }

  const width = origInfo.width;
  const height = origInfo.height;
  if (width <= 0 || height <= 0) {
    throw new MediaAssetError('INVALID_INPUT', `Input image "${inputPath}" has invalid dimensions`);
  }

  const normalizedPng = await sharp(origRaw, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();

  const publicPath = resolveImglyPublicPath();
  const inputBlob = new Blob([new Uint8Array(normalizedPng)], { type: 'image/png' });

  const resultBlob = await removeBackground(inputBlob, {
    publicPath,
    model,
    output: { format: 'image/png' },
  });

  const resultPngBuffer = Buffer.from(await resultBlob.arrayBuffer());
  const { data: maskRaw, info: maskInfo } = await sharp(resultPngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const alignedMaskRaw =
    maskInfo.width === width && maskInfo.height === height
      ? maskRaw
      : await sharp(maskRaw, {
          raw: { width: maskInfo.width, height: maskInfo.height, channels: 4 },
        })
          .resize(width, height, { fit: 'fill' })
          .raw()
          .toBuffer();

  const pixelCount = width * height;
  const finalRgba = Buffer.allocUnsafe(pixelCount * 4);
  let opaqueCount = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    let alpha = alignedMaskRaw[offset + 3] ?? 0;

    // INVARIANT(SEED-008): @imgly float32*255 caps foreground alpha at 254; snap >=245 to 255 to avoid bleed.
    if (alpha >= snapOpaqueThreshold) {
      alpha = 255;
    } else if (alpha <= snapTransparentThreshold) {
      alpha = 0;
    }

    if (alpha === 255) {
      opaqueCount += 1;
    }

    if (alpha === 0) {
      finalRgba[offset] = 0;
      finalRgba[offset + 1] = 0;
      finalRgba[offset + 2] = 0;
      finalRgba[offset + 3] = 0;
    } else if (preserveOriginalRgb) {
      finalRgba[offset] = origRaw[offset] ?? 0;
      finalRgba[offset + 1] = origRaw[offset + 1] ?? 0;
      finalRgba[offset + 2] = origRaw[offset + 2] ?? 0;
      finalRgba[offset + 3] = alpha;
    } else {
      finalRgba[offset] = alignedMaskRaw[offset] ?? 0;
      finalRgba[offset + 1] = alignedMaskRaw[offset + 1] ?? 0;
      finalRgba[offset + 2] = alignedMaskRaw[offset + 2] ?? 0;
      finalRgba[offset + 3] = alpha;
    }
  }

  const fullBounds = computeAlphaBounds(finalRgba, width, height, alphaThreshold);
  const cutoutPath = options?.outputPath ?? defaultCutoutPath(inputPath);
  await fs.mkdir(path.dirname(cutoutPath), { recursive: true });

  let finalWidth = width;
  let finalHeight = height;
  let finalBounds = fullBounds;

  if (trimToAlphaBounds) {
    const trimmed = sharp(finalRgba, {
      raw: { width, height, channels: 4 },
    }).extract({
      left: fullBounds.x,
      top: fullBounds.y,
      width: fullBounds.width,
      height: fullBounds.height,
    });

    const trimmedRaw = await trimmed.raw().toBuffer({ resolveWithObject: true });
    finalWidth = trimmedRaw.info.width;
    finalHeight = trimmedRaw.info.height;
    finalBounds = computeAlphaBounds(trimmedRaw.data, finalWidth, finalHeight, alphaThreshold);

    await sharp(trimmedRaw.data, {
      raw: { width: finalWidth, height: finalHeight, channels: 4 },
    })
      .png()
      .toFile(cutoutPath);
  } else {
    await sharp(finalRgba, {
      raw: { width, height, channels: 4 },
    })
      .png()
      .toFile(cutoutPath);
  }

  return {
    cutoutPath,
    width: finalWidth,
    height: finalHeight,
    alphaBounds: finalBounds,
    opaquePixelRatio: opaqueCount / pixelCount,
  };
}

/**
 * Crops excess transparent padding around an existing alpha PNG to its tight foreground bounding box,
 * preventing subjects from shrinking or floating inside responsive template slots.
 */
export async function trimCutoutTransparentPadding(
  inputPath: string,
  outputPath?: string,
  alphaThreshold = 16,
): Promise<RemoveBackgroundResult> {
  const { data, info } = await sharp(inputPath)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const fullBounds = computeAlphaBounds(data, info.width, info.height, alphaThreshold);
  const trimmedRaw = await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .extract({
      left: fullBounds.x,
      top: fullBounds.y,
      width: fullBounds.width,
      height: fullBounds.height,
    })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let opaqueCount = 0;
  const pixelCount = trimmedRaw.info.width * trimmedRaw.info.height;
  for (let i = 0; i < pixelCount; i += 1) {
    if ((trimmedRaw.data[i * 4 + 3] ?? 0) >= 245) {
      opaqueCount += 1;
    }
  }

  const targetPath = outputPath ?? defaultCutoutPath(inputPath);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await sharp(trimmedRaw.data, {
    raw: { width: trimmedRaw.info.width, height: trimmedRaw.info.height, channels: 4 },
  })
    .png()
    .toFile(targetPath);

  return {
    cutoutPath: targetPath,
    width: trimmedRaw.info.width,
    height: trimmedRaw.info.height,
    alphaBounds: computeAlphaBounds(
      trimmedRaw.data,
      trimmedRaw.info.width,
      trimmedRaw.info.height,
      alphaThreshold,
    ),
    opaquePixelRatio: pixelCount > 0 ? opaqueCount / pixelCount : 0,
  };
}
