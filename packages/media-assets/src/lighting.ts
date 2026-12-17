import sharp from 'sharp';
import { MediaAssetError } from './types';

export type LightingDirection =
  | 'top-left'
  | 'top-right'
  | 'side-left'
  | 'side-right'
  | 'front-soft';

export type ColorTemperatureBand = 'warm' | 'neutral' | 'cool';

/** Deterministic lighting and color-temperature profile extracted from a subject photo or cutout. */
export interface SubjectLightingProfile {
  readonly temperatureBand: ColorTemperatureBand;
  readonly estimatedKelvin: number;
  readonly direction: LightingDirection;
  readonly suggestedShadowAngleDeg: number;
  readonly dominantHex: string;
  readonly promptGuidance: string;
}

function toHexByte(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0');
}

function directionGuidance(direction: LightingDirection): {
  readonly phrase: string;
  readonly shadowAngleDeg: number;
} {
  switch (direction) {
    case 'top-right':
      return { phrase: 'key light from upper-right casting soft shadows toward lower-left', shadowAngleDeg: -35 };
    case 'top-left':
      return { phrase: 'key light from upper-left casting soft shadows toward lower-right', shadowAngleDeg: 35 };
    case 'side-right':
      return { phrase: 'directional side light from the right casting soft shadows to the left', shadowAngleDeg: -48 };
    case 'side-left':
      return { phrase: 'directional side light from the left casting soft shadows to the right', shadowAngleDeg: 48 };
    case 'front-soft':
      return { phrase: 'soft diffused front studio lighting with subtle centered contact shadow', shadowAngleDeg: -10 };
  }
}

/**
 * Analyzes foreground pixels of a product image or alpha cutout to estimate
 * color temperature and primary light direction for scene-brief and shadow alignment.
 */
export async function analyzeSubjectLighting(imagePath: string): Promise<SubjectLightingProfile> {
  let raw: Buffer;
  let width: number;
  let height: number;

  try {
    const decoded = await sharp(imagePath)
      .rotate()
      .resize(96, 96, { fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    raw = decoded.data;
    width = decoded.info.width;
    height = decoded.info.height;
  } catch (error) {
    throw new MediaAssetError('INVALID_INPUT', `Failed to analyze lighting for "${imagePath}"`, {
      cause: error,
    });
  }

  let count = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let leftLuma = 0;
  let leftCount = 0;
  let rightLuma = 0;
  let rightCount = 0;
  let topLuma = 0;
  let topCount = 0;
  let bottomLuma = 0;
  let bottomCount = 0;

  const midX = width / 2;
  const midY = height / 2;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const alpha = raw[offset + 3] ?? 0;
      if (alpha < 32) continue;

      const r = raw[offset] ?? 0;
      const g = raw[offset + 1] ?? 0;
      const b = raw[offset + 2] ?? 0;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      count += 1;
      sumR += r;
      sumG += g;
      sumB += b;

      if (x < midX) {
        leftLuma += luma;
        leftCount += 1;
      } else {
        rightLuma += luma;
        rightCount += 1;
      }

      if (y < midY) {
        topLuma += luma;
        topCount += 1;
      } else {
        bottomLuma += luma;
        bottomCount += 1;
      }
    }
  }

  if (count === 0) {
    throw new MediaAssetError('EMPTY_CUTOUT', `No visible pixels found in "${imagePath}"`);
  }

  const meanR = sumR / count;
  const meanG = sumG / count;
  const meanB = sumB / count;
  const meanLuma = Math.max(1, 0.299 * meanR + 0.587 * meanG + 0.114 * meanB);
  const warmthIndex = (meanR - meanB) / meanLuma;

  let temperatureBand: ColorTemperatureBand = 'neutral';
  let estimatedKelvin = 5500;
  if (warmthIndex >= 0.08) {
    temperatureBand = 'warm';
    estimatedKelvin = Math.max(3200, Math.round(5200 - warmthIndex * 2400));
  } else if (warmthIndex <= -0.08) {
    temperatureBand = 'cool';
    estimatedKelvin = Math.min(7600, Math.round(5800 + Math.abs(warmthIndex) * 2400));
  }

  const avgLeft = leftCount > 0 ? leftLuma / leftCount : meanLuma;
  const avgRight = rightCount > 0 ? rightLuma / rightCount : meanLuma;
  const avgTop = topCount > 0 ? topLuma / topCount : meanLuma;
  const avgBottom = bottomCount > 0 ? bottomLuma / bottomCount : meanLuma;
  const horizDelta = (avgRight - avgLeft) / meanLuma;
  const vertDelta = (avgTop - avgBottom) / meanLuma;

  let direction: LightingDirection = 'front-soft';
  if (Math.abs(horizDelta) >= 0.07) {
    const fromRight = horizDelta > 0;
    if (vertDelta >= 0.05) {
      direction = fromRight ? 'top-right' : 'top-left';
    } else {
      direction = fromRight ? 'side-right' : 'side-left';
    }
  } else if (vertDelta >= 0.12) {
    direction = 'top-right';
  }

  const dominantHex = `#${toHexByte(meanR)}${toHexByte(meanG)}${toHexByte(meanB)}`;
  const dirInfo = directionGuidance(direction);
  const tempPhrase =
    temperatureBand === 'warm'
      ? `warm daylight (~${estimatedKelvin}K)`
      : temperatureBand === 'cool'
        ? `crisp cool daylight (~${estimatedKelvin}K)`
        : `balanced neutral studio light (~${estimatedKelvin}K)`;

  return {
    temperatureBand,
    estimatedKelvin,
    direction,
    suggestedShadowAngleDeg: dirInfo.shadowAngleDeg,
    dominantHex,
    promptGuidance: `Match subject ${tempPhrase} with ${dirInfo.phrase} so the composited product blends naturally without relighting seams.`,
  };
}
