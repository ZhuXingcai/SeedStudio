import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { computeAlphaBounds } from './cutout';
import { MediaAssetError, type AlphaBounds } from './types';

/** Placement specification for compositing a subject cutout onto a scene background. */
export type SubjectPlacement =
  | {
      readonly mode: 'absolute';
      readonly left: number;
      readonly top: number;
      readonly scale?: number | undefined;
    }
  | {
      readonly mode: 'box';
      readonly box: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      };
      readonly anchor?: 'bottom-center' | 'center' | undefined;
      readonly trimToAlpha?: boolean | undefined;
    };

/** Programmatic shadow parameters rendered underneath the cutout. */
export interface ShadowOptions {
  readonly enabled?: boolean | undefined;
  readonly type?: 'contact-ellipse' | 'drop-shadow' | 'both' | 'directional-contact' | undefined;
  readonly opacity?: number | undefined;
  readonly blur?: number | undefined;
  readonly offsetX?: number | undefined;
  readonly offsetY?: number | undefined;
  readonly spreadX?: number | undefined;
  readonly spreadY?: number | undefined;
  readonly lightAngleDeg?: number | undefined;
  readonly castLength?: number | undefined;
  readonly color?: string | undefined;
}

/** Parameters for `compositeSubjectWithShadow`. */
export interface CompositeSubjectParams {
  readonly backgroundPath: string;
  readonly cutoutPath: string;
  readonly outputPath?: string | undefined;
  readonly placement: SubjectPlacement;
  readonly shadow?: ShadowOptions | undefined;
  readonly targetDimensions?: { readonly width: number; readonly height: number } | undefined;
}

/** Result returned by `compositeSubjectWithShadow`. */
export interface CompositeSubjectResult {
  readonly outputPath: string;
  readonly width: number;
  readonly height: number;
  readonly subjectBounds: AlphaBounds;
}

function parseHexColor(color: string): { readonly r: number; readonly g: number; readonly b: number; readonly safeHex: string } {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!match || !match[1]) {
    return { r: 0, g: 0, b: 0, safeHex: '#000000' };
  }
  const hex = match[1];
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
    safeHex: `#${hex.toLowerCase()}`,
  };
}

function defaultCompositePath(backgroundPath: string): string {
  const parsed = path.parse(backgroundPath);
  return path.join(parsed.dir, `${parsed.name}.composited.png`);
}

