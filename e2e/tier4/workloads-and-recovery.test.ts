import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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
  cliBatchAttach,
  cliBatchAudit,
  cliBatchExport,
  cliBatchPlan,
  cliBatchRun,
  cliEvalRun,
  cliTemplateRegister,
} from '../helpers/cliDriver.js';
import { loadGoldenEvalManifest, type GoldenEvalCategory } from '../helpers/fixturesLoader.js';
import { getRepoRoot, isLiveSurfaceEnabled } from '../helpers/liveGate.js';

const CLI_LIVE = isLiveSurfaceEnabled('cli');
const EVAL_LIVE = isLiveSurfaceEnabled('eval');
const DOCKER_LIVE = isLiveSurfaceEnabled('docker');

function itemsForCategory(category: GoldenEvalCategory) {
  return loadGoldenEvalManifest().items.filter((item) => item.category === category);
}

async function registerUniqueTemplates(
  items: ReadonlyArray<{ readonly templateHtmlPath: string; readonly ratios: readonly string[] }>,
): Promise<void> {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.templateHtmlPath)) continue;
    seen.add(item.templateHtmlPath);
    const reg = await cliTemplateRegister({
      htmlPath: resolveRepoPath(item.templateHtmlPath),
      ratios: item.ratios,
    });
    expect(reg.exitCode).toBe(0);
  }
}

