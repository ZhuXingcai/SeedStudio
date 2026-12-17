import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { closeSharedBrowser } from '@seedstudio/creative-audit';
import { normalizeBrandKitInput, recordToBrandKit } from '../adapters.js';
import { SeedStudioOrchestrator } from '../facade.js';
import { startReviewServer } from '../reviewServer.js';
import { OrchestratorError } from '../types.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const SCENE_LINEN = path.join(REPO_ROOT, 'fixtures', 'images', 'scenes', 'studio-linen-1080.png');
const SCENE_TERRAZZO = path.join(REPO_ROOT, 'fixtures', 'images', 'scenes', 'pastel-terrazzo-1080.png');
const SCENE_WIDE = path.join(REPO_ROOT, 'fixtures', 'images', 'scenes', 'wood-desk-1920x1080.png');
const SUBJECT_KETTLE = path.join(REPO_ROOT, 'fixtures', 'images', 'subjects', 'ceramic-kettle-1080.png');

const tempDirs: string[] = [];
const activeOrchs: SeedStudioOrchestrator[] = [];

function makeTempDir(prefix: string): string {
  const dir = path.join(os.tmpdir(), `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

function createTrackedOrch(dataDir: string): SeedStudioOrchestrator {
  const orch = SeedStudioOrchestrator.create({ dataDir });
  activeOrchs.push(orch);
  return orch;
}

afterEach(async () => {
  while (activeOrchs.length > 0) {
    const orch = activeOrchs.pop();
    if (orch) {
      await orch.close().catch(() => undefined);
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        continue;
      }
    }
  }
});

afterAll(async () => {
  await closeSharedBrowser();
});

describe('SeedStudioOrchestrator integration & fault recovery', () => {
  it('seeds all 16 built-in frameworks, rejects corrupt/missing assets, and prevents empty export', async () => {
    const dir = makeTempDir('seed-orch-int-1-');
    const orch = SeedStudioOrchestrator.create({ dataDir: dir });
    try {
      const templates = orch.listTemplates();
      expect(templates.templates.length).toBeGreaterThanOrEqual(16);

      const badBrand = () => orch.upsertBrandKit({ name: '   ' });
      expect(badBrand).toThrowError(OrchestratorError);

      const plan = orch.planBatch({
        mode: 'matrix',
        templates: ['bold-hook-hero'],
        ratios: ['9:16'],
      });
      expect(plan.status).toBe('Planned');
      expect(plan.assetBriefs.length).toBeGreaterThanOrEqual(3);
      expect(plan.assetBriefs.length).toBeLessThanOrEqual(5);

      await expect(
        orch.exportBatch({ batchId: plan.batchId, outDir: path.join(dir, 'empty-out') }),
      ).rejects.toThrowError(OrchestratorError);
      expect(existsSync(path.join(dir, 'empty-out', `${plan.batchId}.zip`))).toBe(false);

      const corruptFile = path.join(dir, 'corrupt.png');
      writeFileSync(corruptFile, 'not-a-png', 'utf8');
      await expect(
        orch.attachAssets({ batchId: plan.batchId, assets: [corruptFile] }),
      ).rejects.toThrowError(OrchestratorError);

      const attachWarn = await orch.attachAssets({
        batchId: plan.batchId,
        assets: [SCENE_WIDE],
      });
      expect(attachWarn.status).toBe('AssetsReady');
      expect(attachWarn.warnings.length).toBeGreaterThanOrEqual(1);
    } finally {
      await orch.close();
    }
  });

  it(
    'recovers mid-batch failure via retryFailedOnly without mutating healthy ready variants, exports attribution ZIP, and serves Review HTTP API',
    async () => {
      const dir = makeTempDir('seed-orch-recover-');
      const orch = SeedStudioOrchestrator.create({ dataDir: dir });
      try {
        const goodScene = path.join(dir, 'good-scene.png');
        const flakyScene = path.join(dir, 'flaky-scene.png');
        copyFileSync(SCENE_LINEN, goodScene);
        copyFileSync(SCENE_LINEN, flakyScene);

        const brand = orch.upsertBrandKit({
          name: 'Recovery Lab',
          primaryColor: '#0f172a',
          accentColor: '#f97316',
          fontFamily: 'Noto Sans SC',
        });

        const planned = orch.planBatch({
          mode: 'matrix',
          brandId: brand.brandId,
          items: [
            {
              id: 'healthy-item',
              templateId: 'bold-hook-hero',
              ratios: ['1:1'],
              sceneImage: goodScene,
              slots: { headline: 'Healthy Variant', cta: 'Buy Now' },
            },
            {
              id: 'flaky-item',
              templateId: 'price-anchor',
              ratios: ['1:1'],
              sceneImage: flakyScene,
              slots: { headline: 'Flaky Variant', price: '$48', cta: 'Order Now' },
            },
          ],
        });

        await orch.attachAssets({
          batchId: planned.batchId,
          assets: [goodScene, flakyScene],
        });

        unlinkSync(flakyScene);

        const initialRun = await orch.submitBatch({ batchId: planned.batchId });
        expect(initialRun.status).toBe('PartialFailed');
        expect(initialRun.maxContexts).toBeGreaterThanOrEqual(2);
        expect(initialRun.maxContexts).toBeLessThanOrEqual(4);

        const midStatus = orch.getBatchStatus({ batchId: planned.batchId });
        const readyBefore = midStatus.variants.find((v) => v.status === 'ready');
        const failedBefore = midStatus.variants.find((v) => v.status === 'failed');
        expect(readyBefore).toBeDefined();
        expect(failedBefore).toBeDefined();
        const readyUpdatedAtBefore = readyBefore?.updatedAt;
        const readyVersionBefore = readyBefore?.version;

        copyFileSync(SCENE_LINEN, flakyScene);

        const retryRun = await orch.submitBatch({
          batchId: planned.batchId,
          retryFailedOnly: true,
        });
        expect(retryRun.status).toBe('Ready');

        const afterStatus = orch.getBatchStatus({ batchId: planned.batchId });
        const untouchedReady = afterStatus.variants.find(
          (v) => v.variantId === readyBefore?.variantId,
        );
        const recoveredFailed = afterStatus.variants.find(
          (v) => v.variantId === failedBefore?.variantId,
        );
        expect(untouchedReady?.status).toBe('ready');
        expect(untouchedReady?.updatedAt).toBe(readyUpdatedAtBefore);
        expect(untouchedReady?.version).toBe(readyVersionBefore);
        expect(recoveredFailed?.status).toBe('ready');

        const audit = await orch.auditBatch({ batchId: planned.batchId });
        expect(audit.p0Count).toBe(0);
        expect(audit.contactSheets.length).toBeGreaterThanOrEqual(1);
        expect(audit.contactSheets.length).toBeLessThanOrEqual(2);

        const server = await startReviewServer(orch, { port: 0 });
        try {
          const batchRes = await fetch(`${server.url}api/batches/${planned.batchId}`);
          expect(batchRes.status).toBe(200);
          const batchBody = (await batchRes.json()) as {
            variants: Array<{ variantId: string; status: string }>;
          };
          expect(batchBody.variants).toHaveLength(2);

          const triageRes = await fetch(`${server.url}api/batches/${planned.batchId}/triage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              variantIds: [untouchedReady?.variantId],
              decision: 'kept',
            }),
          });
          expect(triageRes.status).toBe(200);

          const zipRes = await fetch(`${server.url}api/batches/${planned.batchId}/export.zip`);
          expect(zipRes.status).toBe(200);
          const zipBytes = Buffer.from(await zipRes.arrayBuffer());
          expect(zipBytes[0]).toBe(0x50);
          expect(zipBytes[1]).toBe(0x4b);
        } finally {
          await server.close();
        }

        const outDir = path.join(dir, 'exported');
        const exported = await orch.exportBatch({ batchId: planned.batchId, outDir });
        expect(existsSync(exported.zipPath)).toBe(true);
        expect(existsSync(exported.manifestJsonPath)).toBe(true);
        expect(existsSync(exported.manifestCsvPath)).toBe(true);

        const zip = await JSZip.loadAsync(readFileSync(exported.zipPath));
        expect(zip.file('manifest.json')).toBeTruthy();
        expect(zip.file('manifest.csv')).toBeTruthy();
        const pngNames = Object.keys(zip.files).filter((name) => name.endsWith('.png'));
        expect(pngNames).toHaveLength(1);
        expect(pngNames[0]).toContain('bold-hook-hero');

        const iterated = orch.iterateWinner({
          variantId: untouchedReady!.variantId,
          lockFactors: ['template'],
        });
        expect(iterated.parentBatchId).toBe(planned.batchId);
        expect(iterated.variantCount).toBeGreaterThan(0);
      } finally {
        await orch.close();
      }
    },
    120_000,
  );

  it(
    'clears stale P0 audit sidecars on retryFailedOnly so subsequent ASSET_MISSING reports render-error, and includes P0-failed thumbnails on Contact Sheets',
    async () => {
      const dir = makeTempDir('seed-orch-stale-sidecar-');
      const orch = SeedStudioOrchestrator.create({ dataDir: dir });
      try {
        const scenePath = path.join(dir, 'retry-scene.png');
        copyFileSync(SCENE_LINEN, scenePath);

        const brand = orch.upsertBrandKit({
          name: 'Sidecar Guard Brand',
          primaryColor: '#0f172a',
          accentColor: '#c2410c',
          forbiddenWords: ['miracle'],
        });

        const planned = orch.planBatch({
          mode: 'matrix',
          brandId: brand.brandId,
          items: [
            {
              id: 'p0-then-missing',
              templateId: 'bold-hook-hero',
              ratios: ['1:1'],
              sceneImage: scenePath,
              slots: { headline: 'Miracle Serum Drops', cta: 'Shop Now' },
            },
          ],
        });

        await orch.attachAssets({
          batchId: planned.batchId,
          assets: [scenePath],
        });

        const run1 = await orch.submitBatch({ batchId: planned.batchId });
        expect(run1.status).toBe('PartialFailed');

        const audit1 = await orch.auditBatch({ batchId: planned.batchId });
        expect(audit1.p0Count).toBeGreaterThanOrEqual(1);
        expect(audit1.issues.some((i) => i.ruleId === 'forbidden-word')).toBe(true);
        expect(audit1.contactSheets.length).toBeGreaterThanOrEqual(1);

        unlinkSync(scenePath);

        const run2 = await orch.submitBatch({
          batchId: planned.batchId,
          retryFailedOnly: true,
        });
        expect(run2.status).toBe('PartialFailed');

        const audit2 = await orch.auditBatch({ batchId: planned.batchId });
        expect(audit2.issues.some((i) => i.ruleId === 'render-error')).toBe(true);
        expect(audit2.issues.some((i) => i.ruleId === 'forbidden-word')).toBe(false);
      } finally {
        await orch.close();
      }
    },
    120_000,
  );

  it('rejects empty/whitespace brandId and subjectId cleanly, scopes strict-subset brandColorOverride, and preserves logoAssetId/localeOverrides in recordToBrandKit', async () => {
    const dir = makeTempDir('seed-orch-validation-');
    const orch = SeedStudioOrchestrator.create({ dataDir: dir });
    try {
      await expect(
        orch.registerSubject({
          name: 'BadBrandSubject',
          imagePath: SCENE_LINEN,
          brandId: '   ',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

      expect(() =>
        orch.planBatch({
          mode: 'matrix',
          brandId: '',
          subjectId: '',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
        }),
      ).toThrowError(OrchestratorError);

      const nestedAccent = normalizeBrandKitInput({
        name: 'NestedAccentBrand',
        palette: { accent: '#f97316' },
        typography: {
          localeOverrides: {
            ja: { headingFont: 'Noto Sans JP' },
          },
        },
        logoAssetId: 'asset-logo-123',
      });
      expect(nestedAccent.dsl.approvedColourPairs).toContainEqual(['#ffffff', '#f97316']);

      const savedBrand = orch.upsertBrandKit({
        name: 'ScopedColorBrand',
        logoAssetId: 'asset-logo-999',
        typography: {
          headingFont: 'Archivo Black',
          bodyFont: 'Noto Sans SC',
          localeOverrides: { ja: { headingFont: 'Noto Sans JP' } },
        },
      });
      const rec = orch.repository.getBrandKit(savedBrand.brandId);
      const hydrated = recordToBrandKit(rec, { name: 'OverrideName' });
      expect(hydrated.logoAssetId).toBe('asset-logo-999');
      expect(hydrated.typography.localeOverrides?.ja?.headingFont).toBe('Noto Sans JP');

      const fallbackRecord = rec ? { ...rec, palette: { primary: '#0f172a' } } : null;
      const hydratedFallback = recordToBrandKit(fallbackRecord);
      expect(hydratedFallback.palette.accent).toBe('#c2410c');

      const planned = orch.planBatch({
        mode: 'matrix',
        brandId: savedBrand.brandId,
        templates: ['bold-hook-hero'],
        ratios: ['1:1', '4:5'],
        slots: { headline: 'Scoped Color', cta: 'Buy' },
      });
      await orch.attachAssets({
        batchId: planned.batchId,
        assets: [SCENE_LINEN],
      });
      await orch.submitBatch({ batchId: planned.batchId });

      const v1 = planned.variantIds[0]!;
      const v2 = planned.variantIds[1]!;
      await orch.mutateVariants({
        batchId: planned.batchId,
        variantIds: [v1],
        brandColor: '#059669',
      });

      const updatedBatch = orch.repository.getBatch(planned.batchId)!;
      const cfg = updatedBatch.config as {
        brandColorOverride?: string;
        itemOverridesByVariantId?: Record<string, { brandColorOverride?: string }>;
      };
      expect(cfg.brandColorOverride).toBeUndefined();
      expect(cfg.itemOverridesByVariantId?.[v1]?.brandColorOverride).toBe('#059669');
      expect(cfg.itemOverridesByVariantId?.[v2]?.brandColorOverride).toBeUndefined();
    } finally {
      await orch.close();
    }
  }, 120_000);

  it('enforces requireSceneAssets for cutout:false subjects and scene_bg slots even when subject has cutout', async () => {
    const dir = makeTempDir('seed-orch-req-assets-');
    const orch = SeedStudioOrchestrator.create({ dataDir: dir });
    try {
      const planned = orch.planBatch({
        mode: 'matrix',
        templates: ['us-vs-them'],
        ratios: ['1:1'],
        requireSceneAssets: true,
      });
      await expect(orch.submitBatch({ batchId: planned.batchId })).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });

      const noCutoutSubject = await orch.registerSubject({
        name: 'NoCutoutKettle',
        imagePath: SUBJECT_KETTLE,
        cutout: false,
      });
      const planNoCutout = orch.planBatch({
        mode: 'series',
        roles: ['clean-hero'],
        subjectId: noCutoutSubject.subjectId,
        ratios: ['1:1'],
        requireSceneAssets: true,
      });
      await expect(orch.submitBatch({ batchId: planNoCutout.batchId })).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });

      const cutoutSubject = await orch.registerSubject({
        name: 'CutoutKettle',
        imagePath: SUBJECT_KETTLE,
        cutout: true,
      });
      const planSceneBg = orch.planBatch({
        mode: 'series',
        roles: ['lifestyle-banner'],
        subjectId: cutoutSubject.subjectId,
        ratios: ['1:1'],
        requireSceneAssets: true,
      });
      await expect(orch.submitBatch({ batchId: planSceneBg.batchId })).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });
    } finally {
      await orch.close();
    }
  }, 120_000);

  it(
    'preserves scene_bg assetRef and sceneSourcePath when attaching a secondary targetSlot and renders distinct slot images',
    async () => {
      const dir = makeTempDir('seed-orch-multislot-');
      const orch = SeedStudioOrchestrator.create({ dataDir: dir });
      try {
        const scenePath = path.join(dir, 'primary-scene.png');
        const badgePath = path.join(dir, 'badge-only.png');
        copyFileSync(SCENE_LINEN, scenePath);
        copyFileSync(SCENE_TERRAZZO, badgePath);

        const htmlPath = path.join(dir, 'multi-slot.html');
        writeFileSync(
          htmlPath,
          `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; position: relative; font-family: sans-serif; }
    .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 1; }
    .fg { position: relative; z-index: 2; padding: 48px; display: flex; flex-direction: column; gap: 24px; }
    .headline { font-size: 48px; font-weight: 700; color: #0f172a; }
    .badge-img { width: 180px; height: 180px; object-fit: contain; }
  </style>
</head>
<body data-ratio="1:1">
  <img class="bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image","required":true}' src="" />
  <div class="fg">
    <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true}'>Multi Slot Test</h1>
    <img class="badge-img" data-slot="ratio_only_1_1_img" data-ratio-rule="only:1:1" data-slot-extras='{"role":"badge","required":true}' src="" />
  </div>
</body>
</html>`,
          'utf8',
        );

        await orch.registerTemplateFromHtml({
          id: 'multi-slot-attach-tpl',
          name: 'multi-slot-attach-tpl',
          htmlPath,
          ratios: ['1:1', '9:16'],
        });

        const planned = orch.planBatch({
          mode: 'matrix',
          templates: ['multi-slot-attach-tpl'],
          ratios: ['1:1', '9:16'],
          slots: { headline: 'Multi Slot Headline' },
        });

        const attachScene = await orch.attachAssets({
          batchId: planned.batchId,
          targetSlot: 'scene_bg',
          assets: [scenePath],
        });
        const attachBadge = await orch.attachAssets({
          batchId: planned.batchId,
          targetSlot: 'ratio_only_1_1_img',
          assets: [badgePath],
        });

        const sceneAssetId = attachScene.assetIds[0]!;
        const badgeAssetId = attachBadge.assetIds[0]!;
        expect(sceneAssetId).not.toBe(badgeAssetId);

        const variantsAfterAttach = orch.repository.listVariants(planned.batchId);
        expect(variantsAfterAttach).toHaveLength(2);
        for (const variant of variantsAfterAttach) {
          expect(variant.assetRefs.scene_bg).toBe(sceneAssetId);
          expect(variant.assetRefs.sceneSourcePath).toBe(path.resolve(scenePath));
          expect(variant.assetRefs.ratio_only_1_1_img).toBe(badgeAssetId);
        }

        const batchAfterAttach = orch.repository.getBatch(planned.batchId)!;
        const sceneBriefs = batchAfterAttach.assetBriefs.filter(
          (b) => b.targetSlot === 'scene_bg',
        );
        expect(sceneBriefs.length).toBeGreaterThan(0);
        for (const brief of sceneBriefs) {
          expect(brief.attachedAssetId).toBe(sceneAssetId);
        }

        const runResult = await orch.submitBatch({ batchId: planned.batchId });
        expect(runResult.status).toBe('Ready');

        const sceneB64 = readFileSync(scenePath).toString('base64');
        const badgeB64 = readFileSync(badgePath).toString('base64');
        const findImageSrcsByName = (
          nodes: ReadonlyArray<Record<string, unknown>>,
          targetName: string,
        ): string[] => {
          const out: string[] = [];
          for (const node of nodes) {
            if (node.type === 'image' && node.name === targetName && typeof node.src === 'string') {
              out.push(node.src);
            }
            if (Array.isArray(node.children)) {
              out.push(
                ...findImageSrcsByName(
                  node.children as ReadonlyArray<Record<string, unknown>>,
                  targetName,
                ),
              );
            }
          }
          return out;
        };

        const renderedVariants = orch.repository.listVariants(planned.batchId);
        const v1x1 = renderedVariants.find((v) => v.ratio === '1:1')!;
        const v9x16 = renderedVariants.find((v) => v.ratio === '9:16')!;

        const doc1x1 = await orch.objectStore.readJson<{
          slides: Array<{ nodes: Array<Record<string, unknown>> }>;
        }>(v1x1.documentV44RelPath!);
        const doc9x16 = await orch.objectStore.readJson<{
          slides: Array<{ nodes: Array<Record<string, unknown>> }>;
        }>(v9x16.documentV44RelPath!);

        const sceneSrcs1x1 = findImageSrcsByName(doc1x1.slides[0]!.nodes, 'scene_bg');
        const badgeSrcs1x1 = findImageSrcsByName(doc1x1.slides[0]!.nodes, 'ratio_only_1_1_img');
        const sceneSrcs9x16 = findImageSrcsByName(doc9x16.slides[0]!.nodes, 'scene_bg');
        const badgeSrcs9x16 = findImageSrcsByName(doc9x16.slides[0]!.nodes, 'ratio_only_1_1_img');

        expect(sceneSrcs1x1).toHaveLength(1);
        expect(sceneSrcs1x1[0]).toContain(sceneB64);
        expect(badgeSrcs1x1).toHaveLength(1);
        expect(badgeSrcs1x1[0]).toContain(badgeB64);

        expect(sceneSrcs9x16).toHaveLength(1);
        expect(sceneSrcs9x16[0]).toContain(sceneB64);
        expect(badgeSrcs9x16).toHaveLength(0);
      } finally {
        await orch.close();
      }
    },
    120_000,
  );

  it(
    'Tier 5 hardening (pure Node/SQLite/HTTP): blocks traversal IDs, unsafe fonts/keys, empty variantIds, refreshes dedup sceneSourcePath, and returns 413/400/404',
    async () => {
      const dir = makeTempDir('seed-orch-t5-fast-');
      const orch = createTrackedOrch(dir);
      const noChromiumOrch = SeedStudioOrchestrator.create({
        dataDir: path.join(dir, 'no-chromium-data'),
        renderDistDir: path.join(dir, 'nonexistent-render-dist'),
      });
      activeOrchs.push(noChromiumOrch);
      try {
        await expect(
          orch.registerSubject({
            name: 'TraversalSubj',
            imagePath: path.join(dir, 'missing-subject.png'),
            id: '../../outside',
            cutout: false,
          }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

        await expect(
          noChromiumOrch.registerTemplateFromHtml({
            id: '../../evil',
            html: '<html><body><div data-slot="headline">Hi</div></body></html>',
          }),
        ).rejects.toSatisfy((err: unknown) => {
          return (
            err instanceof OrchestratorError &&
            err.code === 'INVALID_INPUT' &&
            !err.message.includes('render.html')
          );
        });

        await expect(
          orch.registerTemplateFromHtml({
            id: '../../evil',
            html: '<html><body><div data-slot="headline">Hi</div></body></html>',
          }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

      expect(() =>
        normalizeBrandKitInput({ id: '   ', name: 'WhitespaceId' }),
      ).toThrowError(OrchestratorError);
      for (const badFont of [
        'Evil</style><div data-slot="x">',
        'Inter /* unclosed',
        'Inter */ body { color: red }',
        "'Inter",
      ]) {
        expect(() =>
          normalizeBrandKitInput({
            name: 'InjectionBrand',
            typography: {
              headingFont: badFont,
              bodyFont: 'Noto Sans SC',
            },
          }),
        ).toThrowError(OrchestratorError);
      }

      const sceneA = path.join(dir, 'scene-a.png');
      const sceneB = path.join(dir, 'scene-b.png');
      copyFileSync(SCENE_LINEN, sceneA);
      copyFileSync(SCENE_LINEN, sceneB);

      const dedupPlanA = orch.planBatch({
        mode: 'matrix',
        templates: ['bold-hook-hero'],
        ratios: ['1:1'],
      });
      await orch.attachAssets({
        batchId: dedupPlanA.batchId,
        assets: [sceneA],
      });
      unlinkSync(sceneA);

      const dedupPlanB = orch.planBatch({
        mode: 'matrix',
        templates: ['bold-hook-hero'],
        ratios: ['1:1'],
      });
      const protoBindings = JSON.parse(`{"__proto__":"${sceneB.replaceAll('\\', '\\\\')}"}`) as Record<
        string,
        string
      >;
      await expect(
        orch.attachAssets({
          batchId: dedupPlanB.batchId,
          assets: [sceneB],
          assetBindings: protoBindings,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

      for (const badTargetSlot of ['', '   ', '__proto__', 'constructor', 'prototype']) {
        await expect(
          orch.attachAssets({
            batchId: dedupPlanB.batchId,
            assets: [sceneB],
            targetSlot: badTargetSlot,
          }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      }
      expect(orch.repository.getBatch(dedupPlanB.batchId)?.status).toBe('Planned');
      const vBBefore = orch.repository.listVariants(dedupPlanB.batchId)[0]!;
      expect(Object.keys(vBBefore.assetRefs)).not.toContain('scene_bg');

      await orch.attachAssets({
        batchId: dedupPlanB.batchId,
        assets: [sceneB],
        assetBindings: { scene_bg: sceneB },
      });
      const vB = orch.repository.listVariants(dedupPlanB.batchId)[0]!;
      expect(vB.assetRefs.sceneSourcePath).toBe(path.resolve(sceneB));

      await expect(
        orch.mutateVariants({
          batchId: dedupPlanB.batchId,
          variantIds: [],
          brandColor: '#059669',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

      const missingAssetRec = orch.repository.registerAsset({
        id: 'asset-missing-disk-t5',
        kind: 'scene_bg',
        relPath: 'scenes/nonexistent/file.png',
        sha256: 'deadbeef'.repeat(8),
        mime: 'image/png',
        bytes: 100,
      });
      const server = await startReviewServer(orch, { port: 0 });
      try {
        const badUriRes = await fetch(`${server.url}api/batches/%ZZ`);
        expect(badUriRes.status).toBe(400);

        const badTriageRes = await fetch(`${server.url}api/batches/${dedupPlanB.batchId}/triage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ variantIds: [{}], decision: 'kept' }),
        });
        expect(badTriageRes.status).toBe(400);

        const emptyTriageRes = await fetch(`${server.url}api/batches/${dedupPlanB.batchId}/triage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ variantIds: [], decision: 'kept' }),
        });
        expect(emptyTriageRes.status).toBe(400);

        const badMutateRes = await fetch(`${server.url}api/batches/${dedupPlanB.batchId}/mutate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ variantIds: 'not-an-array', brandColor: 123 }),
        });
        expect(badMutateRes.status).toBe(400);

        const protoMutateRes = await fetch(`${server.url}api/batches/${dedupPlanB.batchId}/mutate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"slotPatch":{"__proto__":"pwned"}}',
        });
        expect(protoMutateRes.status).toBe(400);
        expect(await protoMutateRes.text()).toContain('Forbidden slotPatch key');

        const emptyMutateRes = await fetch(`${server.url}api/batches/${dedupPlanB.batchId}/mutate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ variantIds: [], brandColor: '#059669' }),
        });
        expect(emptyMutateRes.status).toBe(400);

        const missingAssetRes = await fetch(`${server.url}api/assets/${missingAssetRec.id}`);
        expect(missingAssetRes.status).toBe(404);

        const oversizedBody = JSON.stringify({
          variantIds: [vB.id],
          decision: 'kept',
          pad: 'x'.repeat(2 * 1024 * 1024 + 4096),
        });
        const tooLargeRes = await fetch(`${server.url}api/batches/${dedupPlanB.batchId}/triage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: oversizedBody,
        });
        expect(tooLargeRes.status).toBe(413);
      } finally {
        await server.close();
      }
    } finally {
      await orch.close();
    }
  }, 10_000);

  it(
    'Tier 5 hardening: registerSubject trims kettle cutout for clean-hero across 1:1 & 16:9 and persists P0 summary counts',
    async () => {
      const dir = makeTempDir('seed-orch-t5-cutout-');
      const orch = createTrackedOrch(dir);
      try {
        const kettleSubj = await orch.registerSubject({
          name: 'Ceramic Kettle',
          imagePath: SUBJECT_KETTLE,
          cutout: true,
        });
        const cleanPlan = orch.planBatch({
          mode: 'series',
          roles: ['clean-hero'],
          subjectId: kettleSubj.subjectId,
          ratios: ['1:1', '16:9'],
          requireSceneAssets: true,
        });
        const cleanRun = await orch.submitBatch({ batchId: cleanPlan.batchId });
        expect(cleanRun.status).toBe('Ready');

        const p0Brand = orch.upsertBrandKit({
          name: 'P0 Summary Brand',
          forbiddenWords: ['miracle'],
        });
        const p0Plan = orch.planBatch({
          mode: 'matrix',
          brandId: p0Brand.brandId,
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
          slots: { headline: 'Miracle Serum', cta: 'Buy' },
        });
        await orch.attachAssets({ batchId: p0Plan.batchId, assets: [SCENE_LINEN] });
        await orch.submitBatch({ batchId: p0Plan.batchId });
        const p0Batch = orch.repository.getBatch(p0Plan.batchId)!;
        expect((p0Batch.summary as { p0Count?: number } | null)?.p0Count).toBeGreaterThanOrEqual(1);
      } finally {
        await orch.close();
      }
    },
    90_000,
  );

  it(
    'Tier 5 hardening: mutator deduplicates variantIds, scopes brandColorOverride, and scopes claimNextVariant',
    async () => {
      const dir = makeTempDir('seed-orch-t5-mut-');
      const orch = createTrackedOrch(dir);
      try {
        const mutPlan = orch.planBatch({
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1', '4:5'],
          slots: { headline: 'Initial Copy', cta: 'Buy Now' },
        });
        await orch.attachAssets({ batchId: mutPlan.batchId, assets: [SCENE_LINEN] });
        const [mv1, mv2] = mutPlan.variantIds as [string, string];

        await orch.submitBatch({ batchId: mutPlan.batchId });
        await orch.mutateVariants({
          batchId: mutPlan.batchId,
          variantIds: [mv2],
          brandColor: '#112233',
        });

        await expect(
          orch.mutateVariants({
            batchId: mutPlan.batchId,
            variantIds: [mv1],
            actions: [{ type: 'history/undo' }],
            slotPatch: { headline: 'Conflict' },
          }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

        const dedupMut = await orch.mutateVariants({
          batchId: mutPlan.batchId,
          variantIds: [mv1, mv1],
          brandColor: '#059669',
        });
        expect(dedupMut.mutatedVariantIds).toEqual([mv1]);
        const batchAfterMut = orch.repository.getBatch(mutPlan.batchId)!;
        const mutCfg = batchAfterMut.config as {
          brandColorOverride?: string;
          itemOverridesByVariantId?: Record<string, { brandColorOverride?: string }>;
        };
        expect(mutCfg.brandColorOverride).toBeUndefined();
        expect(mutCfg.itemOverridesByVariantId?.[mv1]?.brandColorOverride).toBe('#059669');
        expect(mutCfg.itemOverridesByVariantId?.[mv2]?.brandColorOverride).toBe('#112233');

        const scopedPlan = orch.planBatch({
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1', '4:5'],
          slots: { headline: 'Scoped Claim Test', cta: 'Shop' },
        });
        await orch.attachAssets({ batchId: scopedPlan.batchId, assets: [SCENE_LINEN] });
        const [sv1, sv2] = scopedPlan.variantIds as [string, string];
        await orch.mutateVariants({
          batchId: scopedPlan.batchId,
          variantIds: [sv1],
          slotPatch: { headline: 'Only SV1 Mutated' },
        });
        const sv1Rec = orch.repository.getVariant(sv1)!;
        const sv2Rec = orch.repository.getVariant(sv2)!;
        expect(sv1Rec.status).toBe('ready');
        expect(sv2Rec.status).toBe('queued');
      } finally {
        await orch.close();
      }
    },
    90_000,
  );

  it(
    'P1 upstream flow: analyzes subject lighting, injects assetBriefs guidance, and serves create-batch review endpoints',
    async () => {
      const dir = makeTempDir('seed-orch-p1-');
      const orch = createTrackedOrch(dir);
      try {
        const subjectBytes = readFileSync(SUBJECT_KETTLE);
        const sceneBytes = readFileSync(SCENE_LINEN);
        const subjectDataUrl = `data:image/png;base64,${subjectBytes.toString('base64')}`;
        const sceneDataUrl = `data:image/png;base64,${sceneBytes.toString('base64')}`;

        const server = await startReviewServer(orch, { port: 0 });
        try {
          const tplRes = await fetch(`${server.url}api/templates`);
          expect(tplRes.status).toBe(200);
          const tplJson = (await tplRes.json()) as {
            templates: Array<{ id: string; mode: string }>;
          };
          expect(tplJson.templates.length).toBeGreaterThanOrEqual(16);

          const uploadRes = await fetch(`${server.url}api/subjects/upload`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: 'Kettle Studio',
              dataUrl: subjectDataUrl,
              cutout: false,
            }),
          });
          expect(uploadRes.status).toBe(201);
          const uploaded = (await uploadRes.json()) as {
            subjectId: string;
            cutoutUrl: string | null;
            lighting: {
              temperatureBand: string;
              estimatedKelvin: number;
              promptGuidance: string;
            } | null;
          };
          expect(uploaded.subjectId).toMatch(/^subj-/);
          expect(uploaded.cutoutUrl).toMatch(/^\/api\/assets\//);
          expect(uploaded.lighting).not.toBeNull();
          expect(uploaded.lighting?.promptGuidance).toContain('Match subject ');

          const planned = orch.planBatch({
            mode: 'matrix',
            subjectId: uploaded.subjectId,
            templates: ['feature-callout'],
            ratios: ['4:5'],
          });
          expect(planned.assetBriefs[0]?.prompt).toContain(uploaded.lighting!.promptGuidance);

          const createRes = await fetch(`${server.url}api/batches/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'matrix',
              subjectId: uploaded.subjectId,
              templateIds: ['feature-callout'],
              ratios: ['4:5'],
              locales: ['en'],
              brandName: 'Kettle Lab',
              brandColor: '#245a46',
              headline: 'Pour-Over Precision Daily',
              subheadline: 'Matte ceramic body with ergonomic gooseneck control',
              callouts: ['Even thermal retention', 'Balanced pour spout', 'Compact counter footprint'],
              cta: 'Shop Now',
              sceneDataUrl,
              cutoutOverlay: true,
            }),
          });
          expect(createRes.status).toBe(201);
          const created = (await createRes.json()) as {
            batchId: string;
            status: string;
            variants: Array<{ variantId: string; status: string; p0Count: number }>;
          };
          expect(created.batchId).toMatch(/^batch-/);
          expect(created.variants).toHaveLength(1);
          expect(created.variants[0]?.status).toBe('ready');
          expect(created.variants[0]?.p0Count).toBe(0);
        } finally {
          await server.close();
        }
      } finally {
        await orch.close();
      }
    },
    90_000,
  );
});
