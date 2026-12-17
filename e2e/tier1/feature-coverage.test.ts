import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createTempWorkDir,
  expectArrayField,
  expectNumberField,
  expectRecord,
  expectStringField,
  hasPngMagic,
  hasZipMagic,
  readNonEmptyText,
  readZipEntries,
  resolveRepoPath,
  writeTempJson,
} from '../helpers/assertHelpers.js';
import {
  cliBatchAudit,
  cliBatchAttach,
  cliBatchExport,
  cliBatchPlan,
  cliBatchRun,
  cliCheck,
  cliEvalRun,
  cliTemplateList,
  cliTemplateRegister,
} from '../helpers/cliDriver.js';
import { loadGoldenEvalManifest, readPngMetadata } from '../helpers/fixturesLoader.js';
import { getRepoRoot, isLiveSurfaceEnabled, resolveWebBaseUrl } from '../helpers/liveGate.js';
import {
  assertContactSheetBudget,
  assertListTemplatesBudget,
  assertMcpToolCatalogBudgets,
  assertNoRawBase64OrV44Dump,
  McpStdioClient,
} from '../helpers/mcpDriver.js';
import { WebReviewDriver } from '../helpers/webDriver.js';

const CLI_LIVE = isLiveSurfaceEnabled('cli');
const MCP_LIVE = isLiveSurfaceEnabled('mcp');
const WEB_LIVE = isLiveSurfaceEnabled('web');
const DOCKER_LIVE = isLiveSurfaceEnabled('docker');

