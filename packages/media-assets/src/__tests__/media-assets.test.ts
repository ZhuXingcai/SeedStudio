import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import {
  AssetProviderRegistry,
  AssetRefRegistry,
  MediaAssetError,
  analyzeSubjectLighting,
  assertValidImageAsset,
  compositeSubjectWithShadow,
  createAssetProviderRegistry,
  createAssetRefRegistry,
  createStubAssetProvider,
  inspectImage,
  removeBackgroundLocal,
  resolveImglyPublicPath,
  trimCutoutTransparentPadding,
  validateImageAsset,
} from '../index';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seedstudio-media-'));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

async function synthesizeProductPackagingPng(outPath: string): Promise<void> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
  <rect width="800" height="800" fill="#efe9df" />
  <rect x="240" y="140" width="320" height="520" rx="28" fill="#1b4332" stroke="#081c15" stroke-width="6" />
  <rect x="276" y="210" width="248" height="320" rx="14" fill="#fefae0" />
  <circle cx="400" cy="276" r="34" fill="#d4a373" />
  <text x="400" y="362" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="38" font-weight="700" fill="#1b4332">SEED TEA</text>
  <text x="400" y="410" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="600" fill="#40916c">ORGANIC 100G</text>
  <rect x="310" y="445" width="180" height="44" rx="8" fill="#1b4332" />
  <text x="400" y="474" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="700" fill="#fefae0">CEREMONIAL</text>
