import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createTempWorkDir,
  expectArrayField,
  expectNumberField,
  expectRecord,
  expectStringField,
  hasZipMagic,
  readNonEmptyText,
  resolveRepoPath,
  writeTempJson,
} from '../helpers/assertHelpers.js';
import {
  cliBatchAttach,
  cliBatchAudit,
  cliBatchExport,
  cliBatchPlan,
  cliBatchRun,
} from '../helpers/cliDriver.js';
import { readTemplateHtml } from '../helpers/fixturesLoader.js';
import { isLiveSurfaceEnabled, resolveWebBaseUrl } from '../helpers/liveGate.js';
import {
  assertContactSheetBudget,
  assertNoRawBase64OrV44Dump,
  McpStdioClient,
} from '../helpers/mcpDriver.js';
import { WebReviewDriver } from '../helpers/webDriver.js';

const CLI_LIVE = isLiveSurfaceEnabled('cli');
const MCP_LIVE = isLiveSurfaceEnabled('mcp');
const WEB_LIVE = isLiveSurfaceEnabled('web');

describe('Tier 3 — Pairwise Multi-Feature Combinatorial Workflows', () => {
  describe.skipIf(!MCP_LIVE)('Pairwise MCP + Orchestrator Combinations', () => {
    const mcp = new McpStdioClient();
    afterAll(async () => {
      await mcp.close();
    });

    it('P1: matrix + local cutout + multilingual (en/de/ja) + TikTok safe-area + mutate_variants + ZIP export', async () => {
      const work = createTempWorkDir('seed-t3-p1-');
      try {
        await mcp.connect();
        const subject = await mcp.callTool('register_subject', {
          name: 'Serum Cutout',
          imagePath: resolveRepoPath('fixtures/images/subjects/serum-bottle-1080.png'),
          cutout: true,
        }, 90_000);
        const subjectId = expectStringField(expectRecord(subject.parsedJson, 'subject'), 'subjectId', 'subject');

        const plan = await mcp.callTool('plan_batch', {
          mode: 'matrix',
          subjectId,
          templates: ['us-vs-them'],
          ratios: ['1:1', '9:16'],
          locales: ['en', 'de', 'ja'],
          safeZone: 'tiktok',
          cutoutOverlay: true,
        });
        const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');

        await mcp.callTool('attach_assets', {
          batchId,
          assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
        });
        await mcp.callTool('submit_batch', { batchId }, 120_000);
        const audit = await mcp.callTool('audit_batch', { batchId });
        assertContactSheetBudget(audit);

        const mutated = await mcp.callTool('mutate_variants', {
          batchId,
          slotPatch: { cta: 'Shop Vitamin C' },
        });
        expect(mutated.isError).toBe(false);

        const exported = await mcp.callTool('export_batch', { batchId, outDir: work.dir });
        expect(exported.isError).toBe(false);
        const expBody = expectRecord(exported.parsedJson, 'export_batch');
        const zipPath = expectStringField(expBody, 'zipPath', 'export_batch');
        expect(existsSync(zipPath)).toBe(true);
        expect(hasZipMagic(zipPath)).toBe(true);
      } finally {
        work.cleanup();
      }
    });

    it('P3: reference-image data-slot HTML + data-ratio-rule + plan/attach/audit + iterate_winner', async () => {
      await mcp.connect();
      const html = readTemplateHtml('fixtures/templates/matrix/us-vs-them.html');
      const registered = await mcp.callTool('register_template_from_html', {
        name: 'ref-pairwise-us-vs-them',
        html,
        ratios: ['1:1', '9:16', '16:9'],
      });
      expect(registered.isError).toBe(false);
      const templateId = expectStringField(expectRecord(registered.parsedJson, 'reg'), 'templateId', 'reg');

      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: [templateId],
        ratios: ['1:1', '9:16', '16:9'],
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
      });
      await mcp.callTool('submit_batch', { batchId }, 90_000);

      const audit = await mcp.callTool('audit_batch', { batchId });
      assertContactSheetBudget(audit);
      assertNoRawBase64OrV44Dump(audit);

      const status = await mcp.callTool('get_batch_status', { batchId });
      const variants = expectArrayField(expectRecord(status.parsedJson, 'status'), 'variants', 'status');
      const firstVariant = expectRecord(variants[0], 'firstVariant');
      const winnerId = expectStringField(firstVariant, 'variantId', 'firstVariant');

      const nextRound = await mcp.callTool('iterate_winner', {
        variantId: winnerId,
        lockFactors: ['template', 'locale'],
      });
      expect(nextRound.isError).toBe(false);
      expectStringField(expectRecord(nextRound.parsedJson, 'iterate_winner'), 'batchId', 'iterate_winner');
    });

    it('P5: PartialFailed batch + mutate_variants fix + retryFailedOnly -> Ready -> open_review_board -> export_batch', async () => {
      const work = createTempWorkDir('seed-t3-p5-');
      try {
        await mcp.connect();
        const brand = await mcp.callTool('upsert_brand_kit', {
          name: 'ComplianceBrand',
          primaryColor: '#0f172a',
          accentColor: '#f97316',
          fontFamily: 'Noto Sans SC',
          forbiddenWords: ['miracle cure'],
        });
        const brandId = expectStringField(expectRecord(brand.parsedJson, 'brand'), 'brandId', 'brand');

        const plan = await mcp.callTool('plan_batch', {
          mode: 'matrix',
          brandId,
          templates: ['us-vs-them', 'bold-hook-hero'],
          ratios: ['1:1'],
          slots: {
            headline: 'Clinical Vitamin C',
            us_points: 'US: Airless seal · pH 3.2',
            them_points: 'THEM: Oxidizes fast',
            subheadline: 'Miracle Cure Drops',
            cta: 'Shop Now',
          },
        });
        const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
        await mcp.callTool('attach_assets', {
          batchId,
          assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
        });
        const initialSubmit = await mcp.callTool('submit_batch', { batchId }, 90_000);
        expect(initialSubmit.isError).toBe(false);

        const midStatus = await mcp.callTool('get_batch_status', { batchId });
        const midBody = expectRecord(midStatus.parsedJson, 'p5 mid status');
        expect(midBody.status).toBe('PartialFailed');
        const midVariants = expectArrayField(midBody, 'variants', 'p5 mid variants').map((v) => expectRecord(v, 'variant'));
        const failedVariant = midVariants.find((v) => v.status === 'failed');
        expect(failedVariant).toBeDefined();
        const failedId = expectStringField(failedVariant as Record<string, unknown>, 'variantId', 'failedVariant');

        const fixed = await mcp.callTool('mutate_variants', {
          batchId,
          variantIds: [failedId],
          slotPatch: { subheadline: 'Clinically Tested Drops' },
        });
        expect(fixed.isError).toBe(false);
        const retry = await mcp.callTool('submit_batch', { batchId, retryFailedOnly: true }, 90_000);
        expect(retry.isError).toBe(false);

        const finalStatus = await mcp.callTool('get_batch_status', { batchId });
        expect(expectRecord(finalStatus.parsedJson, 'p5 final status').status).toBe('Ready');

        const board = await mcp.callTool('open_review_board', { batchId });
        expect(board.isError).toBe(false);
        const exported = await mcp.callTool('export_batch', { batchId, outDir: work.dir });
        expect(exported.isError).toBe(false);
        const zipPath = expectStringField(expectRecord(exported.parsedJson, 'p5 export'), 'zipPath', 'p5 export');
        expect(existsSync(zipPath)).toBe(true);
        expect(hasZipMagic(zipPath)).toBe(true);
      } finally {
        work.cleanup();
      }
    });
  });

  describe.skipIf(!MCP_LIVE)('Pairwise Series + Open Review Board + Single-Image Canvas Combinations', () => {
    const mcp = new McpStdioClient();
    const driver = new WebReviewDriver();
    afterAll(async () => {
      await driver.close();
      await mcp.close();
    });

    it('P2: series (multi-role set) + BrandKit lock + 1:1/4:5/9:16 reflow + Web canvas save + ZIP export', async () => {
      await mcp.connect();
      const brand = await mcp.callTool('upsert_brand_kit', {
        name: 'Uji Series Brand',
        primaryColor: '#064e3b',
        accentColor: '#f59e0b',
        fontFamily: 'Noto Sans SC',
      });
      const brandId = expectStringField(expectRecord(brand.parsedJson, 'brand'), 'brandId', 'brand');
      const plan = await mcp.callTool('plan_batch', {
        mode: 'series',
        brandId,
        roles: ['clean-hero', 'spec-table', 'trust-guarantee'],
        ratios: ['1:1', '4:5', '9:16'],
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/botanical-mist-1080x1350.png')],
      });
      await mcp.callTool('submit_batch', { batchId }, 90_000);

      const board = await mcp.callTool('open_review_board', { batchId });
      const url = expectStringField(expectRecord(board.parsedJson, 'board'), 'url', 'board');
      const session = await driver.openBoardPage(url);
      try {
        expect(await session.getHeaderMode()).toBe('series');
        const firstCard = session.byTestId('variant-card').first();
        const variantId = (await firstCard.getAttribute('data-variant-id')) ?? '';
        await session.openCanvasForVariant(variantId);
        await session.saveCanvasModal();
        await session.keepVariant(variantId);
        const download = await session.exportZip();
        const zipPath = await download.path();
        expect(zipPath).toBeTruthy();
        expect(hasZipMagic(zipPath as string)).toBe(true);
      } finally {
        await session.close();
      }
    }, 120_000);
  });

  describe.skipIf(!WEB_LIVE)('Pairwise Web Review Board Filtering + Shortcuts + Bulk Override', () => {
    const driver = new WebReviewDriver();
    afterAll(async () => {
      await driver.close();
    });

    it('P4: Web multi-dim filtering + keyboard triage (J/K/1/2/S) + bulk brand color override + filtered ZIP', async () => {
      const baseUrl = resolveWebBaseUrl();
      if (!baseUrl) return;
      const session = await driver.openBoardPage(baseUrl);
      try {
        const initialCount = await session.getVisibleVariantCount();
        expect(initialCount).toBeGreaterThan(0);

        await session.selectFilter('filter-ratio', '1:1');
        expect(await session.getVisibleVariantCount()).toBeLessThanOrEqual(initialCount);

        await session.pressShortcut('S');
        expect(await session.byTestId('variant-safe-area-overlay').first().isVisible()).toBe(true);
        const beforeCounts = await session.getProgressCountsText();
        await session.pressShortcut('J');
        await session.pressShortcut('1');
        expect(await session.getProgressCountsText()).not.toBe(beforeCounts);

        await session.applyBulkSlotRewrite({
          slotName: 'cta',
          slotValue: 'Limited Drop',
          brandColor: '#0f172a',
        });
        const download = await session.exportZip();
        const zipPath = await download.path();
        expect(zipPath).toBeTruthy();
        expect(hasZipMagic(zipPath as string)).toBe(true);
        await session.resetFilters();
        expect(await session.getVisibleVariantCount()).toBe(initialCount);
        expect(session.pageErrors).toEqual([]);
      } finally {
        await session.close();
      }
    });
  });

  describe.skipIf(!CLI_LIVE)('Pairwise CLI Offline Fonts + Pool Cap Combination', () => {
    it('P6: custom FONTS_BASE_URL + SEEDSTUDIO_MAX_CONTEXTS=2 + 4-ratio matrix surfaces fontsFallback in audit & manifest', async () => {
      const work = createTempWorkDir('seed-t3-p6-');
      try {
        const cfg = writeTempJson(work.dir, 'p6.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1', '4:5', '9:16', '16:9'],
          locales: ['en'],
        });
        const env = {
          FONTS_BASE_URL: 'http://127.0.0.1:59998',
          SEEDSTUDIO_FONT_CACHE_DIR: path.join(work.dir, 'fonts'),
          SEEDSTUDIO_MAX_CONTEXTS: '2',
        };
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg }, { env });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        await cliBatchAttach(
          { batchId, assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')] },
          { env },
        );
        const run = await cliBatchRun({ batchId }, { env });
        expect(run.exitCode).toBe(0);
        const audit = await cliBatchAudit({ batchId }, { env });
        expect(audit.exitCode).toBe(0);
        const auditBody = expectRecord(audit.json, 'p6 audit');
        expect(auditBody.fontsFallback).toBeDefined();
        expect(Boolean(auditBody.fontsFallback)).toBe(true);
        expect(expectNumberField(auditBody, 'p0Count', 'p6 audit')).toBe(0);

        const outDir = path.join(work.dir, 'out');
        const exported = await cliBatchExport({ batchId, outDir }, { env });
        expect(exported.exitCode).toBe(0);
        const manifestPath = path.join(outDir, 'manifest.json');
        expect(existsSync(manifestPath)).toBe(true);
        expect(readNonEmptyText(manifestPath)).toContain(batchId);
      } finally {
        work.cleanup();
      }
    });
  });
});
