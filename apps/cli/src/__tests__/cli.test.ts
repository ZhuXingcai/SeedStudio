import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli, type CliIo } from '../cli.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = path.join(os.tmpdir(), `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

function makeCaptureIo(cwd: string): {
  readonly io: CliIo;
  readonly getStdout: () => string;
  readonly getStderr: () => string;
} {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      stdout: (chunk) => out.push(chunk),
      stderr: (chunk) => err.push(chunk),
      cwd: () => cwd,
    },
    getStdout: () => out.join(''),
    getStderr: () => err.join(''),
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
  delete process.env.SEEDSTUDIO_DATA_DIR;
});

describe('apps/cli deterministic driver', () => {
  it('prints usage with --help and lists all 16 builtin templates as clean JSON', async () => {
    const dir = makeTempDir('seed-cli-list-');
    process.env.SEEDSTUDIO_DATA_DIR = dir;

    const helpCap = makeCaptureIo(REPO_ROOT);
    const helpCode = await runCli(['--help'], helpCap.io);
    expect(helpCode).toBe(0);
    expect(helpCap.getStdout()).toContain('SeedStudio CLI');

    const listCap = makeCaptureIo(REPO_ROOT);
    const listCode = await runCli(['template', 'list', '--json'], listCap.io);
    expect(listCode).toBe(0);
    const parsed = JSON.parse(listCap.getStdout()) as { templates: unknown[] };
    expect(parsed.templates.length).toBeGreaterThanOrEqual(16);
  });

  it('supports standalone check --file for clean-hero and tiktok safe-area rules', async () => {
    const dir = makeTempDir('seed-cli-check-');
    process.env.SEEDSTUDIO_DATA_DIR = dir;

    const cleanHeroDoc = path.join(dir, 'clean-hero.json');
    writeFileSync(
      cleanHeroDoc,
      JSON.stringify({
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
                x: 480,
                y: 480,
                width: 120,
                height: 120,
                rotation: 0,
                scale: 1,
                locked: false,
                hidden: false,
                fit: 'contain',
                framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
                alt: 'hero',
                src: 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%27http://www.w3.org/2000/svg%27%20width%3D%27120%27%20height%3D%27120%27/%3E',
              },
            ],
          },
        ],
      }),
      'utf8',
    );

    const checkCap = makeCaptureIo(REPO_ROOT);
    const code = await runCli(['check', '--file', cleanHeroDoc, '--json'], checkCap.io);
    expect(code).toBe(0);
    const res = JSON.parse(checkCap.getStdout()) as { issues: Array<{ ruleId: string }> };
    expect(res.issues.some((i) => i.ruleId === 'hero-ratio-violation')).toBe(true);
  }, 60_000);

  it('executes full CLI workflow template register -> batch plan -> batch attach -> batch run -> batch audit -> batch export', async () => {
    const dir = makeTempDir('seed-cli-e2e-');
    process.env.SEEDSTUDIO_DATA_DIR = dir;

    const regCap = makeCaptureIo(REPO_ROOT);
    const regCode = await runCli(
      [
        'template',
        'register',
        '--html',
        path.join(REPO_ROOT, 'fixtures', 'templates', 'matrix', 'us-vs-them.html'),
        '--ratios',
        '1:1,4:5',
        '--json',
      ],
      regCap.io,
    );
    expect(regCode).toBe(0);
    const regJson = JSON.parse(regCap.getStdout()) as { templateId: string; supportedRatios: string[] };
    expect(regJson.supportedRatios).toEqual(['1:1', '4:5']);

    const cfgPath = path.join(dir, 'plan.json');
    writeFileSync(
      cfgPath,
      JSON.stringify({
        mode: 'matrix',
        templates: [regJson.templateId],
        ratios: ['1:1'],
        locales: ['en'],
        slots: {
          headline: 'Clinical Vitamin C',
          us_points: 'US: Airless seal',
          them_points: 'THEM: Oxidizes fast',
          cta: 'Shop Now',
        },
      }),
      'utf8',
    );

    const planCap = makeCaptureIo(REPO_ROOT);
    expect(await runCli(['batch', 'plan', '--mode', 'matrix', '--config', cfgPath, '--json'], planCap.io)).toBe(0);
    const planJson = JSON.parse(planCap.getStdout()) as { batchId: string; assetBriefs: unknown[] };
    expect(planJson.assetBriefs.length).toBeGreaterThanOrEqual(3);

    const attachCap = makeCaptureIo(REPO_ROOT);
    expect(
      await runCli(
        [
          'batch',
          'attach',
          '--batch',
          planJson.batchId,
          '--assets',
          path.join(REPO_ROOT, 'fixtures', 'images', 'scenes', 'studio-linen-1080.png'),
          '--json',
        ],
        attachCap.io,
      ),
    ).toBe(0);

    const runCap = makeCaptureIo(REPO_ROOT);
    expect(await runCli(['batch', 'run', '--batch', planJson.batchId, '--json'], runCap.io)).toBe(0);
    const runJson = JSON.parse(runCap.getStdout()) as { status: string; maxContexts: number };
    expect(runJson.status).toBe('Ready');
    expect(runJson.maxContexts).toBeGreaterThanOrEqual(2);
    expect(runJson.maxContexts).toBeLessThanOrEqual(4);

    const auditCap = makeCaptureIo(REPO_ROOT);
    expect(await runCli(['batch', 'audit', '--batch', planJson.batchId, '--json'], auditCap.io)).toBe(0);
    const auditJson = JSON.parse(auditCap.getStdout()) as { p0Count: number };
    expect(auditJson.p0Count).toBe(0);

    const outDir = path.join(dir, 'out');
    const expCap = makeCaptureIo(REPO_ROOT);
    expect(await runCli(['batch', 'export', '--batch', planJson.batchId, '--out', outDir, '--json'], expCap.io)).toBe(0);
    const expJson = JSON.parse(expCap.getStdout()) as { zipPath: string };
    expect(existsSync(expJson.zipPath)).toBe(true);
    expect(existsSync(path.join(outDir, 'manifest.json'))).toBe(true);
    expect(existsSync(path.join(outDir, 'manifest.csv'))).toBe(true);

    const bomActionsPath = path.join(dir, 'actions-bom.json');
    writeFileSync(bomActionsPath, '\uFEFF[]', 'utf8');
    const mutateCap = makeCaptureIo(REPO_ROOT);
    expect(
      await runCli(
        [
          'batch',
          'mutate',
          '--batch',
          planJson.batchId,
          '--actions',
          bomActionsPath,
          '--slot',
          'headline=BOM Mutated Headline',
          '--json',
        ],
        mutateCap.io,
      ),
    ).toBe(0);
    const mutateJson = JSON.parse(mutateCap.getStdout()) as { mutatedVariantIds: string[] };
    expect(mutateJson.mutatedVariantIds.length).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('validates invalid --locale, --format, --limit, and --max-variants CLI flags cleanly', async () => {
    const dir = makeTempDir('seed-cli-flags-');
    process.env.SEEDSTUDIO_DATA_DIR = dir;

    const badLocaleCap = makeCaptureIo(REPO_ROOT);
    expect(await runCli(['brand', 'upsert', '--name', 'Test', '--locale', 'xx', '--json'], badLocaleCap.io)).toBe(1);
    expect(badLocaleCap.getStderr()).toContain('Unsupported locale');

    const badFormatCap = makeCaptureIo(REPO_ROOT);
    expect(await runCli(['batch', 'audit', '--batch', 'b-1', '--format', 'webp', '--json'], badFormatCap.io)).toBe(1);
    expect(badFormatCap.getStderr()).toContain('Unsupported audit format');

    const badLimitCap = makeCaptureIo(REPO_ROOT);
    expect(await runCli(['eval', 'run', '--out', path.join(dir, 'eval'), '--limit', '0', '--json'], badLimitCap.io)).toBe(1);
    expect(badLimitCap.getStderr()).toContain('Invalid --limit');

    const badMaxCap = makeCaptureIo(REPO_ROOT);
    expect(await runCli(['batch', 'plan', '--mode', 'matrix', '--max-variants=-3', '--json'], badMaxCap.io)).toBe(1);
    expect(badMaxCap.getStderr()).toContain('Invalid --max-variants');
  });

  it('Tier 5 hardening: rejects empty-string "" flags, prototype --slot keys, whitespace --variants, and non-object --config', async () => {
    const dir = makeTempDir('seed-cli-t5-');
    process.env.SEEDSTUDIO_DATA_DIR = dir;

    const emptyCases: Array<{ args: string[]; expectedErr: string }> = [
      { args: ['brand', 'upsert', '--name', 'Ok', '--id', '', '--json'], expectedErr: '--id cannot be empty' },
      { args: ['brand', 'upsert', '--name', 'Ok', '--primary', '', '--json'], expectedErr: '--primary cannot be empty' },
      { args: ['subject', 'register', '--name', 'S', '--image', 'x.png', '--brand', '', '--json'], expectedErr: '--brand cannot be empty' },
      { args: ['template', 'list', '--ratio', '', '--json'], expectedErr: 'Unsupported aspect ratio' },
      { args: ['template', 'register', '--html', 'x.html', '--name', '', '--json'], expectedErr: '--name cannot be empty' },
      { args: ['batch', 'plan', '--mode', 'matrix', '--brand', '', '--json'], expectedErr: '--brand cannot be empty' },
      { args: ['batch', 'plan', '--mode', 'matrix', '--subject', '', '--json'], expectedErr: '--subject cannot be empty' },
      { args: ['batch', 'attach', '--batch', 'b1', '--target-slot', '', 'a.png', '--json'], expectedErr: '--target-slot cannot be empty' },
      { args: ['batch', 'mutate', '--batch', 'b1', '--brand-color', '', '--json'], expectedErr: '--brand-color cannot be empty' },
      { args: ['batch', 'mutate', '--batch', 'b1', '--variants', ' , ', '--json'], expectedErr: '--variants cannot be empty' },
      { args: ['batch', 'mutate', '--batch', 'b1', '--slot', '__proto__=pwned', '--json'], expectedErr: 'Forbidden slot key' },
      { args: ['batch', 'mutate', '--batch', 'b1', '--slot', 'constructor=bad', '--json'], expectedErr: 'Forbidden slot key' },
      { args: ['batch', 'export', '--batch', 'b1', '--out', '', '--json'], expectedErr: '--out cannot be empty' },
      { args: ['batch', 'plan', '--mode', 'matrix', '--ratios', '', '--json'], expectedErr: '--ratios cannot be empty' },
      { args: ['batch', 'plan', '--mode', 'matrix', '--locales', '', '--json'], expectedErr: '--locales cannot be empty' },
      { args: ['batch', 'plan', '--mode', 'matrix', '--templates', '', '--json'], expectedErr: '--templates cannot be empty' },
      { args: ['batch', 'plan', '--mode', 'matrix', '--roles', ' , ', '--json'], expectedErr: '--roles cannot be empty' },
      { args: ['batch', 'plan', '--mode', 'matrix', '--angles', '', '--json'], expectedErr: '--angles cannot be empty' },
      { args: ['template', 'register', '--html', 'x.html', '--ratios', '', '--json'], expectedErr: '--ratios cannot be empty' },
      { args: ['batch', 'iterate', '--variant', 'v1', '--ratios', '', '--json'], expectedErr: '--ratios cannot be empty' },
      { args: ['batch', 'iterate', '--variant', 'v1', '--locales', '', '--json'], expectedErr: '--locales cannot be empty' },
      { args: ['batch', 'iterate', '--variant', 'v1', '--templates', '', '--json'], expectedErr: '--templates cannot be empty' },
    ];

    for (const c of emptyCases) {
      const cap = makeCaptureIo(REPO_ROOT);
      const code = await runCli(c.args, cap.io);
      expect(code, `Expected exit 1 for ${c.args.join(' ')}`).toBe(1);
      expect(cap.getStderr()).toContain(c.expectedErr);
    }

    const nullCfgPath = path.join(dir, 'null-config.json');
    writeFileSync(nullCfgPath, 'null', 'utf8');
    const nullCfgCap = makeCaptureIo(REPO_ROOT);
    expect(
      await runCli(['batch', 'plan', '--config', nullCfgPath, '--json'], nullCfgCap.io),
    ).toBe(1);
    expect(nullCfgCap.getStderr()).toContain('JSON object');
  });
});
