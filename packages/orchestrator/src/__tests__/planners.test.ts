import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openStorage } from '@seedstudio/storage';
import { ensureBuiltinTemplates, recordToBlueprint } from '../adapters.js';
import { generateAssetBriefs, planBatchVariants } from '../planners.js';
import { OrchestratorError } from '../types.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = path.join(os.tmpdir(), `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('orchestrator planners', () => {
  it('plans matrix batch with orthogonal sampling cap and factorTags attribution', () => {
    const dir = makeTempDir('seed-orch-plan-');
    const storage = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
    });
    try {
      ensureBuiltinTemplates(storage.repository);
      const out = planBatchVariants(
        'batch-matrix-01',
        {
          mode: 'matrix',
          templates: ['us-vs-them', 'bold-hook-hero', 'feature-callout', 'price-anchor'],
          ratios: ['1:1', '4:5', '9:16', '16:9'],
          locales: ['en', 'de', 'fr', 'es'],
          angles: ['a1', 'a2', 'a3', 'a4'],
          maxVariants: 12,
        },
        storage.repository,
        'Vitamin C Serum',
      );

      expect(out.samplingStrategy).toBe('orthogonal');
      expect(out.variants).toHaveLength(12);
      expect(out.assetBriefs.length).toBeGreaterThanOrEqual(3);
      expect(out.assetBriefs.length).toBeLessThanOrEqual(5);

      const seenTemplates = new Set(out.variants.map((v) => v.templateId));
      const seenRatios = new Set(out.variants.map((v) => v.ratio));
      expect(seenTemplates.size).toBe(4);
      expect(seenRatios.size).toBe(4);
      for (const variant of out.variants) {
        expect(variant.factorTags.templateId).toBe(variant.templateId);
        expect(variant.factorTags.ratio).toBe(variant.ratio);
        expect(variant.factorTags.locale).toBe(variant.locale);
      }
    } finally {
      storage.close();
    }
  });

  it('plans series batch with ordered roles and rejects empty roles', () => {
    const dir = makeTempDir('seed-orch-series-');
    const storage = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
    });
    try {
      ensureBuiltinTemplates(storage.repository);

      expect(() =>
        planBatchVariants(
          'batch-series-bad',
          { mode: 'series', roles: [] },
          storage.repository,
        ),
      ).toThrowError(OrchestratorError);

      const out = planBatchVariants(
        'batch-series-ok',
        {
          mode: 'series',
          roles: ['clean-hero', 'lifestyle-banner', 'spec-table', 'trust-guarantee'],
          ratios: ['1:1', '4:5'],
        },
        storage.repository,
      );

      expect(out.samplingStrategy).toBe('series');
      expect(out.variants).toHaveLength(8);
      expect(out.variants.map((v) => v.role)).toEqual([
        'clean-hero',
        'clean-hero',
        'lifestyle-banner',
        'lifestyle-banner',
        'spec-table',
        'spec-table',
        'trust-guarantee',
        'trust-guarantee',
      ]);
      expect(out.variants.map((v) => v.sequenceIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    } finally {
      storage.close();
    }
  });

  it('generates 3-5 assetBriefs with safe-area whitespace instructions', () => {
    const briefs = generateAssetBriefs(
      'batch-briefs',
      [
        {
          id: 'v1',
          templateId: 'bold-hook-hero',
          ratio: '9:16',
          locale: 'en',
          role: null,
          sequenceIndex: 0,
          safeZone: 'tiktok',
          cutoutOverlay: false,
          factorTags: {},
          slotValues: {},
          assetRefs: {},
        },
      ],
      'Matcha Tin',
    );

    expect(briefs.length).toBeGreaterThanOrEqual(3);
    expect(briefs.length).toBeLessThanOrEqual(5);
    expect(briefs[0]?.prompt).toContain('Matcha Tin');
    expect(briefs[0]?.safeAreaHint).toContain('TikTok');
  });

  it('parses data-ratio-rule into slot supportedRatios when planning via templateHtmlPath', () => {
    const dir = makeTempDir('seed-orch-ratiorule-');
    const htmlPath = path.join(dir, 'ratio-rule.html');
    writeFileSync(
      htmlPath,
      `<!doctype html><html><body>
        <div data-slot="headline" data-slot-extras='{"role":"headline","required":true}'>Title</div>
        <div data-slot="square_only" data-ratio-rule="only:1:1" data-slot-extras='{"role":"body","required":true}'>Square</div>
        <img data-slot='hide_vertical_img' data-ratio-rule='hide:9:16' data-slot-extras='{"role":"hero-image","required":true}' />
      </body></html>`,
      'utf8',
    );
    const storage = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
    });
    try {
      ensureBuiltinTemplates(storage.repository);
      const out = planBatchVariants(
        'batch-ratio-html',
        {
          mode: 'matrix',
          items: [
            {
              id: 'item-1',
              templateId: 'ratio-custom',
              templateHtmlPath: htmlPath,
              ratios: ['9:16'],
            },
          ],
        },
        storage.repository,
      );
      expect(out.variants).toHaveLength(1);
      const saved = storage.repository.getTemplate('ratio-custom');
      expect(saved).toBeDefined();
      const slots = saved ? recordToBlueprint(saved).slots : [];
      const headline = slots.find((s) => s.id === 'headline');
      const squareOnly = slots.find((s) => s.id === 'square_only');
      const hideVerticalImg = slots.find((s) => s.id === 'hide_vertical_img');
      expect(headline?.supportedRatios).toBeUndefined();
      expect(squareOnly?.required).toBe(true);
      expect(squareOnly?.supportedRatios).toEqual(['1:1']);
      expect(hideVerticalImg?.required).toBe(true);
      expect(hideVerticalImg?.supportedRatios).toEqual(['1:1', '4:5', '16:9']);
    } finally {
      storage.close();
    }
  });

  it('strips prototype keys and merges mixed duplicate data-slot tags identically to register.ts when planning via templateHtmlPath', () => {
    const dir = makeTempDir('seed-orch-plan-t5-');
    const htmlPath = path.join(dir, 'mixed-dup.html');
    writeFileSync(
      htmlPath,
      `<!doctype html><html><body>
        <div data-slot="unsafe_slot" data-slot-extras='{"role":"body","required":"bad_type","__proto__":{"polluted":true},"constructor":{"polluted":1},"prototype":{"polluted":2}}'>Body</div>
        <div data-slot="mixed_dup" data-ratio-rule="only:9:16">Vertical text</div>
        <img data-slot="mixed_dup" data-ratio-rule="only:1:1" data-slot-extras='{"role":"badge","required":true}' src="" />
      </body></html>`,
      'utf8',
    );
    const storage = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
    });
    try {
      ensureBuiltinTemplates(storage.repository);
      planBatchVariants(
        'batch-t5-plan',
        {
          mode: 'matrix',
          items: [
            {
              id: 'item-1',
              templateId: 'mixed-dup-tpl',
              templateHtmlPath: htmlPath,
              ratios: ['1:1', '9:16'],
            },
          ],
        },
        storage.repository,
      );
      const saved = storage.repository.getTemplate('mixed-dup-tpl')!;
      const slots = recordToBlueprint(saved).slots;
      const unsafeSlot = slots.find((s) => s.id === 'unsafe_slot');
      expect(unsafeSlot?.required).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(unsafeSlot?.extras ?? {}, '__proto__')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(unsafeSlot?.extras ?? {}, 'constructor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(unsafeSlot?.extras ?? {}, 'prototype')).toBe(false);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();

      const mixedSlot = slots.find((s) => s.id === 'mixed_dup');
      expect(mixedSlot?.kind).toBe('image');
      expect(mixedSlot?.role).toBe('badge');
      expect(mixedSlot?.required).toBe(true);
      expect(mixedSlot?.supportedRatios).toEqual(['1:1', '9:16']);
    } finally {
      storage.close();
    }
  });
});
