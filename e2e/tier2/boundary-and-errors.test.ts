import { spawnSync } from 'node:child_process';
import { copyFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createTempWorkDir,
  expectArrayField,
  expectNumberField,
  expectRecord,
  expectStringField,
  resolveRepoPath,
  writeTempJson,
} from '../helpers/assertHelpers.js';
import {
  cliBatchAttach,
  cliBatchAudit,
  cliBatchExport,
  cliBatchPlan,
  cliBatchRun,
  cliCheck,
  cliTemplateRegister,
} from '../helpers/cliDriver.js';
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

describe('Tier 2 — Boundary, Corner & Error Cases across R1–R5', () => {
  describe.skipIf(!CLI_LIVE)('R1: HTML Import, Slot Notes & Multilingual Boundary Cases', () => {
    it('R1-B1: rejects empty/whitespace HTML file in template register', async () => {
      const work = createTempWorkDir('seed-t2-r1-empty-');
      try {
        const htmlPath = path.join(work.dir, 'empty.html');
        writeFileSync(htmlPath, '   \n\t  ', 'utf8');
        const res = await cliTemplateRegister({ htmlPath, ratios: ['1:1'] });
        expect(res.exitCode).not.toBe(0);
      } finally {
        work.cleanup();
      }
    });

    it('R1-B2: emits explicit notes for malformed data-slot-extras JSON and blank data-slot', async () => {
      const work = createTempWorkDir('seed-t2-r1-extras-');
      try {
        const htmlPath = path.join(work.dir, 'bad-extras.html');
        writeFileSync(
          htmlPath,
          `<!doctype html><html><body style="width:1080px;height:1080px;background:#fff;font-family:sans-serif">
            <div data-slot="headline" data-slot-extras="{bad json" style="font-size:36px;color:#111">Headline</div>
            <div data-slot="   " style="font-size:20px;color:#333">Blank</div>
          </body></html>`,
          'utf8',
        );
        const res = await cliTemplateRegister({ htmlPath, ratios: ['1:1'] });
        expect(res.exitCode).toBe(0);
        const body = expectRecord(res.json, 'bad extras register');
        const notes = expectArrayField(body, 'notes', 'bad extras register');
        expect(notes.length).toBeGreaterThanOrEqual(2);
      } finally {
        work.cleanup();
      }
    });

    it('R1-B3: emits note for invalid data-ratio-rule and excludes hidden ratio slot', async () => {
      const work = createTempWorkDir('seed-t2-r1-ratio-rule-');
      try {
        const htmlPath = path.join(work.dir, 'ratio-rule.html');
        writeFileSync(
          htmlPath,
          `<!doctype html><html><body style="width:1080px;height:1080px;background:#fff;font-family:sans-serif">
            <div data-slot="headline" data-ratio-rule="foo:1:1" style="font-size:40px;color:#111">Bad Rule</div>
            <div data-slot="price" data-ratio-rule="hide:16:9" style="font-size:28px;color:#111">$48</div>
          </body></html>`,
          'utf8',
        );
        const res = await cliTemplateRegister({ htmlPath, ratios: ['16:9'] });
        expect(res.exitCode).toBe(0);
        const body = expectRecord(res.json, 'ratio rule register');
        expect(expectArrayField(body, 'notes', 'ratio rule register').length).toBeGreaterThanOrEqual(1);
      } finally {
        work.cleanup();
      }
    });

    it('R1-B4: reports inline <span data-slot> merge note instead of silent drop', async () => {
      const work = createTempWorkDir('seed-t2-r1-inline-');
      try {
        const htmlPath = path.join(work.dir, 'inline-slot.html');
        writeFileSync(
          htmlPath,
          `<!doctype html><html><body style="width:1080px;height:1080px;background:#fff;font-family:sans-serif">
            <p style="font-size:32px;color:#111">Save <span data-slot="inline_badge">25%</span> today</p>
          </body></html>`,
          'utf8',
        );
        const res = await cliTemplateRegister({ htmlPath, ratios: ['1:1'] });
        expect(res.exitCode).toBe(0);
        const body = expectRecord(res.json, 'inline slot');
        const notes = expectArrayField(body, 'notes', 'inline slot');
        expect(notes.length).toBeGreaterThanOrEqual(1);
      } finally {
        work.cleanup();
      }
    });

    it('R1-B5: reports overflow explicitly for extreme long German/Japanese text with 0 silent drops', async () => {
      const work = createTempWorkDir('seed-t2-r1-longtext-');
      try {
        const cfg = writeTempJson(work.dir, 'extreme-text.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
          locales: ['de'],
          slots: {
            headline: 'Geschirrspülmaschinenreiniger-Hochkonzentrat-Doppelpackungsaktion-2026-Sonderangebot',
            subheadline: 'Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz '.repeat(6),
            cta: 'Jetzt kaufen · 44,90 €',
          },
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        await cliBatchAttach({
          batchId,
          assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
        });
        await cliBatchRun({ batchId });
        const audit = await cliBatchAudit({ batchId });
        const body = expectRecord(audit.json, 'extreme text audit');
        expect(expectNumberField(body, 'silentDropCount', 'extreme text audit')).toBe(0);
        expect(
          body.issues !== undefined || body.autoFixedCount !== undefined || body.p0Count !== undefined,
        ).toBe(true);
      } finally {
        work.cleanup();
      }
    });
  });

  describe.skipIf(!CLI_LIVE || !MCP_LIVE)('R2: Schema, Aspect Ratio, Orthogonal Cap & Hero Ratio Boundaries', () => {
    const mcp = new McpStdioClient();
    afterAll(async () => {
      await mcp.close();
    });

    it('R2-B1: rejects invalid aspect ratios like 21:9 or 0:0', async () => {
      const res = await cliTemplateRegister({
        htmlPath: resolveRepoPath('fixtures/templates/matrix/us-vs-them.html'),
        ratios: ['21:9'],
      });
      expect(res.exitCode).not.toBe(0);
    });

    it('R2-B2: rejects or flags missing required data-slot value', async () => {
      const work = createTempWorkDir('seed-t2-r2-req-slot-');
      try {
        const cfg = writeTempJson(work.dir, 'missing-slot.json', {
          mode: 'matrix',
          templates: ['us-vs-them'],
          ratios: ['1:1'],
          slots: { headline: '' },
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        if (plan.exitCode === 0) {
          const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
          await cliBatchAttach({
            batchId,
            assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
          });
          await cliBatchRun({ batchId });
          const audit = await cliBatchAudit({ batchId });
          expect(expectNumberField(expectRecord(audit.json, 'audit'), 'p0Count', 'audit')).toBeGreaterThan(0);
        } else {
          expect(plan.exitCode).not.toBe(0);
        }
      } finally {
        work.cleanup();
      }
    });

    it('R2-B3: caps large Cartesian matrix via orthogonal sampling', async () => {
      await mcp.connect();
      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['us-vs-them', 'bold-hook-hero', 'feature-callout', 'price-anchor'],
        ratios: ['1:1', '4:5', '9:16', '16:9'],
        locales: ['en', 'de', 'fr', 'es'],
        angles: ['a1', 'a2', 'a3', 'a4'],
        maxVariants: 12,
      });
      expect(plan.isError).toBe(false);
      const count = expectNumberField(expectRecord(plan.parsedJson, 'orthogonal plan'), 'variantCount', 'orthogonal plan');
      expect(count).toBeLessThanOrEqual(12);
    });

    it('R2-B4: rejects empty BrandKit or missing series roles', async () => {
      await mcp.connect();
      const badBrand = await mcp.callTool('upsert_brand_kit', { name: '' });
      expect(badBrand.isError).toBe(true);
      const badSeries = await mcp.callTool('plan_batch', { mode: 'series', roles: [] });
      expect(badSeries.isError).toBe(true);
    });

    it('R2-B5: flags hero-ratio-violation when clean-hero subject coverage is below threshold', async () => {
      const work = createTempWorkDir('seed-t2-r2-hero-ratio-');
      try {
        const docPath = writeTempJson(work.dir, 'tiny-hero.json', {
          documentVersion: 44,
          activeSlideId: 's1',
          slides: [
            {
              id: 's1',
              name: 'clean-hero',
              width: 1080,
              height: 1080,
              background: { type: 'solid', color: '#ffffff' },
              nodes: [
                {
                  id: 'hero',
                  type: 'image',
                  name: '__slot:hero_image',
                  locked: false,
                  hidden: false,
                  x: 480,
                  y: 480,
                  width: 120,
                  height: 120,
                  rotation: 0,
                  scale: 1,
                  src: 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%27http://www.w3.org/2000/svg%27%20width%3D%27120%27%20height%3D%27120%27/%3E',
                  alt: 'hero',
                  fit: 'contain',
                  framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
                },
              ],
            },
          ],
        });
        const check = await cliCheck({ filePath: docPath });
        const body = expectRecord(check.json, 'tiny hero check');
        const issues = expectArrayField(body, 'issues', 'tiny hero check');
        expect(JSON.stringify(issues)).toContain('hero-ratio-violation');
      } finally {
        work.cleanup();
      }
    });
  });

  describe.skipIf(!MCP_LIVE)('R3: Missing Assets, Corrupt Images & Unattached Submit Errors', () => {
    const mcp = new McpStdioClient();
    afterAll(async () => {
      await mcp.close();
    });

    it('R3-B1: register_subject rejects non-existent image path cleanly', async () => {
      await mcp.connect();
      const res = await mcp.callTool('register_subject', {
        name: 'Ghost',
        imagePath: resolveRepoPath('fixtures/images/subjects/does-not-exist.png'),
        cutout: true,
      });
      expect(res.isError).toBe(true);
    });

    it('R3-B2: attach_assets rejects missing file path cleanly', async () => {
      await mcp.connect();
      const plan = await mcp.callTool('plan_batch', { mode: 'matrix', templates: ['bold-hook-hero'], ratios: ['1:1'] });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      const res = await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/non-existent.png')],
      });
      expect(res.isError).toBe(true);
    });

    it('R3-B3: attach_assets rejects corrupt non-image bytes cleanly', async () => {
      const work = createTempWorkDir('seed-t2-r3-corrupt-');
      try {
        const fakePng = path.join(work.dir, 'corrupt.png');
        writeFileSync(fakePng, 'NOT_A_PNG_FILE', 'utf8');
        await mcp.connect();
        const plan = await mcp.callTool('plan_batch', { mode: 'matrix', templates: ['bold-hook-hero'], ratios: ['1:1'] });
        const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
        const res = await mcp.callTool('attach_assets', { batchId, assets: [fakePng] });
        expect(res.isError).toBe(true);
      } finally {
        work.cleanup();
      }
    });

    it('R3-B4: attach_assets warns or rejects extreme mismatched aspect ratio scene background', async () => {
      await mcp.connect();
      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['bold-hook-hero'],
        ratios: ['9:16'],
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      const res = await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/wood-desk-1920x1080.png')],
      });
      if (res.isError) {
        expect(res.text.length).toBeGreaterThan(0);
      } else {
        const body = expectRecord(res.parsedJson, 'aspect warning');
        expect(expectArrayField(body, 'warnings', 'aspect warning').length).toBeGreaterThanOrEqual(1);
      }
    });

    it('R3-B5: submit_batch before required assets are attached returns controlled error', async () => {
      await mcp.connect();
      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['us-vs-them'],
        ratios: ['1:1'],
        requireSceneAssets: true,
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      const submit = await mcp.callTool('submit_batch', { batchId });
      expect(submit.isError).toBe(true);
    });
  });

  describe.skipIf(!CLI_LIVE || !MCP_LIVE)('R4: Audit Rule Catches, MCP Budgets & Export Validation', () => {
    const mcp = new McpStdioClient();
    afterAll(async () => {
      await mcp.close();
    });

    it('R4-B1: catches forbidden-word as P0 violation', async () => {
      await mcp.connect();
      const brand = await mcp.callTool('upsert_brand_kit', {
        name: 'StrictBrand',
        primaryColor: '#0f172a',
        accentColor: '#f97316',
        fontFamily: 'Noto Sans SC',
        forbiddenWords: ['miracle cure', 'guaranteed #1'],
      });
      const brandId = expectStringField(expectRecord(brand.parsedJson, 'brand'), 'brandId', 'brand');
      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        brandId,
        templates: ['bold-hook-hero'],
        ratios: ['1:1'],
        slots: { headline: 'Miracle Cure For All Skin', cta: 'Buy Now' },
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
      });
      await mcp.callTool('submit_batch', { batchId }, 90_000);
      const audit = await mcp.callTool('audit_batch', { batchId });
      expect(audit.text).toContain('forbidden-word');
    });

    it('R4-B2: catches currency-locale-mismatch ($ inside de locale expecting EUR) as P0', async () => {
      await mcp.connect();
      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['price-anchor'],
        ratios: ['1:1'],
        locales: ['de'],
        slots: { headline: 'Vitamin C Serum', price: '$48', cta: 'Kaufen' },
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
      });
      await mcp.callTool('submit_batch', { batchId }, 90_000);
      const audit = await mcp.callTool('audit_batch', { batchId });
      expect(audit.text).toContain('currency-locale-mismatch');
    });

    it('R4-B3: catches safe-area-violation when CTA overlaps TikTok bottom/right occlusion zone', async () => {
      const work = createTempWorkDir('seed-t2-r4-safearea-');
      try {
        const docPath = writeTempJson(work.dir, 'safearea-bad.json', {
          documentVersion: 44,
          activeSlideId: 's1',
          slides: [
            {
              id: 's1',
              name: 'tiktok-bad',
              width: 1080,
              height: 1920,
              background: { type: 'solid', color: '#0f172a' },
              nodes: [
                {
                  id: 'cta',
                  type: 'text',
                  name: '__slot:cta',
                  locked: false,
                  hidden: false,
                  x: 880,
                  y: 1740,
                  width: 180,
                  height: 120,
                  rotation: 0,
                  scale: 1,
                  text: 'Shop Now',
                  fontSize: 28,
                  fontFamily: 'Noto Sans SC',
                  textFill: { type: 'solid', color: '#ffffff' },
                  align: 'center',
                  fontWeight: 'bold',
                },
              ],
            },
          ],
        });
        const check = await cliCheck({ filePath: docPath });
        expect(check.stdout).toContain('safe-area-violation');
      } finally {
        work.cleanup();
      }
    });

    it('R4-B4: catches missing-slot-image and missing-disclaimer violations', async () => {
      await mcp.connect();
      const brand = await mcp.callTool('upsert_brand_kit', {
        name: 'DisclaimerBrand',
        primaryColor: '#0f172a',
        accentColor: '#f97316',
        fontFamily: 'Noto Sans SC',
        defaultDisclaimers: ['*Results vary.'],
      });
      const brandId = expectStringField(expectRecord(brand.parsedJson, 'brand'), 'brandId', 'brand');
      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        brandId,
        templates: ['price-anchor'],
        ratios: ['1:1'],
        slots: { headline: 'Offer', disclaimer: '' },
      });
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
      });
      await mcp.callTool('submit_batch', { batchId }, 90_000);
      const audit = await mcp.callTool('audit_batch', { batchId });
      expect(audit.text).toMatch(/missing-disclaimer|missing-slot-image/);
    });

    it('R4-B5: enforces MCP context budgets (<=500 desc, <28k catalog, <=15k list_templates, <=2 sheets, 0 raw dumps)', async () => {
      await mcp.connect();
      const { tools, serializedChars } = await mcp.listTools();
      assertMcpToolCatalogBudgets(tools, serializedChars);

      const templates = await mcp.callTool('list_templates', {});
      assertListTemplatesBudget(templates);
      assertNoRawBase64OrV44Dump(templates);

      const plan = await mcp.callTool('plan_batch', {
        mode: 'matrix',
        templates: ['bold-hook-hero'],
        ratios: ['1:1'],
      });
      assertNoRawBase64OrV44Dump(plan);
      const batchId = expectStringField(expectRecord(plan.parsedJson, 'plan'), 'batchId', 'plan');
      await mcp.callTool('attach_assets', {
        batchId,
        assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')],
      });
      const status = await mcp.callTool('submit_batch', { batchId }, 90_000);
      assertNoRawBase64OrV44Dump(status);

      const audit = await mcp.callTool('audit_batch', { batchId });
      assertContactSheetBudget(audit);
      assertNoRawBase64OrV44Dump(audit);
    });

    it('R4-B6: rejects export_batch when 0 kept/passing variants exist without emitting empty corrupt ZIP', async () => {
      const work = createTempWorkDir('seed-t2-r4-empty-export-');
      try {
        const cfg = writeTempJson(work.dir, 'empty-export.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        const exported = await cliBatchExport({ batchId, outDir: path.join(work.dir, 'out') });
        expect(exported.exitCode).not.toBe(0);
      } finally {
        work.cleanup();
      }
    });
  });

  describe.skipIf(!WEB_LIVE)('R4 (Web Surface): Zero-Match Filters & Cancelled Canvas Edits', () => {
    const driver = new WebReviewDriver();
    afterAll(async () => {
      await driver.close();
    });

    it('R4-B7: zero-match filter shows empty grid cleanly and cancelling canvas modal discards unsaved changes', async () => {
      const baseUrl = resolveWebBaseUrl();
      if (!baseUrl) return;
      const session = await driver.openBoardPage(baseUrl);
      try {
        const initialCount = await session.getVisibleVariantCount();
        expect(initialCount).toBeGreaterThan(0);

        await session.selectFilter('filter-decision', 'rejected');
        await session.selectFilter('filter-locale', 'ko');
        expect(await session.getVisibleVariantCount()).toBe(0);
        await session.resetFilters();
        expect(await session.getVisibleVariantCount()).toBe(initialCount);

        const firstCard = session.byTestId('variant-card').first();
        const variantId = (await firstCard.getAttribute('data-variant-id')) ?? '';
        expect(variantId.length).toBeGreaterThan(0);
        await session.openCanvasForVariant(variantId);
        await session.cancelCanvasModal();
        expect(await session.getVisibleVariantCount()).toBe(initialCount);
        expect(session.pageErrors).toEqual([]);
      } finally {
        await session.close();
      }
    });
  });

  describe.skipIf(!CLI_LIVE || !MCP_LIVE)('R5: Fault Recovery, Load Guards & Guard Script Refusals', () => {
    const mcp = new McpStdioClient();
    afterAll(async () => {
      await mcp.close();
    });

    it('R5-B1: retryFailedOnly reruns ONLY failed variants and leaves healthy variants intact', async () => {
      await mcp.connect();
      const brand = await mcp.callTool('upsert_brand_kit', {
        name: 'PartialRecoveryBrand',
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
      await mcp.callTool('submit_batch', { batchId }, 90_000);

      const midStatus = await mcp.callTool('get_batch_status', { batchId });
      const midBody = expectRecord(midStatus.parsedJson, 'mid status');
      expect(midBody.status).toBe('PartialFailed');
      const midVariants = expectArrayField(midBody, 'variants', 'mid variants').map((v) => expectRecord(v, 'variant'));
      const readyVariant = midVariants.find((v) => v.status === 'ready');
      const failedVariant = midVariants.find((v) => v.status === 'failed');
      expect(readyVariant).toBeDefined();
      expect(failedVariant).toBeDefined();
      const readyId = expectStringField(readyVariant as Record<string, unknown>, 'variantId', 'readyVariant');
      const failedId = expectStringField(failedVariant as Record<string, unknown>, 'variantId', 'failedVariant');
      const readyUpdatedAtBefore = readyVariant?.updatedAt;

      const fixed = await mcp.callTool('mutate_variants', {
        batchId,
        variantIds: [failedId],
        slotPatch: { subheadline: 'Clean Stabilized Drops' },
      });
      expect(fixed.isError).toBe(false);

      const retry = await mcp.callTool('submit_batch', { batchId, retryFailedOnly: true }, 90_000);
      expect(retry.isError).toBe(false);

      const finalStatus = await mcp.callTool('get_batch_status', { batchId });
      const finalBody = expectRecord(finalStatus.parsedJson, 'final status');
      expect(finalBody.status).toBe('Ready');
      const finalVariants = expectArrayField(finalBody, 'variants', 'final variants').map((v) => expectRecord(v, 'variant'));
      const untouchedReady = finalVariants.find((v) => v.variantId === readyId);
      const recoveredFailed = finalVariants.find((v) => v.variantId === failedId);
      expect(untouchedReady?.status).toBe('ready');
      expect(untouchedReady?.updatedAt).toBe(readyUpdatedAtBefore);
      expect(recoveredFailed?.status).toBe('ready');
    });

    it('R5-B2: SQLite WAL preserves completed variants after mid-batch error and recovers via CLI --retry-failed-only', async () => {
      const work = createTempWorkDir('seed-t2-r5-wal-recover-');
      try {
        const env = { SEEDSTUDIO_DATA_DIR: work.dir };
        const srcScene = resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png');
        const goodScene = path.join(work.dir, 'good-scene.png');
        const tempMissingScene = path.join(work.dir, 'temp-missing-scene.png');
        copyFileSync(srcScene, goodScene);
        copyFileSync(srcScene, tempMissingScene);

        const cfg = writeTempJson(work.dir, 'recover.json', {
          mode: 'matrix',
          items: [
            { id: 'healthy-item', templateId: 'bold-hook-hero', ratios: ['1:1'], sceneImage: goodScene },
            { id: 'fault-item', templateId: 'price-anchor', ratios: ['1:1'], sceneImage: tempMissingScene },
          ],
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg }, { env });
        expect(plan.exitCode).toBe(0);
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        const attach = await cliBatchAttach({ batchId, assets: [goodScene, tempMissingScene] }, { env });
        expect(attach.exitCode).toBe(0);

        unlinkSync(tempMissingScene);
        const initialRun = await cliBatchRun({ batchId }, { env });
        const initialBody = expectRecord(initialRun.json, 'initial run');
        expect(initialBody.status).toBe('PartialFailed');

        copyFileSync(srcScene, tempMissingScene);
        const retry = await cliBatchRun({ batchId, retryFailedOnly: true }, { env });
        expect(retry.exitCode).toBe(0);
        const retryBody = expectRecord(retry.json, 'retry run');
        expect(retryBody.status).toBe('Ready');
      } finally {
        work.cleanup();
      }
    });

    it('R5-B3: rejects malformed FONTS_BASE_URL without crashing process', async () => {
      const work = createTempWorkDir('seed-t2-r5-bad-fonts-url-');
      try {
        const cfg = writeTempJson(work.dir, 'fonts.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
        });
        const env = { FONTS_BASE_URL: 'ftp://invalid-font-host' };
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg }, { env });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        await cliBatchAttach(
          { batchId, assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')] },
          { env },
        );
        const run = await cliBatchRun({ batchId }, { env });
        expect(run.exitCode).not.toBe(0);
      } finally {
        work.cleanup();
      }
    });

    it('R5-B4: clamps SEEDSTUDIO_MAX_CONTEXTS=99 safely within 2..4 browser contexts', async () => {
      const work = createTempWorkDir('seed-t2-r5-clamp-');
      try {
        const cfg = writeTempJson(work.dir, 'clamp.json', {
          mode: 'matrix',
          templates: ['bold-hook-hero'],
          ratios: ['1:1'],
        });
        const env = { SEEDSTUDIO_MAX_CONTEXTS: '99' };
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg }, { env });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        await cliBatchAttach(
          { batchId, assets: [resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png')] },
          { env },
        );
        const run = await cliBatchRun({ batchId }, { env });
        expect(run.exitCode).toBe(0);
        const runBody = expectRecord(run.json, 'clamp run');
        expect(runBody.status).toBe('Ready');
        if (typeof runBody.maxContexts === 'number') {
          expect(runBody.maxContexts).toBeGreaterThanOrEqual(2);
          expect(runBody.maxContexts).toBeLessThanOrEqual(4);
        }
      } finally {
        work.cleanup();
      }
    });

    it('R5-B5: scripts/e2e-guard.mjs refuses unfiltered and overloaded runs in live environment', () => {
      const res = spawnSync(
        process.execPath,
        [path.join(getRepoRoot(), 'scripts', 'e2e-guard.mjs'), 'e2e/fixtures.test.ts', '-t', 'golden-eval-30'],
        {
          cwd: getRepoRoot(),
          env: { ...process.env, SEEDSTUDIO_E2E_FORCE_LOAD: '11' },
          encoding: 'utf8',
        },
      );
      expect(res.status).toBe(1);
    });
  });
});