function clampOverlayToCanvas(
  raw: Buffer,
  width: number,
  height: number,
  left: number,
  top: number,
  canvasWidth: number,
  canvasHeight: number,
): Promise<{ readonly buffer: Buffer; readonly left: number; readonly top: number }> | null {
  const srcLeft = Math.max(0, -left);
  const srcTop = Math.max(0, -top);
  const dstLeft = Math.max(0, left);
  const dstTop = Math.max(0, top);
  const visibleWidth = Math.min(width - srcLeft, canvasWidth - dstLeft);
  const visibleHeight = Math.min(height - srcTop, canvasHeight - dstTop);

  if (visibleWidth <= 0 || visibleHeight <= 0) {
    return null;
  }

  if (srcLeft === 0 && srcTop === 0 && visibleWidth === width && visibleHeight === height) {
    return sharp(raw, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer()
      .then((buffer) => ({ buffer, left: dstLeft, top: dstTop }));
  }

  return sharp(raw, { raw: { width, height, channels: 4 } })
    .extract({
      left: srcLeft,
      top: srcTop,
      width: visibleWidth,
      height: visibleHeight,
    })
    .png()
    .toBuffer()
    .then((buffer) => ({ buffer, left: dstLeft, top: dstTop }));
}

/**
 * Composites a high-resolution subject cutout onto a scene background with a programmatic
 * soft contact shadow (and optional silhouette drop shadow) underneath the cutout.
 */
export async function compositeSubjectWithShadow(
  params: CompositeSubjectParams,
): Promise<CompositeSubjectResult> {
  if (params.placement.mode === 'box') {
    const box = params.placement.box;
    if (
      !Number.isFinite(box.x) ||
      !Number.isFinite(box.y) ||
      !Number.isFinite(box.width) ||
      !Number.isFinite(box.height) ||
      box.width <= 0 ||
      box.height <= 0
    ) {
      throw new MediaAssetError(
        'INVALID_INPUT',
        `Placement box coordinates/dimensions must be finite numbers with positive width/height (received ${box.x},${box.y} ${box.width}x${box.height})`,
      );
    }
  } else {
    const scale = params.placement.scale ?? 1;
    if (
      !Number.isFinite(params.placement.left) ||
      !Number.isFinite(params.placement.top) ||
      !Number.isFinite(scale) ||
      scale <= 0
    ) {
      throw new MediaAssetError(
        'INVALID_INPUT',
        `Placement coordinates must be finite and scale must be a positive finite number (received ${params.placement.left},${params.placement.top} scale=${scale})`,
      );
    }
  }

  let bgRaw: Buffer;
  let bgInfo: sharp.OutputInfo;
  try {
    let bgPipeline = sharp(params.backgroundPath).rotate().ensureAlpha();
    if (params.targetDimensions !== undefined) {
      bgPipeline = bgPipeline.resize(
        params.targetDimensions.width,
        params.targetDimensions.height,
        { fit: 'cover', position: 'center' },
      );
    }

    const decodedBg = await bgPipeline.raw().toBuffer({ resolveWithObject: true });
    bgRaw = decodedBg.data;
    bgInfo = decodedBg.info;
  } catch (error) {
    if (error instanceof MediaAssetError) {
      throw error;
    }
    throw new MediaAssetError(
      'INVALID_INPUT',
      `Failed to read background image "${params.backgroundPath}"`,
      { cause: error },
    );
  }

  const bgWidth = bgInfo.width;
  const bgHeight = bgInfo.height;

  let cutoutRaw: Buffer;
  let cutoutInfo: sharp.OutputInfo;
  try {
    const decodedCutout = await sharp(params.cutoutPath)
      .rotate()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    cutoutRaw = decodedCutout.data;
    cutoutInfo = decodedCutout.info;
  } catch (error) {
    if (error instanceof MediaAssetError) {
      throw error;
    }
    throw new MediaAssetError(
      'INVALID_INPUT',
      `Failed to read cutout image "${params.cutoutPath}"`,
      { cause: error },
    );
  }

  const origAlphaBounds = computeAlphaBounds(cutoutRaw, cutoutInfo.width, cutoutInfo.height);

  let placedRaw: Buffer;
  let placedWidth: number;
  let placedHeight: number;
  let placedLocalBounds: AlphaBounds;
  let left: number;
  let top: number;

  if (params.placement.mode === 'absolute') {
    const scale = params.placement.scale ?? 1;
    left = Math.round(params.placement.left);
    top = Math.round(params.placement.top);

    if (scale === 1) {
      placedRaw = cutoutRaw;
      placedWidth = cutoutInfo.width;
      placedHeight = cutoutInfo.height;
      placedLocalBounds = origAlphaBounds;
    } else {
      const scaledWidth = Math.max(1, Math.round(cutoutInfo.width * scale));
      const scaledHeight = Math.max(1, Math.round(cutoutInfo.height * scale));
      const scaled = await sharp(cutoutRaw, {
        raw: { width: cutoutInfo.width, height: cutoutInfo.height, channels: 4 },
      })
        .resize(scaledWidth, scaledHeight, { kernel: 'lanczos3' })
        .raw()
        .toBuffer({ resolveWithObject: true });

      placedRaw = scaled.data;
      placedWidth = scaled.info.width;
      placedHeight = scaled.info.height;
      placedLocalBounds = computeAlphaBounds(placedRaw, placedWidth, placedHeight);
    }
  } else {
    const box = params.placement.box;
    const trimToAlpha = params.placement.trimToAlpha !== false;

    const baseCutout = trimToAlpha
      ? await sharp(cutoutRaw, {
          raw: { width: cutoutInfo.width, height: cutoutInfo.height, channels: 4 },
        })
          .extract({
            left: origAlphaBounds.x,
            top: origAlphaBounds.y,
            width: origAlphaBounds.width,
            height: origAlphaBounds.height,
          })
          .raw()
          .toBuffer({ resolveWithObject: true })
      : { data: cutoutRaw, info: cutoutInfo };

    const scale = Math.min(
      box.width / baseCutout.info.width,
      box.height / baseCutout.info.height,
    );
    const targetWidth = Math.max(1, Math.round(baseCutout.info.width * scale));
    const targetHeight = Math.max(1, Math.round(baseCutout.info.height * scale));

    const fitted = await sharp(baseCutout.data, {
      raw: {
        width: baseCutout.info.width,
        height: baseCutout.info.height,
        channels: 4,
      },
    })
      .resize(targetWidth, targetHeight, { fit: 'inside', kernel: 'lanczos3' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    placedRaw = fitted.data;
    placedWidth = fitted.info.width;
    placedHeight = fitted.info.height;
    placedLocalBounds = computeAlphaBounds(placedRaw, placedWidth, placedHeight);

    const anchor = params.placement.anchor ?? 'bottom-center';
    left = Math.round(box.x + (box.width - placedWidth) / 2);
    top =
      anchor === 'center'
        ? Math.round(box.y + (box.height - placedHeight) / 2)
        : Math.round(box.y + box.height - placedHeight);
  }

  const rawSubjectX = left + placedLocalBounds.x;
  const rawSubjectY = top + placedLocalBounds.y;
  const clampedX = Math.max(0, Math.min(bgWidth, rawSubjectX));
  const clampedY = Math.max(0, Math.min(bgHeight, rawSubjectY));
  const clampedRight = Math.max(clampedX, Math.min(bgWidth, rawSubjectX + placedLocalBounds.width));
  const clampedBottom = Math.max(clampedY, Math.min(bgHeight, rawSubjectY + placedLocalBounds.height));
  const clampedWidth = clampedRight - clampedX;
  const clampedHeight = clampedBottom - clampedY;

  if (clampedWidth <= 0 || clampedHeight <= 0) {
    throw new MediaAssetError(
      'INVALID_INPUT',
      `Cutout subject bounds (${rawSubjectX}, ${rawSubjectY}, ${placedLocalBounds.width}x${placedLocalBounds.height}) do not overlap ${bgWidth}x${bgHeight} background`,
    );
  }

  const subjectBounds: AlphaBounds = {
    x: clampedX,
    y: clampedY,
    width: clampedWidth,
    height: clampedHeight,
  };

  const compositeLayers: sharp.OverlayOptions[] = [];
  const shadowEnabled = params.shadow?.enabled !== false;

  if (shadowEnabled) {
    const finiteOr = (val: number | undefined, fallback: number): number =>
      val !== undefined && Number.isFinite(val) ? val : fallback;
    const shadowType = params.shadow?.type ?? 'contact-ellipse';
    const opacity = Math.min(1, Math.max(0, finiteOr(params.shadow?.opacity, 0.42)));
    const blur = Math.max(0, finiteOr(params.shadow?.blur, 14));
    const offsetX = finiteOr(params.shadow?.offsetX, 0);
    const offsetY = finiteOr(params.shadow?.offsetY, 6);
    const spreadX = Math.max(0.05, finiteOr(params.shadow?.spreadX, 0.45));
    const spreadY = Math.max(0.01, finiteOr(params.shadow?.spreadY, 0.08));
    const parsedColor = parseHexColor(params.shadow?.color ?? '#000000');

    if (shadowType === 'directional-contact') {
      const baseCx = left + placedLocalBounds.x + placedLocalBounds.width / 2 + offsetX;
      const baseCy = top + placedLocalBounds.y + placedLocalBounds.height + Math.min(offsetY, 4);
      const lightAngleDeg = finiteOr(params.shadow?.lightAngleDeg, -35);
      const castLength = Math.max(0.2, Math.min(1.6, finiteOr(params.shadow?.castLength, 0.58)));
      const rad = (lightAngleDeg * Math.PI) / 180;
      const castDx = Math.sin(rad) * placedLocalBounds.width * castLength;
      const castDy = Math.max(2, Math.abs(Math.cos(rad)) * placedLocalBounds.height * 0.025);
      const castRx = Math.max(18, placedLocalBounds.width * (spreadX + castLength * 0.42));
      const castRy = Math.max(10, placedLocalBounds.height * Math.max(spreadY * 0.9, 0.055));
      const aoRx = Math.max(10, placedLocalBounds.width * Math.min(spreadX * 0.82, 0.4));
      const aoRy = Math.max(5, placedLocalBounds.height * Math.min(spreadY * 0.45, 0.032));
      const castOpacity = Math.min(1, opacity * 0.62);
      const aoOpacity = Math.min(1, opacity * 1.15);

      const castSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${bgWidth}" height="${bgHeight}" viewBox="0 0 ${bgWidth} ${bgHeight}">
  <defs>
    <radialGradient id="castShadow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${parsedColor.safeHex}" stop-opacity="${castOpacity.toFixed(3)}" />
      <stop offset="60%" stop-color="${parsedColor.safeHex}" stop-opacity="${(castOpacity * 0.35).toFixed(3)}" />
      <stop offset="100%" stop-color="${parsedColor.safeHex}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <ellipse cx="${(baseCx + castDx).toFixed(2)}" cy="${(baseCy + castDy).toFixed(2)}" rx="${castRx.toFixed(2)}" ry="${castRy.toFixed(2)}" fill="url(#castShadow)" />
</svg>`;

      const aoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${bgWidth}" height="${bgHeight}" viewBox="0 0 ${bgWidth} ${bgHeight}">
  <defs>
    <radialGradient id="contactAo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${parsedColor.safeHex}" stop-opacity="${aoOpacity.toFixed(3)}" />
      <stop offset="55%" stop-color="${parsedColor.safeHex}" stop-opacity="${(aoOpacity * 0.42).toFixed(3)}" />
      <stop offset="100%" stop-color="${parsedColor.safeHex}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <ellipse cx="${baseCx.toFixed(2)}" cy="${baseCy.toFixed(2)}" rx="${aoRx.toFixed(2)}" ry="${aoRy.toFixed(2)}" fill="url(#contactAo)" />
</svg>`;

      const castBuffer = await sharp(Buffer.from(castSvg, 'utf8'))
        .ensureAlpha()
        .blur(Math.max(4, blur * 1.35))
        .png()
        .toBuffer();
      const aoBuffer = await sharp(Buffer.from(aoSvg, 'utf8'))
        .ensureAlpha()
        .blur(Math.max(1.5, Math.min(8, blur * 0.4)))
        .png()
        .toBuffer();

      compositeLayers.push({ input: castBuffer, left: 0, top: 0, blend: 'over' });
      compositeLayers.push({ input: aoBuffer, left: 0, top: 0, blend: 'over' });
    }

    if (shadowType === 'contact-ellipse' || shadowType === 'both') {
      const cx = left + placedLocalBounds.x + placedLocalBounds.width / 2 + offsetX;
      const cy = top + placedLocalBounds.y + placedLocalBounds.height + offsetY;
      const rx = Math.max(8, placedLocalBounds.width * spreadX);
      const ry = Math.max(6, placedLocalBounds.height * spreadY);

      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${bgWidth}" height="${bgHeight}" viewBox="0 0 ${bgWidth} ${bgHeight}">
  <defs>
    <radialGradient id="contactShadow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${parsedColor.safeHex}" stop-opacity="${opacity.toFixed(3)}" />
      <stop offset="55%" stop-color="${parsedColor.safeHex}" stop-opacity="${(opacity * 0.45).toFixed(3)}" />
      <stop offset="100%" stop-color="${parsedColor.safeHex}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <ellipse cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" fill="url(#contactShadow)" />
</svg>`;

      let ellipsePipeline = sharp(Buffer.from(svg, 'utf8')).ensureAlpha();
      if (blur >= 0.3) {
        ellipsePipeline = ellipsePipeline.blur(blur);
      }
      const ellipseBuffer = await ellipsePipeline.png().toBuffer();
      compositeLayers.push({ input: ellipseBuffer, left: 0, top: 0, blend: 'over' });
    }

    if (shadowType === 'drop-shadow' || shadowType === 'both') {
      const silhouetteRaw = Buffer.allocUnsafe(placedWidth * placedHeight * 4);
      const pixelCount = placedWidth * placedHeight;
      for (let i = 0; i < pixelCount; i += 1) {
        const offset = i * 4;
        const alpha = placedRaw[offset + 3] ?? 0;
        silhouetteRaw[offset] = parsedColor.r;
        silhouetteRaw[offset + 1] = parsedColor.g;
        silhouetteRaw[offset + 2] = parsedColor.b;
        silhouetteRaw[offset + 3] = Math.round(alpha * opacity * 0.65);
      }

      const clippedSilhouette = await clampOverlayToCanvas(
        silhouetteRaw,
        placedWidth,
        placedHeight,
        Math.round(left + offsetX),
        Math.round(top + offsetY),
        bgWidth,
        bgHeight,
      );

      if (clippedSilhouette) {
        const dropShadowLayer = await sharp({
          create: {
            width: bgWidth,
            height: bgHeight,
            channels: 4,
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          },
        })
          .composite([
            {
              input: clippedSilhouette.buffer,
              left: clippedSilhouette.left,
              top: clippedSilhouette.top,
              blend: 'over',
            },
          ])
          .blur(Math.max(0.3, blur))
          .png()
          .toBuffer();

        compositeLayers.push({ input: dropShadowLayer, left: 0, top: 0, blend: 'over' });
      }
    }
  }

  const clippedCutout = await clampOverlayToCanvas(
    placedRaw,
    placedWidth,
    placedHeight,
    left,
    top,
    bgWidth,
    bgHeight,
  );
  if (!clippedCutout) {
    throw new MediaAssetError(
      'INVALID_INPUT',
      `Cutout placement (${left}, ${top}) does not overlap ${bgWidth}x${bgHeight} background`,
    );
  }
  compositeLayers.push({
    input: clippedCutout.buffer,
    left: clippedCutout.left,
    top: clippedCutout.top,
    blend: 'over',
  });

  const outputPath = params.outputPath ?? defaultCompositePath(params.backgroundPath);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  await sharp(bgRaw, {
    raw: { width: bgWidth, height: bgHeight, channels: 4 },
  })
    .composite(compositeLayers)
    .png()
    .toFile(outputPath);

  return {
    outputPath,
    width: bgWidth,
    height: bgHeight,
    subjectBounds,
  };
}