</svg>`;
  await sharp(Buffer.from(svg, 'utf8')).png().toFile(outPath);
}

describe('@seedstudio/media-assets', () => {
  it('inspects and validates image metadata, dimensions, alpha, and aspect ratios', async () => {
    const dir = makeTempDir();
    const portraitPath = path.join(dir, 'portrait-4-5.png');
    const widePath = path.join(dir, 'wide.png');

    await sharp({
      create: { width: 1080, height: 1350, channels: 3, background: { r: 220, g: 225, b: 230 } },
    })
      .png()
      .toFile(portraitPath);

    await sharp({
      create: { width: 1200, height: 628, channels: 4, background: { r: 20, g: 40, b: 60, alpha: 1 } },
    })
      .png()
      .toFile(widePath);

    const meta = await inspectImage(portraitPath);
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1350);
    expect(meta.format).toBe('png');
    expect(meta.aspectRatio).toBeCloseTo(1080 / 1350, 4);

    const valid45 = await validateImageAsset(portraitPath, {
      expectedAspectRatio: '4:5',
      aspectTolerance: 0.03,
      minWidth: 1080,
      minHeight: 1350,
    });
    expect(valid45.valid).toBe(true);
    expect(valid45.errors).toEqual([]);

    const mismatch = await validateImageAsset(portraitPath, {
      expectedAspectRatio: '1:1',
      requireAlpha: true,
    });
    expect(mismatch.valid).toBe(false);
    expect(mismatch.errors.length).toBeGreaterThanOrEqual(2);

    await expect(
      assertValidImageAsset(widePath, { minHeight: 1000 }),
    ).rejects.toThrowError(MediaAssetError);
  });

  it('registers assets in AssetRefRegistry with SHA-256 deduplication and Zod JSON round-trip', async () => {
    const dir = makeTempDir();
    const imgA = path.join(dir, 'a.png');
    const imgB = path.join(dir, 'b.png');

    const buf = await sharp({
      create: { width: 200, height: 200, channels: 4, background: { r: 10, g: 80, b: 60, alpha: 1 } },
    })
      .png()
      .toBuffer();

    fs.writeFileSync(imgA, buf);
    fs.writeFileSync(imgB, buf);

    const registry: AssetRefRegistry = createAssetRefRegistry();
    const refA = await registry.registerFromFile({
      filePath: imgA,
      kind: 'scene-background',
      aspectRatio: '1:1',
      tags: ['studio'],
    });
    const refB = await registry.registerFromFile({
      filePath: imgB,
      kind: 'scene-background',
    });

    expect(refB.id).toBe(refA.id);
    expect(registry.findBySha256(refA.sha256)?.id).toBe(refA.id);
    expect(registry.list({ kind: 'scene-background', tag: 'studio' })).toHaveLength(1);

    const restored = AssetRefRegistry.fromJSON(registry.toJSON());
    expect(restored.require(refA.id)).toEqual(refA);
    expect(restored.remove(refA.id)).toBe(true);
    expect(restored.get(refA.id)).toBeNull();
  });

  it(
    'performs real local background removal preserving 100% original packaging RGB and composites contact shadow',
    async () => {
      const publicUrl = resolveImglyPublicPath();
      expect(publicUrl.startsWith('file://')).toBe(true);

      const dir = makeTempDir();
      const productPath = path.join(dir, 'seed-tea-pouch.png');
      const cutoutPath = path.join(dir, 'seed-tea-cutout.png');
      const trimmedCutoutPath = path.join(dir, 'seed-tea-cutout-trimmed.png');
      const bg1x1Path = path.join(dir, 'bg-1080.png');
      const bg4x5Path = path.join(dir, 'bg-1080x1350.png');
      const composited1x1Path = path.join(dir, 'composited-1080.png');
      const compositedBoxPath = path.join(dir, 'composited-box.png');

      await synthesizeProductPackagingPng(productPath);

      const cutoutRes = await removeBackgroundLocal(productPath, {
        outputPath: cutoutPath,
        model: 'medium',
      });

      expect(cutoutRes.width).toBe(800);
      expect(cutoutRes.height).toBe(800);
      expect(cutoutRes.alphaBounds.x).toBeGreaterThanOrEqual(220);
      expect(cutoutRes.alphaBounds.x).toBeLessThanOrEqual(250);
      expect(cutoutRes.alphaBounds.y).toBeGreaterThanOrEqual(120);
      expect(cutoutRes.alphaBounds.y).toBeLessThanOrEqual(150);
      expect(cutoutRes.alphaBounds.width).toBeGreaterThanOrEqual(310);
      expect(cutoutRes.alphaBounds.width).toBeLessThanOrEqual(350);
      expect(cutoutRes.alphaBounds.height).toBeGreaterThanOrEqual(510);
      expect(cutoutRes.alphaBounds.height).toBeLessThanOrEqual(550);

      const { data: origRaw } = await sharp(productPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const { data: cutRaw } = await sharp(cutoutPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

      const cornerOffsets = [
        [0, 0],
        [780, 0],
        [0, 780],
        [780, 780],
      ] as const;

      for (const [cx, cy] of cornerOffsets) {
        for (let dy = 0; dy < 20; dy += 1) {
          for (let dx = 0; dx < 20; dx += 1) {
            const idx = ((cy + dy) * 800 + (cx + dx)) * 4;
            expect(cutRaw[idx + 3]).toBe(0);
          }
        }
      }

      let opaqueCount = 0;
      let rgbMismatches = 0;
      for (let i = 0; i < 800 * 800; i += 1) {
        const off = i * 4;
        if (cutRaw[off + 3] === 255) {
          opaqueCount += 1;
          if (
            cutRaw[off] !== origRaw[off] ||
            cutRaw[off + 1] !== origRaw[off + 1] ||
            cutRaw[off + 2] !== origRaw[off + 2]
          ) {
            rgbMismatches += 1;
          }
        }
      }
      expect(opaqueCount).toBeGreaterThan(140_000);
      expect(rgbMismatches).toBe(0);

      const trimmedRes = await removeBackgroundLocal(productPath, {
        outputPath: trimmedCutoutPath,
        model: 'medium',
        trimToAlphaBounds: true,
      });
      expect(trimmedRes.width).toBe(cutoutRes.alphaBounds.width);
      expect(trimmedRes.height).toBe(cutoutRes.alphaBounds.height);

      await sharp({
        create: { width: 1080, height: 1080, channels: 4, background: { r: 224, g: 230, b: 238, alpha: 1 } },
      })
        .png()
        .toFile(bg1x1Path);

      const comp1x1 = await compositeSubjectWithShadow({
        backgroundPath: bg1x1Path,
        cutoutPath,
        outputPath: composited1x1Path,
        placement: { mode: 'absolute', left: 140, top: 140, scale: 1 },
        shadow: {
          enabled: true,
          type: 'contact-ellipse',
          opacity: 0.48,
          blur: 12,
          offsetY: 8,
          spreadX: 0.45,
          spreadY: 0.08,
        },
      });
      expect(comp1x1.width).toBe(1080);
      expect(comp1x1.height).toBe(1080);

      const { data: compRaw } = await sharp(composited1x1Path)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      let compOpaqueChecked = 0;
      let compRgbMismatches = 0;
      for (let y = 0; y < 800; y += 1) {
        for (let x = 0; x < 800; x += 1) {
          const cutIdx = (y * 800 + x) * 4;
          if (cutRaw[cutIdx + 3] === 255) {
            compOpaqueChecked += 1;
            const compIdx = ((140 + y) * 1080 + (140 + x)) * 4;
            if (
              compRaw[compIdx] !== origRaw[cutIdx] ||
              compRaw[compIdx + 1] !== origRaw[cutIdx + 1] ||
              compRaw[compIdx + 2] !== origRaw[cutIdx + 2]
            ) {
              compRgbMismatches += 1;
            }
          }
        }
      }
      expect(compOpaqueChecked).toBe(opaqueCount);
      expect(compRgbMismatches).toBe(0);

      const shadowY = comp1x1.subjectBounds.y + comp1x1.subjectBounds.height + 8;
      const shadowCenterX = Math.round(comp1x1.subjectBounds.x + comp1x1.subjectBounds.width / 2);
      let shadowDarkenedPixels = 0;
      for (let dy = -4; dy <= 10; dy += 1) {
        for (let dx = -60; dx <= 60; dx += 1) {
          const px = shadowCenterX + dx;
          const py = shadowY + dy;
          const cutLocalX = px - 140;
          const cutLocalY = py - 140;
          const inOpaqueSubject =
            cutLocalX >= 0 &&
            cutLocalX < 800 &&
            cutLocalY >= 0 &&
            cutLocalY < 800 &&
            (cutRaw[(cutLocalY * 800 + cutLocalX) * 4 + 3] ?? 0) > 0;
          if (!inOpaqueSubject) {
            const idx = (py * 1080 + px) * 4;
            const luma = (compRaw[idx] ?? 255) + (compRaw[idx + 1] ?? 255) + (compRaw[idx + 2] ?? 255);
            if (luma < 224 + 230 + 238 - 12) {
              shadowDarkenedPixels += 1;
            }
          }
        }
      }
      expect(shadowDarkenedPixels).toBeGreaterThan(200);

      await sharp({
        create: { width: 1080, height: 1350, channels: 4, background: { r: 242, g: 238, b: 232, alpha: 1 } },
      })
        .png()
        .toFile(bg4x5Path);

      const compBox = await compositeSubjectWithShadow({
        backgroundPath: bg4x5Path,
        cutoutPath,
        outputPath: compositedBoxPath,
        placement: {
          mode: 'box',
          box: { x: 140, y: 200, width: 800, height: 900 },
          anchor: 'bottom-center',
          trimToAlpha: true,
        },
        shadow: { enabled: true, type: 'both', opacity: 0.4, blur: 10 },
      });
      expect(compBox.width).toBe(1080);
      expect(compBox.height).toBe(1350);
      expect(compBox.subjectBounds.x).toBeGreaterThanOrEqual(140);
      expect(compBox.subjectBounds.x + compBox.subjectBounds.width).toBeLessThanOrEqual(940);
      expect(compBox.subjectBounds.y).toBeGreaterThanOrEqual(200);
      expect(compBox.subjectBounds.y + compBox.subjectBounds.height).toBeLessThanOrEqual(1100);
    },
    60_000,
  );

  it('generates deterministic studio backgrounds via AssetProviderRegistry & stub provider', async () => {
    const dir = makeTempDir();
    const providerDir = path.join(dir, 'provider-out');

    const registry: AssetProviderRegistry = createAssetProviderRegistry();
    registry.register(createStubAssetProvider({ outputDir: providerDir }));

    expect(registry.list()).toEqual(['stub-local']);

    const asset = await registry.generateWith('stub-local', {
      id: 'scene_brief_1',
      prompt: 'Minimalist limestone plinth with soft daylight',
      aspectRatio: '4:5',
      seed: 42,
    });

    expect(fs.existsSync(asset.path)).toBe(true);
    expect(asset.width).toBe(1080);
    expect(asset.height).toBe(1350);

    const validation = await validateImageAsset(asset.path, {
      expectedAspectRatio: '4:5',
      minWidth: 1080,
      minHeight: 1350,
    });
    expect(validation.valid).toBe(true);

    await expect(
      registry.generateWith('missing-provider', {
        id: 'b2',
        prompt: 'Test',
        aspectRatio: '1:1',
      }),
    ).rejects.toThrowError(MediaAssetError);
  });

  it('validates box dimensions, clamps off-canvas subjectBounds, orients EXIF cutouts, and wraps sharp decode errors', async () => {
    const dir = makeTempDir();
    const bgPath = path.join(dir, 'bg.png');
    const cutoutPath = path.join(dir, 'cutout.png');
    const exifCutoutPath = path.join(dir, 'exif-cutout.tiff');
    const emptyFilePath = path.join(dir, 'empty.png');
    const corruptFilePath = path.join(dir, 'corrupt.png');
    const missingFilePath = path.join(dir, 'missing.png');

    await sharp({
      create: { width: 1080, height: 1350, channels: 4, background: { r: 240, g: 240, b: 240, alpha: 1 } },
    })
      .png()
      .toFile(bgPath);

    const svgCutout = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <rect x="100" y="100" width="400" height="400" fill="#1b4332" />
</svg>`;
    await sharp(Buffer.from(svgCutout, 'utf8')).png().toFile(cutoutPath);

    const wideSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="400" viewBox="0 0 200 400">
  <rect x="20" y="40" width="160" height="320" fill="#2d6a4f" />
