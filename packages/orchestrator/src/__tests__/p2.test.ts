import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { closeSharedBrowser } from '@seedstudio/creative-audit';
import { SeedStudioOrchestrator } from '../facade.js';
import { startReviewServer } from '../reviewServer.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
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
    if (orch) await orch.close().catch(() => undefined);
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await closeSharedBrowser();
});

describe('P2 workflows: scene generation, native-html + lazy v44, attribution CSV & iteration, library reuse', () => {
  it(
    'runs native-html fast render with auto-generated scenes, lazily compiles v44 on demand, analyzes CSV attribution, iterates winner, and serves BrandKit/Subject libraries',
    async () => {
      const dir = makeTempDir('seed-orch-p2-');
      const orch = createTrackedOrch(dir);
      const server = await startReviewServer(orch, { port: 0 });
      try {
        const brandRes = await fetch(`${server.url}api/brand-kits`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Lumina P2',
            primary: '#245a46',
            accent: '#d97706',
            defaultLocale: 'en',
            forbiddenWords: ['miracle'],
          }),
        });
        expect(brandRes.status).toBe(201);
        const savedBrand = (await brandRes.json()) as {
          brandId: string;
          name: string;
          primary: string;
          accent: string;
        };
        expect(savedBrand.name).toBe('Lumina P2');
        expect(savedBrand.primary).toBe('#245a46');
        expect(savedBrand.accent).toBe('#d97706');

        const listBrandsRes = await fetch(`${server.url}api/brand-kits`);
        expect(listBrandsRes.status).toBe(200);
        const listBrands = (await listBrandsRes.json()) as {
          brandKits: Array<{ brandId: string; name: string }>;
        };
        expect(listBrands.brandKits.some((b) => b.brandId === savedBrand.brandId)).toBe(true);

        const subjectBytes = readFileSync(SUBJECT_KETTLE);
        const uploadRes = await fetch(`${server.url}api/subjects/upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Kettle P2',
            dataUrl: `data:image/png;base64,${subjectBytes.toString('base64')}`,
            cutout: false,
          }),
        });
        expect(uploadRes.status).toBe(201);
        const uploadedSubj = (await uploadRes.json()) as { subjectId: string };

        const listSubjRes = await fetch(`${server.url}api/subjects`);
        expect(listSubjRes.status).toBe(200);
        const listSubj = (await listSubjRes.json()) as {
          subjects: Array<{ subjectId: string; name: string }>;
        };
        expect(listSubj.subjects.some((s) => s.subjectId === uploadedSubj.subjectId)).toBe(true);

        const createRes = await fetch(`${server.url}api/batches/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'matrix',
            renderMode: 'native-html',
            brandId: savedBrand.brandId,
            subjectId: uploadedSubj.subjectId,
            templateIds: ['feature-callout', 'bold-hook-hero'],
            ratios: ['4:5'],
            locales: ['en'],
            headline: 'Velvet Pour Daily Routine',
            subheadline: 'Precision thermal control built for slow mornings',
            cta: 'Shop Now',
            autoGenerateScenes: true,
            sceneProvider: 'stub-local',
          }),
        });
        expect(createRes.status).toBe(201);
        const created = (await createRes.json()) as {
          batchId: string;
          status: string;
          variants: Array<{ variantId: string; status: string; templateId: string }>;
        };
        expect(created.variants).toHaveLength(2);
        expect(created.variants.every((v) => v.status === 'ready')).toBe(true);

        const v1 = created.variants[0]!;
        const v2 = created.variants[1]!;
        expect(orch.repository.getVariant(v1.variantId)?.documentV44RelPath).toBeNull();

        const lazyV44Res = await fetch(`${server.url}api/variants/${encodeURIComponent(v1.variantId)}/v44`);
        expect(lazyV44Res.status).toBe(200);
        const lazyDoc = (await lazyV44Res.json()) as { documentV44: { slides: unknown[] } };
        expect(Array.isArray(lazyDoc.documentV44.slides)).toBe(true);
        expect(orch.repository.getVariant(v1.variantId)?.documentV44RelPath).not.toBeNull();

        const csvText = [
          '\uFEFFad_name,impressions,clicks,spend,conversions,revenue',
          `"${created.batchId}__${v1.variantId}__${v1.templateId}",20000,760,$210.00,42,"$1,890.00"`,
          `"${created.batchId}__${v2.variantId}__${v2.templateId}",18000,290,$240.00,11,$495.00`,
          'unmatched-legacy-ad,5000,50,100,1,40',
        ].join('\n');

        const attrRes = await fetch(
          `${server.url}api/batches/${encodeURIComponent(created.batchId)}/attribution`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ csvText }),
          },
        );
        expect(attrRes.status).toBe(200);
        const attrReport = (await attrRes.json()) as {
          matchedRowCount: number;
          unmatchedRows: string[];
          recommendedWinnerVariantId: string | null;
          recommendedLockFactors: string[];
          factorLift: Array<{ dimension: string; value: string }>;
        };
        expect(attrReport.matchedRowCount).toBe(2);
        expect(attrReport.unmatchedRows).toEqual(['unmatched-legacy-ad']);
        expect(attrReport.recommendedWinnerVariantId).toBe(v1.variantId);
        expect(attrReport.recommendedLockFactors).toContain('template');
        expect(attrReport.factorLift.length).toBeGreaterThanOrEqual(2);

        const iterateRes = await fetch(
          `${server.url}api/batches/${encodeURIComponent(created.batchId)}/iterate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              variantId: v1.variantId,
              lockFactors: ['template', 'ratio'],
              maxVariants: 2,
            }),
          },
        );
        expect(iterateRes.status).toBe(201);
        const childBatch = (await iterateRes.json()) as {
          batchId: string;
          variants: Array<{ variantId: string; status: string; templateId: string }>;
        };
        expect(childBatch.batchId).not.toBe(created.batchId);
        expect(childBatch.variants.length).toBeGreaterThanOrEqual(1);
        expect(childBatch.variants.every((v) => v.templateId === v1.templateId)).toBe(true);
        expect(childBatch.variants.every((v) => v.status === 'ready')).toBe(true);
      } finally {
        await server.close();
      }
    },
    90_000,
  );
});