describe('Tier 4 — Real-World Golden Eval Workloads, Docker Smoke & Fault Recovery', () => {
  describe.skipIf(!CLI_LIVE)('Golden Eval Category Workloads (30 Items Across 5 Categories)', () => {
    it('W1: executes 8 cross-border ad matrix workloads with cutout overlay, 1:1/4:5/9:16 & factorTags', async () => {
      const work = createTempWorkDir('seed-t4-w1-matrix-');
      try {
        const items = itemsForCategory('matrix');
        expect(items).toHaveLength(8);
        const first = items[0];
        if (!first) return;
        await registerUniqueTemplates(items);

        const cfg = writeTempJson(work.dir, 'w1-matrix.json', {
          mode: 'matrix',
          items: items.map((item) => ({
            id: item.id,
            templateId: item.templateId,
            templateHtmlPath: resolveRepoPath(item.templateHtmlPath),
            ratios: item.ratios,
            locale: item.locale,
            safeZone: item.safeZone,
            cutoutOverlay: item.cutoutOverlay,
            factorTags: item.factorTags,
            brandKit: item.brandKit,
            subjectImage: item.assets.subjectImage ? resolveRepoPath(item.assets.subjectImage) : undefined,
            slots: item.slots,
          })),
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        expect(plan.exitCode).toBe(0);
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');

        const assets = items
          .flatMap((item) => [item.assets.sceneImage, item.assets.subjectImage])
          .filter((p): p is string => typeof p === 'string')
          .map(resolveRepoPath);
        await cliBatchAttach({ batchId, assets });
        const run = await cliBatchRun({ batchId }, { timeoutMs: 90_000 });
        expect(run.exitCode).toBe(0);

        const audit = await cliBatchAudit({ batchId });
        expect(audit.exitCode).toBe(0);
        const auditBody = expectRecord(audit.json, 'w1 audit');
        expect(expectNumberField(auditBody, 'p0Count', 'w1 audit')).toBeLessThanOrEqual(
          first.expectations.maxP0AfterFix,
        );
        expect(expectNumberField(auditBody, 'silentDropCount', 'w1 audit')).toBe(0);
      } finally {
        work.cleanup();
      }
    }, 180_000);

    it('W2: executes 6 consistent multi-page product series sets under locked BrandKit', async () => {
      const work = createTempWorkDir('seed-t4-w2-series-');
      try {
        const items = itemsForCategory('series');
        expect(items).toHaveLength(6);
        await registerUniqueTemplates(items);

        const cfg = writeTempJson(work.dir, 'w2-series.json', {
          mode: 'series',
          items: items.map((item) => ({
            id: item.id,
            templateId: item.templateId,
            templateHtmlPath: resolveRepoPath(item.templateHtmlPath),
            ratios: item.ratios,
            locale: item.locale,
            cutoutOverlay: item.cutoutOverlay,
            brandKit: item.brandKit,
            subjectImage: item.assets.subjectImage ? resolveRepoPath(item.assets.subjectImage) : undefined,
            slots: item.slots,
          })),
        });
        const plan = await cliBatchPlan({ mode: 'series', configPath: cfg });
        expect(plan.exitCode).toBe(0);
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');

        const assets = items
          .flatMap((item) => [item.assets.sceneImage, item.assets.subjectImage])
          .filter((p): p is string => typeof p === 'string')
          .map(resolveRepoPath);
        if (assets.length > 0) {
          await cliBatchAttach({ batchId, assets });
        }
        const run = await cliBatchRun({ batchId }, { timeoutMs: 120_000 });
        expect(run.exitCode).toBe(0);

        const audit = await cliBatchAudit({ batchId });
        expect(audit.exitCode).toBe(0);
        const auditBody = expectRecord(audit.json, 'w2 audit');
        expect(expectNumberField(auditBody, 'p0Count', 'w2 audit')).toBe(0);
        expect(expectNumberField(auditBody, 'silentDropCount', 'w2 audit')).toBe(0);
      } finally {
        work.cleanup();
      }
    }, 180_000);

    it('W3: executes 6 general non-ecommerce marketing assets (SaaS, event flyer, pricing, checklist)', async () => {
      const work = createTempWorkDir('seed-t4-w3-general-');
      try {
        const items = itemsForCategory('general');
        expect(items).toHaveLength(6);
        await registerUniqueTemplates(items);

        const cfg = writeTempJson(work.dir, 'w3-general.json', {
          mode: 'matrix',
          items: items.map((item) => ({
            id: item.id,
            templateId: item.templateId,
            templateHtmlPath: resolveRepoPath(item.templateHtmlPath),
            ratios: item.ratios,
            locale: item.locale,
            brandKit: item.brandKit,
            slots: item.slots,
          })),
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        const assets = items
          .map((item) => item.assets.sceneImage)
          .filter((p): p is string => typeof p === 'string')
          .map(resolveRepoPath);
        if (assets.length > 0) {
          await cliBatchAttach({ batchId, assets });
        }
        const run = await cliBatchRun({ batchId }, { timeoutMs: 90_000 });
        expect(run.exitCode).toBe(0);

        const audit = await cliBatchAudit({ batchId });
        expect(audit.exitCode).toBe(0);
        const auditBody = expectRecord(audit.json, 'w3 audit');
        expect(expectNumberField(auditBody, 'p0Count', 'w3 audit')).toBe(0);
        expect(expectNumberField(auditBody, 'silentDropCount', 'w3 audit')).toBe(0);
      } finally {
        work.cleanup();
      }
    }, 120_000);

    it('W4: executes 5 multilingual expansion stress tests across DE/FR/ES/JA/KO/ZH with EUR/JPY/CNY currency audit', async () => {
      const work = createTempWorkDir('seed-t4-w4-i18n-');
      try {
        const items = itemsForCategory('multilingual');
        expect(items).toHaveLength(5);
        await registerUniqueTemplates(items);

        const cfg = writeTempJson(work.dir, 'w4-i18n.json', {
          mode: 'matrix',
          items: items.map((item) => ({
            id: item.id,
            templateId: item.templateId,
            templateHtmlPath: resolveRepoPath(item.templateHtmlPath),
            ratios: item.ratios,
            locale: item.locale,
            expectedCurrency: item.expectedCurrency,
            brandKit: item.brandKit,
            slots: item.slots,
          })),
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        const assets = items
          .map((item) => item.assets.sceneImage)
          .filter((p): p is string => typeof p === 'string')
          .map(resolveRepoPath);
        await cliBatchAttach({ batchId, assets });
        const run = await cliBatchRun({ batchId }, { timeoutMs: 90_000 });
        expect(run.exitCode).toBe(0);

        const audit = await cliBatchAudit({ batchId });
        expect(audit.exitCode).toBe(0);
        const body = expectRecord(audit.json, 'w4 audit');
        expect(expectNumberField(body, 'silentDropCount', 'w4 audit')).toBe(0);
        expect(expectNumberField(body, 'p0Count', 'w4 audit')).toBe(0);
      } finally {
        work.cleanup();
      }
    }, 120_000);

    it('W5: executes 5 reference-image HTML replications with copy/product swap', async () => {
      const work = createTempWorkDir('seed-t4-w5-refs-');
      try {
        const items = itemsForCategory('ref-replication');
        expect(items).toHaveLength(5);

        for (const item of items) {
          const reg = await cliTemplateRegister({
            htmlPath: resolveRepoPath(item.templateHtmlPath),
            ratios: item.ratios,
          });
          expect(reg.exitCode).toBe(0);
        }

        const cfg = writeTempJson(work.dir, 'w5-refs.json', {
          mode: 'matrix',
          items: items.map((item) => ({
            id: item.id,
            templateId: item.templateId,
            templateHtmlPath: resolveRepoPath(item.templateHtmlPath),
            ratios: item.ratios,
            locale: item.locale,
            cutoutOverlay: item.cutoutOverlay,
            brandKit: item.brandKit,
            subjectImage: item.assets.subjectImage ? resolveRepoPath(item.assets.subjectImage) : undefined,
            slots: item.slots,
          })),
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg });
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');
        const run = await cliBatchRun({ batchId }, { timeoutMs: 120_000 });
        expect(run.exitCode).toBe(0);

        const audit = await cliBatchAudit({ batchId });
        expect(audit.exitCode).toBe(0);
        const auditBody = expectRecord(audit.json, 'w5 audit');
        expect(expectNumberField(auditBody, 'p0Count', 'w5 audit')).toBe(0);
        expect(expectNumberField(auditBody, 'silentDropCount', 'w5 audit')).toBe(0);
      } finally {
        work.cleanup();
      }
    }, 150_000);
  });

  describe.skipIf(!EVAL_LIVE)('Layer 2 Full 30-Item Golden Eval SLA Gate', () => {
    it('W6: runs seedstudio eval run producing report.json & sheet.html meeting all Layer 2 thresholds', async () => {
      const work = createTempWorkDir('seed-t4-w6-eval-');
      try {
        const outDir = path.join(work.dir, 'eval-out');
        const res = await cliEvalRun({ outDir }, { timeoutMs: 120_000 });
        expect(res.exitCode).toBe(0);

        const reportPath = path.join(outDir, 'report.json');
        const sheetPath = path.join(outDir, 'sheet.html');
        expect(existsSync(reportPath)).toBe(true);
        expect(existsSync(sheetPath)).toBe(true);
        expect(readNonEmptyText(sheetPath)).toContain('<html');

        const report = expectRecord(JSON.parse(readFileSync(reportPath, 'utf8')), 'report.json');
        const manifest = loadGoldenEvalManifest();
        expect(expectNumberField(report, 'totalItems', 'report.json')).toBe(30);
        expect(expectNumberField(report, 'p0PassRate', 'report.json')).toBeGreaterThanOrEqual(
          manifest.thresholds.p0PassRate,
        );
        expect(expectNumberField(report, 'silentDropCount', 'report.json')).toBe(
          manifest.thresholds.silentDropCount,
        );
        expect(expectNumberField(report, 'multiRatioReflowRate', 'report.json')).toBeGreaterThanOrEqual(
          manifest.thresholds.multiRatioReflowRate,
        );
        expect(expectNumberField(report, 'cutoutTextPreservedRate', 'report.json')).toBeGreaterThanOrEqual(
          manifest.thresholds.cutoutTextPreservedRate,
        );
        expect(expectNumberField(report, 'durationMs', 'report.json')).toBeLessThanOrEqual(
          manifest.thresholds.maxDurationMs,
        );
      } finally {
        work.cleanup();
      }
    }, 150_000);
  });

  describe.skipIf(!CLI_LIVE)('Fault-Recovery & Export Simulation', () => {
    it('W7: mid-batch missing asset failure leaves ready variants intact and recovers via --retry-failed-only', async () => {
      const work = createTempWorkDir('seed-t4-w7-recover-');
      try {
        const env = { SEEDSTUDIO_DATA_DIR: work.dir };
        const srcScene = resolveRepoPath('fixtures/images/scenes/studio-linen-1080.png');
        const goodScene = path.join(work.dir, 'good-scene.png');
        const tempMissingScene = path.join(work.dir, 'temp-missing-scene.png');
        copyFileSync(srcScene, goodScene);
        copyFileSync(srcScene, tempMissingScene);

        const cfg = writeTempJson(work.dir, 'fault-recover.json', {
          mode: 'matrix',
          items: [
            { id: 'healthy-variant', templateId: 'bold-hook-hero', ratios: ['1:1'], sceneImage: goodScene },
            { id: 'failing-variant', templateId: 'price-anchor', ratios: ['4:5'], sceneImage: tempMissingScene },
          ],
        });
        const plan = await cliBatchPlan({ mode: 'matrix', configPath: cfg }, { env });
        expect(plan.exitCode).toBe(0);
        const batchId = expectStringField(expectRecord(plan.json, 'plan'), 'batchId', 'plan');

        const attach = await cliBatchAttach({ batchId, assets: [goodScene, tempMissingScene] }, { env });
        expect(attach.exitCode).toBe(0);

        unlinkSync(tempMissingScene);
        const initialRun = await cliBatchRun({ batchId }, { env });
        const initialBody = expectRecord(initialRun.json, 'w7 initial run');
        expect(initialBody.status).toBe('PartialFailed');

        copyFileSync(srcScene, tempMissingScene);
        const retry = await cliBatchRun({ batchId, retryFailedOnly: true }, { env });
        expect(retry.exitCode).toBe(0);
        const retryBody = expectRecord(retry.json, 'w7 retry run');
        expect(retryBody.status).toBe('Ready');

        const outDir = path.join(work.dir, 'exported');
        const exported = await cliBatchExport({ batchId, outDir }, { env });
        expect(exported.exitCode).toBe(0);
        const expBody = expectRecord(exported.json, 'export');
        const zipPath = expectStringField(expBody, 'zipPath', 'export');
        expect(existsSync(zipPath)).toBe(true);
        expect(hasZipMagic(zipPath)).toBe(true);
        const files = expectArrayField(expBody, 'files', 'export');
        expect(files.length).toBeGreaterThanOrEqual(2);
      } finally {
        work.cleanup();
      }
    });
  });

  describe.skipIf(!DOCKER_LIVE)('Single-Container Docker Smoke Simulation', () => {
    it('W8: runs full template->plan->attach->run->audit->export workflow inside Docker image', () => {
      const work = createTempWorkDir('seed-t4-w8-docker-');
      const tag = 'seedstudio-e2e-tier4:local';
      try {
        const build = spawnSync('docker', ['build', '-t', tag, '.'], {
          cwd: getRepoRoot(),
          encoding: 'utf8',
          timeout: 300_000,
        });
        expect(build.status).toBe(0);

        const smokeScriptPath = path.join(work.dir, 'run-w8.sh');
        const smokeScript = [
          '#!/bin/sh',
          'set -e',
          'seedstudio template register --html /app/fixtures/templates/matrix/us-vs-them.html --ratios 1:1,9:16 --json > /work/register.json',
          'node -e "const fs=require(\'fs\');const reg=JSON.parse(fs.readFileSync(\'/work/register.json\',\'utf8\'));fs.writeFileSync(\'/work/docker-batch.json\',JSON.stringify({mode:\'matrix\',templates:[reg.templateId],ratios:[\'1:1\',\'9:16\'],locales:[\'en\']}));"',
          'seedstudio batch plan --mode matrix --config /work/docker-batch.json --json > /work/plan.json',
          'BID=$(node -e "const fs=require(\'fs\');console.log(JSON.parse(fs.readFileSync(\'/work/plan.json\',\'utf8\')).batchId);")',
          'seedstudio batch attach --batch "$BID" --assets /app/fixtures/images/scenes/studio-linen-1080.png --json >/dev/null',
          'seedstudio batch run --batch "$BID" --json >/dev/null',
          'seedstudio batch audit --batch "$BID" --json > /work/audit.json',
          'seedstudio batch export --batch "$BID" --out /work/out --json > /work/export.json',
        ].join('\n');
        writeFileSync(smokeScriptPath, `${smokeScript}\n`, 'utf8');
        expect(existsSync(smokeScriptPath)).toBe(true);

        const run = spawnSync(
          'docker',
          ['run', '--rm', '-v', `${work.dir}:/work`, tag, 'sh', '/work/run-w8.sh'],
          { cwd: getRepoRoot(), encoding: 'utf8', timeout: 180_000 },
        );
        expect(run.status).toBe(0);

        const registerJson = expectRecord(
          JSON.parse(readNonEmptyText(path.join(work.dir, 'register.json'))),
          'W8 template register',
        );
        const registeredTemplateId = expectStringField(
          registerJson,
          'templateId',
          'W8 template register',
        );
        expect(
          expectArrayField(registerJson, 'supportedRatios', 'W8 template register'),
        ).toEqual(['1:1', '9:16']);

        const batchConfig = expectRecord(
          JSON.parse(readNonEmptyText(path.join(work.dir, 'docker-batch.json'))),
          'W8 docker-batch.json',
        );
        expect(expectArrayField(batchConfig, 'templates', 'W8 docker-batch.json')).toEqual([
          registeredTemplateId,
        ]);

        const planJson = expectRecord(
          JSON.parse(readNonEmptyText(path.join(work.dir, 'plan.json'))),
          'W8 batch plan',
        );
        const batchId = expectStringField(planJson, 'batchId', 'W8 batch plan');

        const auditJson = expectRecord(
          JSON.parse(readNonEmptyText(path.join(work.dir, 'audit.json'))),
          'W8 batch audit',
        );
        expect(expectNumberField(auditJson, 'p0Count', 'W8 batch audit')).toBe(0);
        expect(expectNumberField(auditJson, 'silentDropCount', 'W8 batch audit')).toBe(0);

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
        expect(pngEntries).toHaveLength(2);
        for (const [entryName, pngBytes] of pngEntries) {
          expect(pngBytes.length, `Expected non-empty PNG entry ${entryName}`).toBeGreaterThan(0);
          expect(hasPngMagic(pngBytes), `Expected PNG signature in ${entryName}`).toBe(true);
        }
        expect(zipEntries.has('manifest.json')).toBe(true);
        expect(zipEntries.has('manifest.csv')).toBe(true);

        expect(existsSync(manifestJsonPath)).toBe(true);
        const manifestJson = expectRecord(
          JSON.parse(readNonEmptyText(manifestJsonPath)),
          'W8 manifest.json',
        );
        expect(expectStringField(manifestJson, 'batchId', 'W8 manifest.json')).toBe(batchId);
        const variants = expectArrayField(manifestJson, 'variants', 'W8 manifest.json');
        expect(variants).toHaveLength(2);
        for (const variant of variants) {
          const vRec = expectRecord(variant, 'W8 manifest variant');
          expect(expectStringField(vRec, 'templateId', 'W8 manifest variant')).toBe(
            registeredTemplateId,
          );
          expect(expectNumberField(vRec, 'p0Count', 'W8 manifest variant')).toBe(0);
          const fileName = expectStringField(vRec, 'fileName', 'W8 manifest variant');
          expect(zipEntries.has(fileName)).toBe(true);
        }

        expect(existsSync(manifestCsvPath)).toBe(true);
        const csvLines = readNonEmptyText(manifestCsvPath).trim().split(/\r?\n/);
        expect(csvLines).toHaveLength(3);
        expect(csvLines[0]).toContain('variantId,fileName,templateId');
        expect(csvLines.slice(1).every((line) => line.includes(registeredTemplateId))).toBe(true);
      } finally {
        spawnSync('docker', ['rmi', '-f', tag], { cwd: getRepoRoot() });
        work.cleanup();
      }
    }, 360_000);
  });
});