</svg>`;
    await sharp(Buffer.from(wideSvg, 'utf8'))
      .withMetadata({ orientation: 6 })
      .tiff()
      .toFile(exifCutoutPath);

    fs.writeFileSync(emptyFilePath, Buffer.alloc(0));
    fs.writeFileSync(corruptFilePath, Buffer.from('not-an-image', 'utf8'));

    for (const badBox of [
      { x: 0, y: 0, width: 0, height: 400 },
      { x: 0, y: 0, width: 400, height: -10 },
    ]) {
      try {
        await compositeSubjectWithShadow({
          backgroundPath: bgPath,
          cutoutPath,
          outputPath: path.join(dir, 'invalid-box.png'),
          placement: { mode: 'box', box: badBox },
        });
        expect.unreachable('Expected INVALID_INPUT for non-positive box dimensions');
      } catch (err) {
        expect(err).toBeInstanceOf(MediaAssetError);
        expect((err as MediaAssetError).code).toBe('INVALID_INPUT');
      }
    }

    const negClip = await compositeSubjectWithShadow({
      backgroundPath: bgPath,
      cutoutPath,
      outputPath: path.join(dir, 'neg-clip.png'),
      placement: { mode: 'absolute', left: -200, top: -150, scale: 1 },
      shadow: { enabled: false },
    });
    expect(negClip.subjectBounds).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 350,
    });

    const rightClip = await compositeSubjectWithShadow({
      backgroundPath: bgPath,
      cutoutPath,
      outputPath: path.join(dir, 'right-clip.png'),
      placement: { mode: 'absolute', left: 800, top: 1000, scale: 1 },
      shadow: { enabled: false },
    });
    expect(rightClip.subjectBounds).toEqual({
      x: 900,
      y: 1100,
      width: 180,
      height: 250,
    });
    expect(rightClip.subjectBounds.x + rightClip.subjectBounds.width).toBeLessThanOrEqual(1080);
    expect(rightClip.subjectBounds.y + rightClip.subjectBounds.height).toBeLessThanOrEqual(1350);

    const exifComp = await compositeSubjectWithShadow({
      backgroundPath: bgPath,
      cutoutPath: exifCutoutPath,
      outputPath: path.join(dir, 'exif-comp.png'),
      placement: { mode: 'absolute', left: 100, top: 100, scale: 1 },
      shadow: { enabled: false },
    });
    expect(exifComp.subjectBounds.width).toBeGreaterThan(exifComp.subjectBounds.height);

    for (const badPath of [missingFilePath, emptyFilePath, corruptFilePath]) {
      try {
        await removeBackgroundLocal(badPath);
        expect.unreachable(`Expected MediaAssetError(INVALID_INPUT) for ${badPath}`);
      } catch (err) {
        expect(err).toBeInstanceOf(MediaAssetError);
        expect((err as MediaAssetError).code).toBe('INVALID_INPUT');
      }

      try {
        await compositeSubjectWithShadow({
          backgroundPath: bgPath,
          cutoutPath: badPath,
          outputPath: path.join(dir, 'bad-cutout-comp.png'),
          placement: { mode: 'absolute', left: 0, top: 0 },
        });
        expect.unreachable(`Expected MediaAssetError(INVALID_INPUT) for cutout ${badPath}`);
      } catch (err) {
        expect(err).toBeInstanceOf(MediaAssetError);
        expect((err as MediaAssetError).code).toBe('INVALID_INPUT');
      }

      try {
        await compositeSubjectWithShadow({
          backgroundPath: badPath,
          cutoutPath,
          outputPath: path.join(dir, 'bad-bg-comp.png'),
          placement: { mode: 'absolute', left: 0, top: 0 },
        });
        expect.unreachable(`Expected MediaAssetError(INVALID_INPUT) for bg ${badPath}`);
      } catch (err) {
        expect(err).toBeInstanceOf(MediaAssetError);
        expect((err as MediaAssetError).code).toBe('INVALID_INPUT');
      }
    }

    for (const badPlacement of [
      { mode: 'box' as const, box: { x: Number.NaN, y: 0, width: 200, height: 200 } },
      { mode: 'box' as const, box: { x: 0, y: Number.POSITIVE_INFINITY, width: 200, height: 200 } },
      { mode: 'absolute' as const, left: Number.NaN, top: 0, scale: 1 },
      { mode: 'absolute' as const, left: 0, top: Number.NEGATIVE_INFINITY, scale: 1 },
    ]) {
      await expect(
        compositeSubjectWithShadow({
          backgroundPath: bgPath,
          cutoutPath,
          outputPath: path.join(dir, 'nan-placement.png'),
          placement: badPlacement,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }

    const nanShadowRes = await compositeSubjectWithShadow({
      backgroundPath: bgPath,
      cutoutPath,
      outputPath: path.join(dir, 'nan-shadow-fallback.png'),
      placement: { mode: 'box', box: { x: 100, y: 100, width: 600, height: 600 } },
      shadow: {
        enabled: true,
        type: 'both',
        opacity: Number.NaN,
        blur: Number.NaN,
        offsetX: Number.NaN,
        offsetY: Number.NaN,
        spreadX: Number.NaN,
        spreadY: Number.NaN,
      },
    });
    expect(fs.existsSync(nanShadowRes.outputPath)).toBe(true);
    expect(nanShadowRes.width).toBe(1080);
    expect(nanShadowRes.height).toBe(1350);

    const paddedPath = path.join(dir, 'padded-alpha.png');
    const trimmedOutPath = path.join(dir, 'padded-alpha-trimmed.png');
    const paddedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
      <rect x="140" y="90" width="120" height="220" rx="16" fill="#2563eb" />
    </svg>`;
    await sharp(Buffer.from(paddedSvg, 'utf8')).png().toFile(paddedPath);
    const trimmedRes = await trimCutoutTransparentPadding(paddedPath, trimmedOutPath);
    expect(trimmedRes.width).toBe(120);
    expect(trimmedRes.height).toBe(220);
    expect(trimmedRes.alphaBounds.x).toBe(0);
    expect(trimmedRes.alphaBounds.y).toBe(0);

    const directionalRes = await compositeSubjectWithShadow({
      backgroundPath: bgPath,
      cutoutPath: trimmedOutPath,
      outputPath: path.join(dir, 'directional-shadow.png'),
      placement: { mode: 'box', box: { x: 240, y: 300, width: 600, height: 700 }, anchor: 'bottom-center' },
      shadow: {
        enabled: true,
        type: 'directional-contact',
        opacity: 0.44,
        blur: 16,
        lightAngleDeg: -35,
        castLength: 0.6,
        color: '#1f150c',
      },
    });
    expect(fs.existsSync(directionalRes.outputPath)).toBe(true);
    expect(directionalRes.width).toBe(1080);
    expect(directionalRes.height).toBe(1350);

    const warmRightLitPath = path.join(dir, 'warm-right-lit.png');
    const warmSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
      <defs>
        <linearGradient id="g" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#6b4423" />
          <stop offset="100%" stop-color="#ffdfa8" />
        </linearGradient>
      </defs>
      <rect x="20" y="20" width="160" height="160" rx="20" fill="url(#g)" />
    </svg>`;
    await sharp(Buffer.from(warmSvg, 'utf8')).png().toFile(warmRightLitPath);
    const lighting = await analyzeSubjectLighting(warmRightLitPath);
    expect(lighting.temperatureBand).toBe('warm');
    expect(lighting.direction).toBe('top-right');
    expect(lighting.suggestedShadowAngleDeg).toBeLessThan(0);
    expect(lighting.promptGuidance).toContain('warm daylight');
  });
});