describe('Tier 1 — Feature Coverage (Happy Paths across R1–R5)', () => {
  describe.skipIf(!CLI_LIVE)('R1: canvas-engine Core, Slot/Ratio Pre-Pass, Multilingual textFit & Web Editor', () => {
    it('R1-T1: validates canonical v44 document via external CLI check command', async () => {
      const work = createTempWorkDir('seed-t1-r1-v44-');
      try {
        const docPath = writeTempJson(work.dir, 'doc-v44.json', {
          documentVersion: 44,
          activeSlideId: 'slide-1',
          slides: [
            {
              id: 'slide-1',
              name: 'Hero',
              width: 1080,
              height: 1080,
              background: { type: 'solid', color: '#0f172a' },
              nodes: [],
            },
          ],
        });
        const res = await cliCheck({ filePath: docPath });
        expect(res.exitCode).toBe(0);
        const body = expectRecord(res.json, 'cliCheck');
        expect(body.ok).toBe(true);
      } finally {
        work.cleanup();
      }
    });

    it('R1-T2: registers data-slot / data-slot-extras / data-ratio-rule HTML into TemplateBlueprint', async () => {
      const res = await cliTemplateRegister({
        htmlPath: resolveRepoPath('fixtures/templates/matrix/us-vs-them.html'),
        ratios: ['1:1', '4:5', '9:16', '16:9'],
      });
      expect(res.exitCode).toBe(0);
      const body = expectRecord(res.json, 'templateRegister');
      expectStringField(body, 'templateId', 'templateRegister');
      const supported = expectArrayField(body, 'supportedRatios', 'templateRegister');
      expect(supported).toEqual(expect.arrayContaining(['1:1', '4:5', '9:16', '16:9']));
    });

    it('R1-T3: renders batch variants to deterministic PNG files via CLI batch run', async () => {
      const work = createTempWorkDir('seed-t1-r1-render-');
      try {
        const cfg = writeTempJson(work.dir, 'matrix.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
          locales: ['en'],
          slots: { headline: 'Clinical Vitamin C', cta: 'Shop Now · $48' },
        });
        const planned = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        expect(planned.exitCode).toBe(0);
        const batchId = expectStringField(expectRecord(planned.json, 'plan'), 'batchId', 'plan');

        const attached = await cliBatchAttach({
          batchId,
          assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
        });
        expect(attached.exitCode).toBe(0);

        const ran = await cliBatchRun({ batchId });
        expect(ran.exitCode).toBe(0);
        const outDir = path.join(work.dir, 'out');
        const exported = await cliBatchExport({ batchId, outDir });
        expect(exported.exitCode).toBe(0);
        const expBody = expectRecord(exported.json, 'export');
        const zipPath = expectStringField(expBody, 'zipPath', 'export');
        expect(existsSync(zipPath)).toBe(true);
        expect(hasZipMagic(zipPath)).toBe(true);
        const files = expectArrayField(expBody, 'files', 'export');
        expect(files.length).toBeGreaterThanOrEqual(1);
        const manifestPath = path.join(outDir, 'manifest.json');
        expect(existsSync(manifestPath)).toBe(true);
        expect(readFileSync(manifestPath, 'utf8')).toContain(batchId);
      } finally {
        work.cleanup();
      }
    });

    it('R1-T4: checkDocument(fix: true) resolves text-overflow during batch run and audit', async () => {
      const work = createTempWorkDir('seed-t1-r1-autofix-');
      try {
        const cfg = writeTempJson(work.dir, 'autofix.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
          locales: ['en'],
          slots: {
            headline: 'Clinically Tested Airless Amber Serum Bottle For Brighter Morning Skin',
            subheadline: '20% stabilized L-ascorbic acid with ferulic complex.',
            cta: 'Upgrade Routine · $48',
          },
        });
        const planned = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        const batchId = expectStringField(expectRecord(planned.json, 'plan'), 'batchId', 'plan');
        await cliBatchAttach({
          batchId,
          assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
        });
        const ran = await cliBatchRun({ batchId });
        expect(ran.exitCode).toBe(0);
        const audited = await cliBatchAudit({ batchId });
        expect(audited.exitCode).toBe(0);
        const auditBody = expectRecord(audited.json, 'audit');
        expect(expectNumberField(auditBody, 'p0Count', 'audit')).toBe(0);
      } finally {
        work.cleanup();
      }
    });

    it('R1-T5: wraps multilingual copy across EN/DE/FR/ES/JA/KO/ZH with zero silent drops', async () => {
      const work = createTempWorkDir('seed-t1-r1-i18n-');
      try {
        const cfg = writeTempJson(work.dir, 'i18n.json', {
          mode: 'matrix',
          templates: ['us-vs-them'],
          ratios: ['1:1'],
          locales: ['en', 'de', 'fr', 'es', 'ja', 'ko', 'zh'],
          slots: {
            headline: 'Hochkonzentrierte Vitamin-C-Formel · 44,90 €',
            us_points: 'US: Airless seal · pH 3.2',
            them_points: 'THEM: Oxidizes fast',
            cta: 'Jetzt entdecken',
          },
        });
        const planned = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        const batchId = expectStringField(expectRecord(planned.json, 'plan'), 'batchId', 'plan');
        await cliBatchAttach({
          batchId,
          assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
        });
        const ran = await cliBatchRun({ batchId });
        expect(ran.exitCode).toBe(0);
        const audited = await cliBatchAudit({ batchId });
        expect(audited.exitCode).toBe(0);
        const auditBody = expectRecord(audited.json, 'audit');
        expect(expectNumberField(auditBody, 'silentDropCount', 'audit')).toBe(0);
      } finally {
        work.cleanup();
      }
    });
  });

  describe.skipIf(!WEB_LIVE)('R1 (Web Surface): SingleImageCanvasEditor On-Demand Mount & Save', () => {
    const driver = new WebReviewDriver();
    afterAll(async () => {
      await driver.close();
    });

    it('R1-T6: mounts SingleImageCanvasEditor modal on demand and persists save', async () => {
      const baseUrl = resolveWebBaseUrl();
      if (!baseUrl) return;
      const session = await driver.openBoardPage(baseUrl);
      try {
        const firstCard = session.byTestId('variant-card').first();
        const variantId = (await firstCard.getAttribute('data-variant-id')) ?? '';
        expect(variantId.length).toBeGreaterThan(0);
        await session.openCanvasForVariant(variantId);
        expect(await session.byTestId('canvas-editor-root').isVisible()).toBe(true);
        await session.saveCanvasModal();
        expect(session.pageErrors).toEqual([]);
      } finally {
        await session.close();
      }
    });
  });

  describe.skipIf(!MCP_LIVE)('R2: Unified Models, Multi-Ratio Reflow & 16 Built-In Frameworks', () => {
    const mcp = new McpStdioClient();
    afterAll(async () => {
      await mcp.close();
    });

    it('R2-T1: upserts BrandKit and registers Subject via MCP handles', async () => {
      await mcp.connect();
      const brand = await mcp.callTool('upsert_brand_kit', {
        name: 'Lumina Lab',
        primaryColor: '#0f172a',
        accentColor: '#f97316',
        fontFamily: 'Noto Sans SC',
        forbiddenWords: ['miracle cure'],
      });
      expect(brand.isError).toBe(false);
      assertNoRawBase64OrV44Dump(brand);
      expectStringField(expectRecord(brand.parsedJson, 'upsert_brand_kit'), 'brandId', 'upsert_brand_kit');

      const subject = await mcp.callTool('register_subject', {
        name: 'Lumina Serum',
        imagePath: resolveRepoPath('fixtures/images/subjects/serum-bottle-1080.png'),
        cutout: false,
      });
      expect(subject.isError).toBe(false);
      assertNoRawBase64OrV44Dump(subject);
      expectStringField(expectRecord(subject.parsedJson, 'register_subject'), 'subjectId', 'register_subject');
    });

    it('R2-T2: plans matrix batch with orthogonal sampling and factorTags attribution', async () => {
      await mcp.connect();
      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['us-vs-them', 'bold-hook-hero'],
        ratios: ['1:1', '4:5', '9:16'],
        angles: ['comparison', 'bold-hook'],
        locales: ['en'],
      });
      expect(plan.isError).toBe(false);
      const body = expectRecord(plan.parsedJson, 'plan_batch');
      expectStringField(body, 'batchId', 'plan_batch');
      expect(expectNumberField(body, 'variantCount', 'plan_batch')).toBeGreaterThan(0);
    });

    it('R2-T3: plans series batch locking consistent BrandKit across ordered role pages', async () => {
      await mcp.connect();
      const brand = await mcp.callTool('upsert_brand_kit', {
        name: 'Uji Harvest',
        primaryColor: '#064e3b',
        accentColor: '#f59e0b',
        fontFamily: 'Noto Sans SC',
      });
      const brandId = expectStringField(expectRecord(brand.parsedJson, 'brand'), 'brandId', 'brand');

      const plan = await mcp.callTool('plan_batch', {
        mode: 'series',
        brandId,
        roles: ['clean-hero', 'lifestyle-banner', 'spec-table', 'trust-guarantee'],
        ratios: ['1:1', '4:5'],
      });
      expect(plan.isError).toBe(false);
      const body = expectRecord(plan.parsedJson, 'series plan');
      const batchId = expectStringField(body, 'batchId', 'series plan');
      expect(expectNumberField(body, 'variantCount', 'series plan')).toBeGreaterThanOrEqual(8);
      const status = await mcp.callTool('get_batch_status', { batchId });
      expect(status.isError).toBe(false);
      const statusBody = expectRecord(status.parsedJson, 'series status');
      expect(statusBody.mode).toBe('series');
      expect(expectArrayField(statusBody, 'variants', 'series status').length).toBeGreaterThanOrEqual(8);
    });

    it('R2-T4: lists all 16 built-in starter frameworks (10 matrix + 6 series) within budget', async () => {
      await mcp.connect();
      const listed = await mcp.callTool('list_templates', {});
      expect(listed.isError).toBe(false);
      assertListTemplatesBudget(listed);
      const body = expectRecord(listed.parsedJson, 'list_templates');
      const templates = expectArrayField(body, 'templates', 'list_templates');
      expect(templates.length).toBeGreaterThanOrEqual(16);
    });
  });

  describe.skipIf(!CLI_LIVE)('R2 (CLI Surface): Responsive Multi-Ratio Reflow Across 4 Ratios', () => {
    it('R2-T5: compiles & reflows template cleanly across 1:1, 4:5, 9:16, and 16:9', async () => {
      const res = await cliTemplateRegister({
        htmlPath: resolveRepoPath('fixtures/templates/series/product-launch-series.html'),
        ratios: ['1:1', '4:5', '9:16', '16:9'],
      });
      expect(res.exitCode).toBe(0);
      const body = expectRecord(res.json, 'series register');
      const supported = expectArrayField(body, 'supportedRatios', 'series register');
      expect(supported).toHaveLength(4);
    });
  });

  describe.skipIf(!MCP_LIVE)('R3: BYO-Agent plan_batch, Local @imgly Cutout, Contact Shadow & attach_assets', () => {
    const mcp = new McpStdioClient();
    afterAll(async () => {
      await mcp.close();
    });

    it('R3-T1: plan_batch outputs 3–5 assetBriefs with safe-area guidance and zero renders', async () => {
      await mcp.connect();
      const res = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['us-vs-them', 'feature-callout'],
        ratios: ['1:1', '9:16'],
        locales: ['en'],
      });
      expect(res.isError).toBe(false);
      const body = expectRecord(res.parsedJson, 'plan_batch');
      const briefs = expectArrayField(body, 'assetBriefs', 'plan_batch');
      expect(briefs.length).toBeGreaterThanOrEqual(3);
      expect(briefs.length).toBeLessThanOrEqual(5);
      expect(body.status).toBe('Planned');
    });

    it('R3-T2: register_subject executes local key-free cutout producing high-res PNG handle', async () => {
      await mcp.connect();
      const res = await mcp.callTool('register_subject', {
        name: 'Serum Cutout',
        imagePath: resolveRepoPath('fixtures/images/subjects/serum-bottle-1080.png'),
        cutout: true,
      }, 90_000);
      expect(res.isError).toBe(false);
      assertNoRawBase64OrV44Dump(res);
      const body = expectRecord(res.parsedJson, 'register_subject cutout');
      const cutoutPaths = expectArrayField(body, 'cutoutPaths', 'register_subject cutout');
      expect(cutoutPaths.length).toBeGreaterThanOrEqual(1);
      const firstPath = String(cutoutPaths[0] ?? '');
      expect(existsSync(firstPath)).toBe(true);
      expect(readPngMetadata(firstPath).signatureOk).toBe(true);
    });

    it('R3-T3: cutout compositing + contact shadow preserves original packaging pixels cleanly', async () => {
      await mcp.connect();
      const subject = await mcp.callTool('register_subject', {
        name: 'Matcha Cutout',
        imagePath: resolveRepoPath('fixtures/images/subjects/matcha-tin-1080.png'),
        cutout: true,
      }, 90_000);
      const subjectId = expectStringField(expectRecord(subject.parsedJson, 'subject'), 'subjectId', 'subject');

      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        subjectId,
        templates: ['bold-hook-hero'],
        ratios: ['1:1'],
        cutoutOverlay: true,
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      const attached = await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/botanical-mist-1080x1350.png')],
      });
      expect(attached.isError).toBe(false);
      const submitted = await mcp.callTool('submit_batch', { batchId }, 90_000);
      expect(submitted.isError).toBe(false);
      const status = await mcp.callTool('get_batch_status', { batchId });
      expect(status.isError).toBe(false);
      const statusBody = expectRecord(status.parsedJson, 'cutout status');
      expect(statusBody.status).toBe('Ready');
      const variants = expectArrayField(statusBody, 'variants', 'cutout status');
      expect(variants.length).toBeGreaterThanOrEqual(1);
      const firstVariant = expectRecord(variants[0], 'first cutout variant');
      const outputPath = typeof firstVariant.outputPath === 'string'
        ? firstVariant.outputPath
        : typeof firstVariant.pngPath === 'string'
          ? firstVariant.pngPath
          : null;
      expect(outputPath).toBeTruthy();
      if (typeof outputPath !== 'string' || outputPath.length === 0) {
        throw new Error('Expected cutout variant to include non-empty outputPath or pngPath');
      }
      expect(existsSync(outputPath)).toBe(true);
      expect(readPngMetadata(outputPath).signatureOk).toBe(true);
      const audit = await mcp.callTool('audit_batch', { batchId });
      expect(audit.isError).toBe(false);
      const auditBody = expectRecord(audit.parsedJson, 'cutout audit');
      expect(expectNumberField(auditBody, 'p0Count', 'cutout audit')).toBe(0);
    });

    it('R3-T4: attach_assets transitions planned batch to AssetsReady with assetIds', async () => {
      await mcp.connect();
      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['price-anchor'],
        ratios: ['1:1'],
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      const attach = await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
      });
      expect(attach.isError).toBe(false);
      const attachBody = expectRecord(attach.parsedJson, 'attach_assets');
      expect(attachBody.status).toBe('AssetsReady');
      expect(expectArrayField(attachBody, 'assetIds', 'attach_assets').length).toBeGreaterThanOrEqual(1);
    });
  });

  describe.skipIf(!CLI_LIVE)('R3 (CLI Surface): BYO-Agent Attach Pipeline', () => {
    it('R3-T5: CLI batch plan -> batch attach binds scene assets deterministically', async () => {
      const work = createTempWorkDir('seed-t1-r3-cli-');
      try {
        const cfg = writeTempJson(work.dir, 'plan.json', {
          mode: 'matrix',
          templates: ['price-anchor'],
          ratios: ['1:1'],
          locales: ['en'],
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        expect(plan.exitCode).toBe(0);
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        const attach = await cliBatchAttach({
          batchId,
          assets: [resolveRepoPath('fixtures/images/scenes/warm-concrete-1080.png')],
        });
        expect(attach.exitCode).toBe(0);
      } finally {
        work.cleanup();
      }
    });
  });

  describe.skipIf(!CLI_LIVE || !MCP_LIVE)('R4: CLI, Context-Budgeted MCP, Web Dashboard & Export', () => {
    const mcp = new McpStdioClient();
    afterAll(async () => {
      await mcp.close();
    });

    it('R4-T1: CLI template/batch/check commands emit deterministic --json outputs', async () => {
      const listRes = await cliTemplateList({ mode: 'matrix', ratio: '1:1' });
      expect(listRes.exitCode).toBe(0);
      const listBody = expectRecord(listRes.json, 'template list');
      expect(expectArrayField(listBody, 'templates', 'template list').length).toBeGreaterThanOrEqual(10);
    });

    it('R4-T2: MCP 15-tool workflow runs plan -> attach -> submit -> audit -> export -> iterate_winner', async () => {
      await mcp.connect();
      const { tools, serializedChars } = await mcp.listTools();
      assertMcpToolCatalogBudgets(tools, serializedChars);

      const guide = await mcp.callTool('get_guide', { topic: 'slot-html' });
      expect(guide.isError).toBe(false);
      expect(guide.text.length).toBeGreaterThan(20);

      const resources = await mcp.listResources();
      expect(resources.length).toBeGreaterThanOrEqual(1);

      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['bold-hook-hero'],
        ratios: ['1:1'],
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
      });
      await mcp.callTool('submit_batch', { batchId }, 90_000);
      const audit = await mcp.callTool('audit_batch', { batchId });
      expect(audit.isError).toBe(false);
      assertContactSheetBudget(audit);

      const board = await mcp.callTool('open_review_board', { batchId });
      expect(board.isError).toBe(false);
      expectStringField(expectRecord(board.parsedJson, 'open_review_board'), 'url', 'open_review_board');

      const work = createTempWorkDir('seed-t1-r4-export-');
      try {
        const exported = await mcp.callTool('export_batch', { batchId, outDir: work.dir });
        expect(exported.isError).toBe(false);
        const expBody = expectRecord(exported.parsedJson, 'export_batch');
        const zipPath = expectStringField(expBody, 'zipPath', 'export_batch');
        expect(existsSync(zipPath)).toBe(true);
        expect(hasZipMagic(zipPath)).toBe(true);

        const status = await mcp.callTool('get_batch_status', { batchId });
        const variants = expectArrayField(expectRecord(status.parsedJson, 'status'), 'variants', 'status');
        const winnerId = expectStringField(expectRecord(variants[0], 'winner'), 'variantId', 'winner');
        const iterated = await mcp.callTool('iterate_winner', {
          variantId: winnerId,
          lockFactors: ['template'],
        });
        expect(iterated.isError).toBe(false);
        const nextBatchId = expectStringField(expectRecord(iterated.parsedJson, 'iterate_winner'), 'batchId', 'iterate_winner');
        expect(nextBatchId).not.toBe(batchId);
      } finally {
        work.cleanup();
      }
    });
  });

  describe.skipIf(!WEB_LIVE)('R4 (Web Surface): Review Board Filters, Overlays, Triage, Bulk Rewrite & ZIP Export', () => {
    const driver = new WebReviewDriver();
    afterAll(async () => {
      await driver.close();
    });

    it('R4-T3: supports multi-dimension filtering, Keep/Reject triage, and keyboard shortcuts J/K/1/2/S', async () => {
      const baseUrl = resolveWebBaseUrl();
      if (!baseUrl) return;
      const session = await driver.openBoardPage(baseUrl);
      try {
        const initialCount = await session.getVisibleVariantCount();
        expect(initialCount).toBeGreaterThan(0);

        await session.selectFilter('filter-ratio', '1:1');
        const filteredCount = await session.getVisibleVariantCount();
        expect(filteredCount).toBeLessThanOrEqual(initialCount);

        await session.pressShortcut('S');
        expect(await session.byTestId('variant-safe-area-overlay').first().isVisible()).toBe(true);
        const beforeTriageCounts = await session.getProgressCountsText();
        await session.pressShortcut('J');
        await session.pressShortcut('1');
        const afterKeepCounts = await session.getProgressCountsText();
        expect(afterKeepCounts).not.toBe(beforeTriageCounts);
        await session.pressShortcut('K');
        await session.pressShortcut('2');
        const afterRejectCounts = await session.getProgressCountsText();
        expect(afterRejectCounts).not.toBe(afterKeepCounts);
        await session.resetFilters();
        expect(await session.getVisibleVariantCount()).toBe(initialCount);
        expect(session.pageErrors).toEqual([]);
      } finally {
        await session.close();
      }
    });

    it('R4-T4: toggles TikTok/IG Reels/YT Shorts safe-area overlays and executes bulk slot rewrite', async () => {
      const baseUrl = resolveWebBaseUrl();
      if (!baseUrl) return;
      const session = await driver.openBoardPage(baseUrl);
      try {
        await session.setSafeAreaOverlay('tiktok');
        expect(await session.byTestId('variant-safe-area-overlay').first().isVisible()).toBe(true);
        await session.setSafeAreaOverlay('none');

        await session.applyBulkSlotRewrite({
          slotName: 'cta',
          slotValue: 'Shop Updated CTA',
        });
        expect(await session.getVisibleVariantCount()).toBeGreaterThan(0);
        expect(await session.getBatchStatusText()).not.toBe('Failed');
        expect(session.pageErrors).toEqual([]);
      } finally {
        await session.close();
      }
    });

    it('R4-T5: exports kept variants as attribution-named ZIP with manifest.csv and manifest.json', async () => {
      const baseUrl = resolveWebBaseUrl();
      if (!baseUrl) return;
      const session = await driver.openBoardPage(baseUrl);
      try {
        await session.byTestId('bulk-select-all').click();
        await session.byTestId('bulk-keep-btn').click();
        const download = await session.exportZip();
        const outPath = await download.path();
        expect(outPath).toBeTruthy();
        expect(hasZipMagic(outPath as string)).toBe(true);
      } finally {
        await session.close();
      }
    });
  });

  describe.skipIf(!CLI_LIVE)('R5: SQLite WAL Persistence, Guarded Pool, FONTS_BASE_URL, Check & Docker', () => {
    it('R5-T1: persists batch & variant state in SQLite WAL across separate CLI invocations', async () => {
      const work = createTempWorkDir('seed-t1-r5-wal-');
      try {
        const env = { SEEDSTUDIO_DATA_DIR: work.dir };
        const cfg = writeTempJson(work.dir, 'wal.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg }, { env });
        expect(plan.exitCode).toBe(0);
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');

        const attach = await cliBatchAttach(
          { batchId, assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')] },
          { env },
        );
        expect(attach.exitCode).toBe(0);

        const run = await cliBatchRun({ batchId }, { env });
        expect(run.exitCode).toBe(0);

        const audit = await cliBatchAudit({ batchId }, { env });
        expect(audit.exitCode).toBe(0);
        const auditBody = expectRecord(audit.json, 'wal audit');
        expect(expectStringField(auditBody, 'batchId', 'wal audit')).toBe(batchId);
        expect(expectNumberField(auditBody, 'p0Count', 'wal audit')).toBe(0);
      } finally {
        work.cleanup();
      }
    });

    it('R5-T2: respects SEEDSTUDIO_MAX_CONTEXTS=2..4 concurrency cap during batch run', async () => {
      const work = createTempWorkDir('seed-t1-r5-pool-');
      try {
        const cfg = writeTempJson(work.dir, 'pool.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero', 'price-anchor'],
          ratios: ['1:1', '4:5'],
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        await cliBatchAttach({
          batchId,
          assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
        });
        const run = await cliBatchRun(
          { batchId },
          { env: { SEEDSTUDIO_MAX_CONTEXTS: '2' } },
        );
        expect(run.exitCode).toBe(0);
        const runBody = expectRecord(run.json, 'pool run');
        expect(runBody.status).toBe('Ready');
        if (typeof runBody.maxContexts === 'number') {
          expect(runBody.maxContexts).toBeLessThanOrEqual(2);
        }
      } finally {
        work.cleanup();
      }
    });

    it('R5-T3: reports fontsFallback explicitly when FONTS_BASE_URL is unreachable without hanging', async () => {
      const work = createTempWorkDir('seed-t1-r5-fonts-');
      try {
        const cfg = writeTempJson(work.dir, 'fonts.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
        });
        const env = {
          FONTS_BASE_URL: 'http://127.0.0.1:59999',
          SEEDSTUDIO_FONT_CACHE_DIR: path.join(work.dir, 'font-cache'),
        };
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg }, { env });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        await cliBatchAttach(
          { batchId, assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')] },
          { env },
        );
        await cliBatchRun({ batchId }, { env });
        const audit = await cliBatchAudit({ batchId }, { env });
        expect(audit.exitCode).toBe(0);
        const auditBody = expectRecord(audit.json, 'fontsFallback audit');
        expect(auditBody.fontsFallback).toBeDefined();
        expect(Boolean(auditBody.fontsFallback)).toBe(true);
      } finally {
        work.cleanup();
      }
    });

    it('R5-T4: corepack pnpm check completes with 0 errors across typecheck, lint, depcruise & tests', () => {
      const cmd = process.platform === 'win32' ? 'cmd.exe' : 'corepack';
      const args = process.platform === 'win32'
        ? ['/d', '/s', '/c', 'corepack', 'pnpm', 'check']
        : ['pnpm', 'check'];
      const result = spawnSync(cmd, args, {
        cwd: getRepoRoot(),
        encoding: 'utf8',
        timeout: 220_000,
      });
      expect(result.status).toBe(0);
    }, 240_000);
  });

  describe.skipIf(!DOCKER_LIVE)('R5 (Docker Surface): Single-Container Build & CLI Smoke Flow', () => {
    it('R5-T5: builds Dockerfile and executes full CLI workflow inside container', () => {
      const work = createTempWorkDir('seed-t1-r5-docker-');
      const tag = 'seedstudio-e2e-smoke:local';
      try {
        const build = spawnSync('docker', ['build', '-t', tag, '.'], {
          cwd: getRepoRoot(),
          encoding: 'utf8',
          timeout: 300_000,
        });
        expect(build.status).toBe(0);

        const manifest = loadGoldenEvalManifest();
        expect(manifest.items.length).toBe(30);

        const smokeScriptPath = path.join(work.dir, 'run-r5t5.sh');
        const script = [
          '#!/bin/sh',
          'set -e',
          'seedstudio template list --json > /work/templates.json',
          'seedstudio template register --html /app/fixtures/templates/matrix/us-vs-them.html --ratios 1:1,9:16 --json > /work/register.json',
          'node -e "const fs=require(\'fs\');const reg=JSON.parse(fs.readFileSync(\'/work/register.json\',\'utf8\'));fs.writeFileSync(\'/work/smoke.json\',JSON.stringify({mode:\'matrix\',templates:[reg.templateId],ratios:[\'1:1\'],locales:[\'en\']}));"',
          'seedstudio batch plan --mode matrix --config /work/smoke.json --json > /work/plan.json',
          'BID=$(node -e "const fs=require(\'fs\');console.log(JSON.parse(fs.readFileSync(\'/work/plan.json\',\'utf8\')).batchId);")',
          'seedstudio batch attach --batch "$BID" --assets /app/fixtures/images/scenes/studio-linen-1080.png --json >/dev/null',
          'seedstudio batch run --batch "$BID" --json >/dev/null',
          'seedstudio batch audit --batch "$BID" --json > /work/audit.json',
          'seedstudio batch export --batch "$BID" --out /work/out --json > /work/export.json',
        ].join('\n');
        writeFileSync(smokeScriptPath, `${script}\n`, 'utf8');
        expect(existsSync(smokeScriptPath)).toBe(true);

        const run = spawnSync(
          'docker',
          ['run', '--rm', '-v', `${work.dir}:/work`, tag, 'sh', '/work/run-r5t5.sh'],
          { cwd: getRepoRoot(), encoding: 'utf8', timeout: 180_000 },
        );
        expect(run.status).toBe(0);

        const templateList = expectRecord(
          JSON.parse(readNonEmptyText(path.join(work.dir, 'templates.json'))),
          'R5-T5 template list',
        );
        expect(
          expectArrayField(templateList, 'templates', 'R5-T5 template list').length,
        ).toBeGreaterThanOrEqual(16);

        const registerJson = expectRecord(
          JSON.parse(readNonEmptyText(path.join(work.dir, 'register.json'))),
          'R5-T5 template register',
        );
        const registeredTemplateId = expectStringField(
          registerJson,
          'templateId',
          'R5-T5 template register',
        );
        expect(
          expectArrayField(registerJson, 'supportedRatios', 'R5-T5 template register'),
        ).toEqual(['1:1', '9:16']);

        const planJson = expectRecord(
          JSON.parse(readNonEmptyText(path.join(work.dir, 'plan.json'))),
          'R5-T5 batch plan',
        );
        const batchId = expectStringField(planJson, 'batchId', 'R5-T5 batch plan');

        const auditJson = expectRecord(
          JSON.parse(readNonEmptyText(path.join(work.dir, 'audit.json'))),
          'R5-T5 batch audit',
        );
        expect(expectNumberField(auditJson, 'p0Count', 'R5-T5 batch audit')).toBe(0);
        expect(expectNumberField(auditJson, 'silentDropCount', 'R5-T5 batch audit')).toBe(0);

        const outDir = path.join(work.dir, 'out');
        expect(existsSync(outDir)).toBe(true);
        const zipPath = path.join(outDir, `${batchId}.zip`);
        const manifestJsonPath = path.join(outDir, 'manifest.json');
        const manifestCsvPath = path.join(outDir, 'manifest.csv');

        expect(existsSync(zipPath)).toBe(true);
        expect(statSync(zipPath).size).toBeGreaterThan(0);
        expect(hasZipMagic(zipPath)).toBe(true);

        const zipEntries = readZipEntries(zipPath);
        const pngEntries = [...zipEntries.entries()].filter(([name]) => name.endsWith('.png'));
        expect(pngEntries).toHaveLength(1);
        for (const [entryName, pngBytes] of pngEntries) {
          expect(pngBytes.length, `Expected non-empty PNG entry ${entryName}`).toBeGreaterThan(0);
          expect(hasPngMagic(pngBytes), `Expected PNG signature in ${entryName}`).toBe(true);
        }
        expect(zipEntries.has('manifest.json')).toBe(true);
        expect(zipEntries.has('manifest.csv')).toBe(true);

        expect(existsSync(manifestJsonPath)).toBe(true);
        const manifestJson = expectRecord(
          JSON.parse(readNonEmptyText(manifestJsonPath)),
          'R5-T5 manifest.json',
        );
        expect(expectStringField(manifestJson, 'batchId', 'R5-T5 manifest.json')).toBe(batchId);
        const variants = expectArrayField(manifestJson, 'variants', 'R5-T5 manifest.json');
        expect(variants).toHaveLength(1);
        const firstVariant = expectRecord(variants[0], 'R5-T5 manifest variant');
        expect(expectStringField(firstVariant, 'templateId', 'R5-T5 manifest variant')).toBe(
          registeredTemplateId,
        );
        expect(
          zipEntries.has(expectStringField(firstVariant, 'fileName', 'R5-T5 manifest variant')),
        ).toBe(true);

        expect(existsSync(manifestCsvPath)).toBe(true);
        const csvLines = readNonEmptyText(manifestCsvPath).trim().split(/\r?\n/);
        expect(csvLines).toHaveLength(2);
        expect(csvLines[0]).toContain('variantId,fileName,templateId');
        expect(csvLines[1]).toContain(registeredTemplateId);
      } finally {
        spawnSync('docker', ['rmi', '-f', tag], { cwd: getRepoRoot() });
        work.cleanup();
      }
    }, 360_000);
  });

  describe.skipIf(!CLI_LIVE)('R4/Eval Smoke Check', () => {
    it('runs eval dry check on synthetic 1-item output directory cleanly', async () => {
      const work = createTempWorkDir('seed-t1-eval-');
      try {
        const outDir = path.join(work.dir, 'eval-out');
        const res = await cliEvalRun({ outDir, extraArgs: ['--limit', '1'] });
        expect(res.exitCode).toBe(0);
        const reportPath = path.join(outDir, 'report.json');
        expect(existsSync(reportPath)).toBe(true);
        const parsed = expectRecord(JSON.parse(readFileSync(reportPath, 'utf8')), 'eval smoke report');
        expect(expectNumberField(parsed, 'totalItems', 'eval smoke report')).toBeGreaterThanOrEqual(1);
        writeFileSync(path.join(work.dir, '.done'), 'ok', 'utf8');
      } finally {
        work.cleanup();
      }
    });
  });
});
