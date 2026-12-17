import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openStorage, StorageError } from '../index';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seedstudio-repo-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('StorageRepository CRUD & lifecycle', () => {
  it('persists BrandKit, Subject, TemplateBlueprint, AssetRef, Batch, and Variant across reopen', () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, 'db.sqlite');
    const objectRootDir = path.join(dir, 'objects');
    let tick = 1_700_000_000_000;

    const ctx1 = openStorage({ dbPath, objectRootDir, now: () => (tick += 100) });
    try {
      const { repository, objectStore } = ctx1;

      const brand = repository.upsertBrandKit({
        id: 'brand_tea',
        name: 'Seed Tea Co.',
        palette: { primary: '#1b4332', surface: '#fefae0' },
        fonts: { heading: 'Noto Sans' },
        tone: 'clean organic',
        forbiddenWords: ['cure', 'miracle'],
        defaultDisclaimers: ['Results vary'],
      });
      expect(brand.name).toBe('Seed Tea Co.');

      const updatedBrand = repository.upsertBrandKit({
        id: 'brand_tea',
        name: 'Seed Tea Studio',
        palette: { primary: '#1b4332', surface: '#ffffff' },
      });
      expect(updatedBrand.createdAt).toBe(brand.createdAt);
      expect(updatedBrand.updatedAt).toBeGreaterThan(brand.updatedAt);

      const subject = repository.upsertSubject({
        id: 'subj_matcha',
        brandId: 'brand_tea',
        title: 'Organic Matcha Tin 100g',
        sku: 'MT-100',
        locale: 'en',
        priceInfo: { amount: 24.99, currency: 'USD' },
        claims: ['100% Ceremonial Grade'],
      });
      expect(repository.listSubjects('brand_tea')).toHaveLength(1);
      expect(subject.sku).toBe('MT-100');

      const builtinTpl = repository.upsertTemplate({
        id: 'bold-hook-hero',
        name: 'Bold Hook Hero',
        sourceKind: 'builtin',
        mode: 'matrix',
        category: 'performance-ad',
        tags: ['hero', 'hook'],
        htmlSource: '<div data-slot="headline">Headline</div>',
        supportedRatios: ['1:1', '4:5', '9:16'],
        slotSchema: { headline: { type: 'text' } },
      });
      expect(builtinTpl.archivedAt).toBeNull();

      const customTpl = repository.upsertTemplate({
        id: 'custom-promo',
        name: 'Custom Promo',
        sourceKind: 'custom',
        mode: 'series',
        category: 'custom',
        htmlSource: '<div data-slot="title">Title</div>',
        supportedRatios: ['4:5'],
      });
      expect(customTpl.sourceKind).toBe('custom');

      expect(repository.listTemplates({ mode: 'matrix', ratio: '9:16' })).toHaveLength(1);
      expect(repository.listTemplates({ q: 'custom' })).toHaveLength(1);

      const archivedCustom = repository.archiveTemplate('custom-promo');
      expect(archivedCustom.archivedAt).not.toBeNull();
      expect(repository.listTemplates({ includeArchived: false })).toHaveLength(1);
      expect(repository.listTemplates({ includeArchived: true })).toHaveLength(2);
      expect(repository.deleteTemplate('custom-promo')).toBe(true);

      expect(() => repository.deleteTemplate('bold-hook-hero')).toThrowError(StorageError);

      const cutoutWrite = objectStore.putContentAddressed(
        'cutouts',
        'png',
        Buffer.from('fake-png-content'),
      );
      const asset = repository.registerAsset({
        id: 'asset_cutout_1',
        kind: 'cutout',
        subjectId: 'subj_matcha',
        relPath: cutoutWrite.relPath,
        sha256: cutoutWrite.sha256,
        mime: 'image/png',
        bytes: cutoutWrite.bytes,
        width: 800,
        height: 800,
        alphaBounds: { x: 100, y: 100, width: 400, height: 500 },
      });
      expect(repository.getAssetBySha256(cutoutWrite.sha256)?.id).toBe(asset.id);
      expect(repository.listAssets({ kind: 'cutout', subjectId: 'subj_matcha' })).toHaveLength(1);

      const batch = repository.createBatch({
        id: 'batch_1',
        brandId: 'brand_tea',
        subjectId: 'subj_matcha',
        mode: 'matrix',
        config: { ratios: ['1:1', '4:5'] },
        assetBriefs: [{ id: 'brief_1', prompt: 'Marble table', aspectRatio: '1:1' }],
      });
      expect(batch.status).toBe('Planned');

      const readyBatch = repository.attachBatchAssets('batch_1', {
        assetBriefs: [{ id: 'brief_1', prompt: 'Marble table', aspectRatio: '1:1', attached: true }],
      });
      expect(readyBatch.status).toBe('AssetsReady');

      const variants = repository.createVariants([
        {
          id: 'var_1',
          batchId: 'batch_1',
          templateId: 'bold-hook-hero',
          ratio: '1:1',
          locale: 'en',
          sequenceIndex: 0,
          factorTags: { hook: 'benefit' },
          slotValues: { headline: 'Pure Energy' },
        },
        {
          id: 'var_2',
          batchId: 'batch_1',
          templateId: 'bold-hook-hero',
          ratio: '4:5',
          locale: 'de',
          sequenceIndex: 1,
          factorTags: { hook: 'social' },
          slotValues: { headline: 'Reine Energie' },
        },
      ]);
      expect(variants).toHaveLength(2);
      expect(() => repository.deleteTemplate('bold-hook-hero')).toThrowError(StorageError);

      repository.updateVariantDecision('var_1', 'kept');
      expect(repository.bulkUpdateVariantDecision('batch_1', ['var_2'], 'rejected')).toBe(1);

      const counts = repository.getBatchProgressCounts('batch_1');
      expect(counts).toEqual({
        total: 2,
        queued: 0,
        running: 0,
        ready: 0,
        failed: 0,
        kept: 1,
        rejected: 1,
      });

      const mutated = repository.prepareVariantMutation('var_1', {
        slotValues: { headline: 'Updated Pure Energy' },
        jobPayload: { reason: 'rewrite' },
      });
      expect(mutated.variant.version).toBe(2);
      expect(mutated.variant.status).toBe('queued');
      expect(mutated.job.kind).toBe('mutate_variant');
    } finally {
      ctx1.close();
    }

    const ctx2 = openStorage({ dbPath, objectRootDir });
    try {
      const persisted = ctx2.repository.getVariant('var_1');
      expect(persisted?.version).toBe(2);
      expect(persisted?.slotValues).toEqual({ headline: 'Updated Pure Energy' });
      expect(ctx2.repository.listVariants('batch_1', { locale: 'de' })).toHaveLength(1);
    } finally {
      ctx2.close();
    }
  });

  it('enforces foreign key constraints on variants referencing missing batch or template', () => {
    const dir = makeTempDir();
    const ctx = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
    });
    try {
      expect(() =>
        ctx.repository.createVariants([
          {
            id: 'var_orphan',
            batchId: 'missing_batch',
            templateId: 'missing_template',
            ratio: '1:1',
            locale: 'en',
          },
        ]),
      ).toThrowError(StorageError);
    } finally {
      ctx.close();
    }
  });

  it('refuses downgrading a builtin template to custom in upsertTemplate', () => {
    const dir = makeTempDir();
    const ctx = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
    });
    try {
      ctx.repository.upsertTemplate({
        id: 'tpl_builtin_guard',
        name: 'Builtin Guard',
        sourceKind: 'builtin',
        mode: 'matrix',
        category: 'ad',
        htmlSource: '<div>Hi</div>',
        supportedRatios: ['1:1'],
      });

      try {
        ctx.repository.upsertTemplate({
          id: 'tpl_builtin_guard',
          name: 'Downgraded',
          sourceKind: 'custom',
          mode: 'matrix',
          category: 'ad',
          htmlSource: '<div>Hi</div>',
          supportedRatios: ['1:1'],
        });
        expect.unreachable('Expected CONFLICT on builtin->custom downgrade');
      } catch (err) {
        expect(err).toBeInstanceOf(StorageError);
        expect((err as StorageError).code).toBe('CONFLICT');
      }

      expect(ctx.repository.getTemplate('tpl_builtin_guard')?.sourceKind).toBe('builtin');
    } finally {
      ctx.close();
    }
  });
});
