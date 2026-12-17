import { existsSync, realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  closeSharedBrowser,
  GOLDEN_EVAL_FIXTURES,
  runGoldenEval,
  type GoldenEvalReport,
} from '@seedstudio/creative-audit';
import {
  SeedStudioOrchestrator,
  type BatchMode,
  type LocaleId,
  type PlanBatchInput,
  type RatioId,
  type SeriesRole,
  type TemplateSummaryCard,
  type VariantLifecycleStatus,
} from '@seedstudio/orchestrator';
import { LOCALE_IDS, RATIO_IDS } from '@seedstudio/template-dsl';

export interface CliIo {
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
  readonly cwd: () => string;
}

export const DEFAULT_CLI_IO: CliIo = {
  stdout: (chunk: string) => process.stdout.write(chunk),
  stderr: (chunk: string) => process.stderr.write(chunk),
  cwd: () => process.cwd(),
};

const VALID_RATIOS = new Set<string>(RATIO_IDS);
const VALID_LOCALES = new Set<string>(LOCALE_IDS);
const VALID_VARIANT_STATUSES = new Set<string>([
  'queued',
  'running',
  'ready',
  'failed',
  'kept',
  'rejected',
]);

function splitCsv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function printJson(io: CliIo, payload: unknown): void {
  io.stdout(`${JSON.stringify(payload)}\n`);
}

function printResult(
  io: CliIo,
  asJson: boolean,
  payload: unknown,
  humanLines: readonly string[],
): void {
  if (asJson) {
    printJson(io, payload);
    return;
  }
  for (const line of humanLines) {
    io.stdout(`${line}\n`);
  }
}

function printError(io: CliIo, asJson: boolean, error: unknown): number {
  const message = error instanceof Error ? error.message : String(error);
  if (asJson) {
    printJson(io, { ok: false, error: message });
  }
  io.stderr(`Error: ${message}\n`);
  return 1;
}

function extractVariadicAssets(argv: readonly string[]): {
  readonly cleanedArgv: string[];
  readonly variadicAssets: string[];
} {
  const cleanedArgv: string[] = [];
  const variadicAssets: string[] = [];
  let i = 0;
  while (i < argv.length) {
    const token = argv[i];
    if (token === '--assets') {
      i += 1;
      while (i < argv.length) {
        const next = argv[i];
        if (!next || next.startsWith('--')) break;
        for (const part of next.split(',')) {
          const trimmed = part.trim();
          if (trimmed.length > 0) variadicAssets.push(trimmed);
        }
        i += 1;
      }
      continue;
    }
    if (token !== undefined && token.startsWith('--assets=')) {
      const value = token.slice('--assets='.length);
      for (const part of value.split(',')) {
        const trimmed = part.trim();
        if (trimmed.length > 0) variadicAssets.push(trimmed);
      }
      i += 1;
      continue;
    }
    if (token !== undefined) {
      cleanedArgv.push(token);
    }
    i += 1;
  }
  return { cleanedArgv, variadicAssets };
}

function usageText(): string {
  return [
    'SeedStudio CLI',
    '',
    'Commands:',
    '  brand upsert       --name <name> [--primary #hex] [--accent #hex] [--font <stack>] [--json]',
    '  subject register   --name <name> --image <path> [--no-cutout] [--json]',
    '  template list      [--mode matrix|series|both] [--ratio 1:1|4:5|9:16|16:9] [--json]',
    '  template register  --html <path> [--ratios 1:1,4:5,9:16,16:9] [--name <name>] [--json]',
    '  template archive   --id <templateId> [--unarchive] [--json]',
    '  template delete    --id <templateId> [--json]',
    '  batch plan         --mode matrix|series --config <path> [--json]',
    '  batch attach       --batch <id> --assets <paths...> [--json]',
  '  batch generate-scenes --batch <id> [--provider auto|openai|gemini|stub-local] [--count 3] [--json]',
  '  batch attribution  --batch <id> --csv <path> [--iterate] [--json]',
    '  batch run          --batch <id> [--retry-failed-only] [--concurrency <n>] [--json]',
    '  batch status       --batch <id> [--json]',
    '  batch mutate       --batch <id> [--variants id1,id2] [--slot key=val]... [--brand-color #hex] [--json]',
    '  batch audit        --batch <id> [--format png|jpeg] [--json]',
    '  batch export       --batch <id> [--out <dir>] [--json]',
    '  batch iterate      --variant <id> [--lock template,locale] [--json]',
    '  eval run           --out <dir> [--limit <n>] [--concurrency <n>] [--json]',
    '  check              --file <path> [--fix] [--write] [--json]',
    '',
  ].join('\n');
}

const UNSAFE_SLOT_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

function optionalNonEmptyFlag(raw: string | undefined, flagName: string): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error(`${flagName} cannot be empty`);
  }
  return trimmed;
}

function parseSlotAssignments(rawSlots: readonly string[]): Record<string, string> {
  const result = Object.create(null) as Record<string, string>;
  for (const entry of rawSlots) {
    const eqIdx = entry.indexOf('=');
    if (eqIdx <= 0) {
      throw new Error(`Invalid --slot assignment "${entry}" (expected key=value)`);
    }
    const key = entry.slice(0, eqIdx).trim();
    const val = entry.slice(eqIdx + 1);
    if (key.length === 0) {
      throw new Error(`Invalid --slot assignment "${entry}" (empty slot key)`);
    }
    if (UNSAFE_SLOT_KEYS.has(key)) {
      throw new Error(`Forbidden slot key "${key}" in --slot assignment`);
    }
    result[key] = val;
  }
  return { ...result };
}

function parseCsvFlag(raw: string | undefined, flagName: string): string[] | undefined {
  if (raw === undefined) return undefined;
  const nonEmpty = optionalNonEmptyFlag(raw, flagName);
  const parts = splitCsv(nonEmpty);
  if (parts.length === 0) {
    throw new Error(`${flagName} cannot be empty`);
  }
  return parts;
}

function parseRatiosFlag(raw: string | undefined): RatioId[] | undefined {
  const parts = parseCsvFlag(raw, '--ratios');
  if (!parts) return undefined;
  for (const p of parts) {
    if (!VALID_RATIOS.has(p)) {
      throw new Error(`Unsupported aspect ratio "${p}". Allowed: 1:1, 4:5, 9:16, 16:9`);
    }
  }
  return parts as RatioId[];
}

function parseLocalesFlag(raw: string | undefined): LocaleId[] | undefined {
  const parts = parseCsvFlag(raw, '--locales');
  if (!parts) return undefined;
  for (const p of parts) {
    if (!VALID_LOCALES.has(p)) {
      throw new Error(`Unsupported locale "${p}". Allowed: ${LOCALE_IDS.join(', ')}`);
    }
  }
  return parts as LocaleId[];
}

function parseSingleLocaleFlag(raw: string | undefined, flagName: string): LocaleId | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!VALID_LOCALES.has(trimmed)) {
    throw new Error(`Unsupported locale "${raw}" for ${flagName}. Allowed: ${LOCALE_IDS.join(', ')}`);
  }
  return trimmed as LocaleId;
}

function parseSingleRatioFlag(raw: string | undefined, flagName: string): RatioId | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!VALID_RATIOS.has(trimmed)) {
    throw new Error(`Unsupported aspect ratio "${raw}" for ${flagName}. Allowed: ${RATIO_IDS.join(', ')}`);
  }
  return trimmed as RatioId;
}

function parsePositiveIntFlag(raw: string | undefined, flagName: string): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${flagName} "${raw}": expected positive integer`);
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(value) || value < 1) {
    throw new Error(`Invalid ${flagName} "${raw}": expected positive integer >= 1`);
  }
  return value;
}

function parseAuditFormatFlag(raw: string | undefined): 'png' | 'jpeg' | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed !== 'png' && trimmed !== 'jpeg') {
    throw new Error(`Unsupported audit format "${raw}". Allowed: png, jpeg`);
  }
  return trimmed;
}

function parseVariantStatusFlag(raw: string | undefined): VariantLifecycleStatus | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!VALID_VARIANT_STATUSES.has(trimmed)) {
    throw new Error(`Unsupported variant status "${raw}"`);
  }
  return trimmed as VariantLifecycleStatus;
}

interface AugmentedGoldenEvalReport extends GoldenEvalReport {
  readonly cutoutTextPreservedRate: number;
  readonly limit?: number | undefined;
}

async function handleEvalRun(
  args: readonly string[],
  io: CliIo,
  asJson: boolean,
): Promise<number> {
  const parsed = parseArgs({
    args: [...args],
    options: {
      out: { type: 'string' },
      limit: { type: 'string' },
      concurrency: { type: 'string' },
      json: { type: 'boolean' },
    },
    allowPositionals: true,
    strict: true,
  });

  const outDirRaw = optionalNonEmptyFlag(parsed.values.out, '--out');
  if (!outDirRaw) {
    throw new Error('eval run requires --out <dir>');
  }
  const outDir = path.resolve(io.cwd(), outDirRaw);
  const limit = parsePositiveIntFlag(parsed.values.limit, '--limit');
  const concurrencyParsed = parsePositiveIntFlag(parsed.values.concurrency, '--concurrency');
  const concurrency = concurrencyParsed !== undefined ? Math.min(4, concurrencyParsed) : 2;

  const fixtures =
    limit !== undefined ? GOLDEN_EVAL_FIXTURES.slice(0, limit) : GOLDEN_EVAL_FIXTURES;

  const evalResult = await runGoldenEval({
    fixtures,
    outputDir: outDir,
    concurrency,
  });

  const cutoutItems = evalResult.report.items.filter((item) => item.category === 'matrix-cutout');
  const cutoutPreserved = cutoutItems.filter(
    (item) =>
      item.silentDropCount === 0 &&
      !item.issues.some(
        (issue) =>
          issue.ruleId === 'missing-slot-image' &&
          (issue.slotId === 'hero_image' || issue.slotId === 'us_image'),
      ),
  ).length;
  const cutoutTextPreservedRate =
    cutoutItems.length === 0 ? 1 : cutoutPreserved / cutoutItems.length;

  const augmentedReport: AugmentedGoldenEvalReport = {
    ...evalResult.report,
    cutoutTextPreservedRate,
    ...(limit !== undefined ? { limit } : {}),
  };

  await writeFile(evalResult.reportPath, `${JSON.stringify(augmentedReport, null, 2)}\n`, 'utf8');

  printResult(
    io,
    asJson,
    {
      reportPath: evalResult.reportPath,
      sheetPath: evalResult.sheetPath,
      totalItems: augmentedReport.totalItems,
      p0PassRate: augmentedReport.p0PassRate,
      silentDropCount: augmentedReport.silentDropCount,
      multiRatioReflowRate: augmentedReport.multiRatioReflowRate,
      cutoutTextPreservedRate: augmentedReport.cutoutTextPreservedRate,
      durationMs: augmentedReport.durationMs,
    },
    [
      `Golden Eval complete (${augmentedReport.totalItems} items in ${augmentedReport.durationMs}ms)`,
      `  P0 pass rate: ${(augmentedReport.p0PassRate * 100).toFixed(1)}%`,
      `  Multi-ratio reflow rate: ${(augmentedReport.multiRatioReflowRate * 100).toFixed(1)}%`,
      `  Cutout preservation rate: ${(augmentedReport.cutoutTextPreservedRate * 100).toFixed(1)}%`,
      `  Silent drops: ${augmentedReport.silentDropCount}`,
      `  Report: ${evalResult.reportPath}`,
      `  Sheet: ${evalResult.sheetPath}`,
    ],
  );
  return 0;
}

/**
 * Execute the SeedStudio CLI with deterministic stdout/stderr and guaranteed Chromium cleanup.
 */
export async function runCli(
  argv: readonly string[],
  io: CliIo = DEFAULT_CLI_IO,
): Promise<number> {
  const { cleanedArgv, variadicAssets } = extractVariadicAssets(argv);
  const asJson = cleanedArgv.includes('--json');

  if (
    cleanedArgv.length === 0 ||
    cleanedArgv.includes('--help') ||
    cleanedArgv.includes('-h')
  ) {
    io.stdout(usageText());
    return 0;
  }

  const group = cleanedArgv[0];
  const sub = cleanedArgv[1];
  const restArgs = group === 'check' ? cleanedArgv.slice(1) : cleanedArgv.slice(2);

  let orch: SeedStudioOrchestrator | null = null;
  try {
    if (group === 'eval' && sub === 'run') {
      return await handleEvalRun(restArgs, io, asJson);
    }

    orch = SeedStudioOrchestrator.create();

    if (group === 'check') {
      const parsed = parseArgs({
        args: restArgs,
        options: {
          file: { type: 'string' },
          fix: { type: 'boolean' },
          write: { type: 'boolean' },
          json: { type: 'boolean' },
        },
        allowPositionals: true,
        strict: true,
      });
      const fileArg =
        optionalNonEmptyFlag(parsed.values.file, '--file') ?? parsed.positionals[0]?.trim();
      if (!fileArg) {
        throw new Error('check requires --file <path>');
      }
      const res = await orch.checkDocumentFile(path.resolve(io.cwd(), fileArg), {
        fix: parsed.values.fix ?? false,
        write: parsed.values.write ?? false,
      });
      printResult(io, asJson, res, [
        `Check ${res.ok ? 'PASS' : 'ISSUES'}: P0=${res.p0Count} P1=${res.p1Count} P2=${res.p2Count}`,
        ...res.issues.map((i) => `  [${i.severity}] ${i.ruleId}: ${i.message}`),
      ]);
      return 0;
    }

    if (group === 'brand' && sub === 'upsert') {
      const parsed = parseArgs({
        args: restArgs,
        options: {
          id: { type: 'string' },
          name: { type: 'string' },
          primary: { type: 'string' },
          accent: { type: 'string' },
          font: { type: 'string' },
          locale: { type: 'string' },
          forbidden: { type: 'string' },
          disclaimer: { type: 'string' },
          json: { type: 'boolean' },
        },
        strict: true,
      });
      const brandName = optionalNonEmptyFlag(parsed.values.name, '--name');
      if (!brandName) {
        throw new Error('brand upsert requires --name <name>');
      }
      const brandId = optionalNonEmptyFlag(parsed.values.id, '--id');
      const primaryColor = optionalNonEmptyFlag(parsed.values.primary, '--primary');
      const accentColor = optionalNonEmptyFlag(parsed.values.accent, '--accent');
      const fontFamily = optionalNonEmptyFlag(parsed.values.font, '--font');
      const defaultLocale = parseSingleLocaleFlag(parsed.values.locale, '--locale');
      const res = orch.upsertBrandKit({
        ...(brandId !== undefined ? { id: brandId } : {}),
        name: brandName,
        ...(primaryColor !== undefined ? { primaryColor } : {}),
        ...(accentColor !== undefined ? { accentColor } : {}),
        ...(fontFamily !== undefined ? { fontFamily } : {}),
        ...(defaultLocale !== undefined ? { defaultLocale } : {}),
        ...(parsed.values.forbidden !== undefined
          ? { forbiddenWords: splitCsv(parsed.values.forbidden) }
          : {}),
        ...(parsed.values.disclaimer !== undefined
          ? { disclaimer: parsed.values.disclaimer }
          : {}),
      });
      printResult(io, asJson, res, [`BrandKit saved: ${res.brandId} (${res.name})`]);
      return 0;
    }

    if (group === 'subject' && sub === 'register') {
      const parsed = parseArgs({
        args: restArgs,
        options: {
          id: { type: 'string' },
          name: { type: 'string' },
          image: { type: 'string' },
          cutout: { type: 'boolean' },
          'no-cutout': { type: 'boolean' },
          brand: { type: 'string' },
          sku: { type: 'string' },
          json: { type: 'boolean' },
        },
        strict: true,
      });
      const subjectName = optionalNonEmptyFlag(parsed.values.name, '--name');
      const imageFlag = optionalNonEmptyFlag(parsed.values.image, '--image');
      if (!subjectName || !imageFlag) {
        throw new Error('subject register requires --name <name> and --image <path>');
      }
      const subjectId = optionalNonEmptyFlag(parsed.values.id, '--id');
      const brandId = optionalNonEmptyFlag(parsed.values.brand, '--brand');
      const sku = optionalNonEmptyFlag(parsed.values.sku, '--sku');
      const cutout = parsed.values['no-cutout'] ? false : (parsed.values.cutout ?? true);
      const res = await orch.registerSubject({
        ...(subjectId !== undefined ? { id: subjectId } : {}),
        name: subjectName,
        imagePath: path.resolve(io.cwd(), imageFlag),
        cutout,
        ...(brandId !== undefined ? { brandId } : {}),
        ...(sku !== undefined ? { sku } : {}),
      });
      printResult(io, asJson, res, [`Subject registered: ${res.subjectId} (${res.name})`]);
      return 0;
    }

    if (group === 'template') {
      if (sub === 'list') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            mode: { type: 'string' },
            ratio: { type: 'string' },
            category: { type: 'string' },
            q: { type: 'string' },
            'include-archived': { type: 'boolean' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const modeRaw = parsed.values.mode;
        let modeVal: 'matrix' | 'series' | 'both' | undefined;
        if (modeRaw !== undefined) {
          if (modeRaw !== 'matrix' && modeRaw !== 'series' && modeRaw !== 'both') {
            throw new Error(`Invalid template mode "${modeRaw}"`);
          }
          modeVal = modeRaw;
        }
        const ratioVal = parseSingleRatioFlag(parsed.values.ratio, '--ratio');
        const categoryVal = optionalNonEmptyFlag(parsed.values.category, '--category');
        const qVal = optionalNonEmptyFlag(parsed.values.q, '--q');
        const res = orch.listTemplates({
          ...(modeVal !== undefined ? { mode: modeVal } : {}),
          ...(ratioVal !== undefined ? { ratio: ratioVal } : {}),
          ...(categoryVal !== undefined ? { category: categoryVal } : {}),
          ...(qVal !== undefined ? { q: qVal } : {}),
          ...(parsed.values['include-archived'] !== undefined
            ? { includeArchived: parsed.values['include-archived'] }
            : {}),
        });
        printResult(
          io,
          asJson,
          res,
          res.templates.map(
            (t: TemplateSummaryCard) => `${t.id} [${t.mode}] (${t.supportedRatios.join(',')}) — ${t.name}`,
          ),
        );
        return 0;
      }

      if (sub === 'register') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            html: { type: 'string' },
            ratios: { type: 'string' },
            name: { type: 'string' },
            id: { type: 'string' },
            mode: { type: 'string' },
            category: { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const htmlFlag = optionalNonEmptyFlag(parsed.values.html, '--html');
        if (!htmlFlag) {
          throw new Error('template register requires --html <path>');
        }
        const ratios = parseRatiosFlag(parsed.values.ratios);
        const modeRaw = parsed.values.mode;
        let modeVal: 'matrix' | 'series' | 'both' | undefined;
        if (modeRaw !== undefined) {
          if (modeRaw !== 'matrix' && modeRaw !== 'series' && modeRaw !== 'both') {
            throw new Error(`Invalid template mode "${modeRaw}"`);
          }
          modeVal = modeRaw;
        }
        const nameVal = optionalNonEmptyFlag(parsed.values.name, '--name');
        const idVal = optionalNonEmptyFlag(parsed.values.id, '--id');
        const categoryVal = optionalNonEmptyFlag(parsed.values.category, '--category');
        const res = await orch.registerTemplateFromHtml({
          htmlPath: path.resolve(io.cwd(), htmlFlag),
          ...(ratios !== undefined ? { ratios } : {}),
          ...(nameVal !== undefined ? { name: nameVal } : {}),
          ...(idVal !== undefined ? { id: idVal } : {}),
          ...(modeVal !== undefined ? { mode: modeVal } : {}),
          ...(categoryVal !== undefined ? { category: categoryVal } : {}),
        });
        printResult(io, asJson, res, [
          `Template registered: ${res.templateId} (${res.supportedRatios.join(', ')})`,
        ]);
        return 0;
      }

      if (sub === 'archive' || sub === 'delete') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            id: { type: 'string' },
            unarchive: { type: 'boolean' },
            json: { type: 'boolean' },
          },
          allowPositionals: true,
          strict: true,
        });
        const templateId =
          optionalNonEmptyFlag(parsed.values.id, '--id') ?? parsed.positionals[0]?.trim();
        if (!templateId) {
          throw new Error(`template ${sub} requires --id <templateId>`);
        }
        const action =
          sub === 'delete'
            ? 'delete'
            : parsed.values.unarchive
              ? 'unarchive'
              : 'archive';
        const res = orch.manageTemplate({ templateId, action });
        printResult(io, asJson, res, [`Template ${action}: ${templateId}`]);
        return 0;
      }
    }

    if (group === 'batch') {
      if (sub === 'plan') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            mode: { type: 'string' },
            config: { type: 'string' },
            brand: { type: 'string' },
            subject: { type: 'string' },
            templates: { type: 'string' },
            roles: { type: 'string' },
            ratios: { type: 'string' },
            locales: { type: 'string' },
            angles: { type: 'string' },
            'max-variants': { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });

        let configObj: Record<string, unknown> = {};
        const configFlag = optionalNonEmptyFlag(parsed.values.config, '--config');
        if (configFlag !== undefined) {
          const cfgPath = path.resolve(io.cwd(), configFlag);
          if (!existsSync(cfgPath)) {
            throw new Error(`Batch config file not found: ${cfgPath}`);
          }
          const rawCfg = (await readFile(cfgPath, 'utf8')).replace(/^\uFEFF/, '');
          const parsedCfg = JSON.parse(rawCfg) as unknown;
          if (typeof parsedCfg !== 'object' || parsedCfg === null || Array.isArray(parsedCfg)) {
            throw new Error('batch plan --config file must contain a JSON object');
          }
          configObj = parsedCfg as Record<string, unknown>;
        }

        const modeRaw = parsed.values.mode ?? (typeof configObj.mode === 'string' ? configObj.mode : undefined);
        if (modeRaw !== 'matrix' && modeRaw !== 'series') {
          throw new Error('batch plan requires --mode matrix|series');
        }
        const mode: BatchMode = modeRaw;

        const brandId = optionalNonEmptyFlag(parsed.values.brand, '--brand');
        const subjectId = optionalNonEmptyFlag(parsed.values.subject, '--subject');
        const flagTemplates = parseCsvFlag(parsed.values.templates, '--templates');
        const flagRoles = parseCsvFlag(parsed.values.roles, '--roles');
        const flagRatios = parseRatiosFlag(parsed.values.ratios);
        const flagLocales = parseLocalesFlag(parsed.values.locales);
        const flagAngles = parseCsvFlag(parsed.values.angles, '--angles');
        const maxVariants = parsePositiveIntFlag(parsed.values['max-variants'], '--max-variants');

        const planInput: PlanBatchInput = {
          ...(configObj as unknown as PlanBatchInput),
          mode,
          ...(brandId !== undefined ? { brandId } : {}),
          ...(subjectId !== undefined ? { subjectId } : {}),
          ...(flagTemplates !== undefined ? { templates: flagTemplates } : {}),
          ...(flagRoles !== undefined ? { roles: flagRoles as SeriesRole[] } : {}),
          ...(flagRatios !== undefined ? { ratios: flagRatios } : {}),
          ...(flagLocales !== undefined ? { locales: flagLocales } : {}),
          ...(flagAngles !== undefined ? { angles: flagAngles } : {}),
          ...(maxVariants !== undefined ? { maxVariants } : {}),
        };

        const res = orch.planBatch(planInput);
        printResult(io, asJson, res, [
          `Batch planned: ${res.batchId} (${res.mode}, ${res.variantCount} variants, ${res.assetBriefs.length} asset briefs)`,
        ]);
        return 0;
      }

      if (sub === 'attach') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            batch: { type: 'string' },
            'target-slot': { type: 'string' },
            json: { type: 'boolean' },
          },
          allowPositionals: true,
          strict: true,
        });
        const batchId = optionalNonEmptyFlag(parsed.values.batch, '--batch');
        if (!batchId) {
          throw new Error('batch attach requires --batch <id>');
        }
        const targetSlot = optionalNonEmptyFlag(parsed.values['target-slot'], '--target-slot');
        const allAssets = [...variadicAssets, ...parsed.positionals].map((p) =>
          path.resolve(io.cwd(), p),
        );
        const res = await orch.attachAssets({
          batchId,
          assets: allAssets,
          ...(targetSlot !== undefined ? { targetSlot } : {}),
        });
        printResult(io, asJson, res, [
          `Attached ${res.assetIds.length} asset(s) to ${res.batchId} -> ${res.status}`,
        ]);
        return 0;
      }

      if (sub === 'run') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            batch: { type: 'string' },
            'retry-failed-only': { type: 'boolean' },
            concurrency: { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const batchId = optionalNonEmptyFlag(parsed.values.batch, '--batch');
        if (!batchId) {
          throw new Error('batch run requires --batch <id>');
        }
        const concurrency = parsePositiveIntFlag(parsed.values.concurrency, '--concurrency');
        const res = await orch.submitBatch({
          batchId,
          retryFailedOnly: parsed.values['retry-failed-only'] ?? false,
          ...(concurrency !== undefined ? { concurrency } : {}),
        });
        printResult(io, asJson, res, [
          `Batch ${res.batchId} finished: ${res.status} (ready=${res.counts.ready}, failed=${res.counts.failed}, maxContexts=${res.maxContexts})`,
        ]);
        return 0;
      }

      if (sub === 'status') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            batch: { type: 'string' },
            status: { type: 'string' },
            ratio: { type: 'string' },
            locale: { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const batchId = optionalNonEmptyFlag(parsed.values.batch, '--batch');
        if (!batchId) {
          throw new Error('batch status requires --batch <id>');
        }
        const statusFilter = parseVariantStatusFlag(parsed.values.status);
        const ratioFilter = parseSingleRatioFlag(parsed.values.ratio, '--ratio');
        const localeFilter = parseSingleLocaleFlag(parsed.values.locale, '--locale');
        const res = orch.getBatchStatus({
          batchId,
          ...(statusFilter !== undefined ? { status: statusFilter } : {}),
          ...(ratioFilter !== undefined ? { ratio: ratioFilter } : {}),
          ...(localeFilter !== undefined ? { locale: localeFilter } : {}),
        });
        printResult(io, asJson, res, [
          `Batch ${res.batchId}: ${res.status} (total=${res.counts.total}, ready=${res.counts.ready}, failed=${res.counts.failed})`,
        ]);
        return 0;
      }

      if (sub === 'mutate') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            batch: { type: 'string' },
            variants: { type: 'string' },
            slot: { type: 'string', multiple: true },
            'brand-color': { type: 'string' },
            actions: { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const batchId = optionalNonEmptyFlag(parsed.values.batch, '--batch');
        if (!batchId) {
          throw new Error('batch mutate requires --batch <id>');
        }
        let variantIds: string[] | undefined;
        if (parsed.values.variants !== undefined) {
          variantIds = splitCsv(parsed.values.variants);
          if (variantIds.length === 0) {
            throw new Error('--variants cannot be empty');
          }
        }
        const brandColor = optionalNonEmptyFlag(parsed.values['brand-color'], '--brand-color');
        const actionsFlag = optionalNonEmptyFlag(parsed.values.actions, '--actions');
        const slotPatch = parsed.values.slot
          ? parseSlotAssignments(parsed.values.slot)
          : undefined;
        let actions: Record<string, unknown>[] | undefined;
        if (actionsFlag !== undefined) {
          const actionsPath = path.resolve(io.cwd(), actionsFlag);
          if (!existsSync(actionsPath)) {
            throw new Error(`Actions file not found: ${actionsPath}`);
          }
          const rawActions = (await readFile(actionsPath, 'utf8')).replace(/^\uFEFF/, '');
          const parsedActions = JSON.parse(rawActions) as unknown;
          if (!Array.isArray(parsedActions)) {
            throw new Error('batch mutate --actions file must contain a JSON array');
          }
          actions = parsedActions as Record<string, unknown>[];
        }
        const res = await orch.mutateVariants({
          batchId,
          ...(variantIds !== undefined ? { variantIds } : {}),
          ...(slotPatch && Object.keys(slotPatch).length > 0 ? { slotPatch } : {}),
          ...(brandColor !== undefined ? { brandColor } : {}),
          ...(actions !== undefined ? { actions } : {}),
        });
        printResult(io, asJson, res, [
          `Mutated ${res.mutatedVariantIds.length} variant(s) in ${res.batchId} -> ${res.status}`,
        ]);
        return 0;
      }

      if (sub === 'audit') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            batch: { type: 'string' },
            format: { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const batchId = optionalNonEmptyFlag(parsed.values.batch, '--batch');
        if (!batchId) {
          throw new Error('batch audit requires --batch <id>');
        }
        const format = parseAuditFormatFlag(parsed.values.format);
        const res = await orch.auditBatch({
          batchId,
          ...(format ? { format } : {}),
        });
        printResult(io, asJson, res, [
          `Audit ${res.batchId}: ${res.summary}`,
          ...res.issues.slice(0, 10).map((i) => `  [${i.severity}] ${i.variantId} ${i.ruleId}: ${i.message}`),
        ]);
        return 0;
      }

      if (sub === 'export') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            batch: { type: 'string' },
            out: { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const batchId = optionalNonEmptyFlag(parsed.values.batch, '--batch');
        if (!batchId) {
          throw new Error('batch export requires --batch <id>');
        }
        const outFlag = optionalNonEmptyFlag(parsed.values.out, '--out');
        const outDir = outFlag !== undefined ? path.resolve(io.cwd(), outFlag) : undefined;
        const res = await orch.exportBatch({
          batchId,
          ...(outDir !== undefined ? { outDir } : {}),
        });
        printResult(io, asJson, res, [
          `Exported ${res.count} variant(s) to ${res.zipPath}`,
        ]);
        return 0;
      }

      if (sub === 'iterate') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            variant: { type: 'string' },
            lock: { type: 'string' },
            templates: { type: 'string' },
            ratios: { type: 'string' },
            locales: { type: 'string' },
            angles: { type: 'string' },
            'max-variants': { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const variantId = optionalNonEmptyFlag(parsed.values.variant, '--variant');
        if (!variantId) {
          throw new Error('batch iterate requires --variant <id>');
        }
        const lockFactors = parseCsvFlag(parsed.values.lock, '--lock');
        const templates = parseCsvFlag(parsed.values.templates, '--templates');
        const ratios = parseRatiosFlag(parsed.values.ratios);
        const locales = parseLocalesFlag(parsed.values.locales);
        const angles = parseCsvFlag(parsed.values.angles, '--angles');
        const maxVariants = parsePositiveIntFlag(parsed.values['max-variants'], '--max-variants');
        const res = orch.iterateWinner({
          variantId,
          ...(lockFactors !== undefined ? { lockFactors } : {}),
          ...(templates !== undefined ? { templates } : {}),
          ...(ratios ? { ratios } : {}),
          ...(locales ? { locales } : {}),
          ...(angles !== undefined ? { angles } : {}),
          ...(maxVariants !== undefined ? { maxVariants } : {}),
        });
        printResult(io, asJson, res, [
          `Iterated winner ${res.winnerVariantId} -> child batch ${res.batchId} (${res.variantCount} variants)`,
        ]);
        return 0;
      }

      if (sub === 'generate-scenes') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            batch: { type: 'string' },
            provider: { type: 'string' },
            count: { type: 'string' },
            model: { type: 'string' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const batchId = optionalNonEmptyFlag(parsed.values.batch, '--batch');
        if (!batchId) {
          throw new Error('batch generate-scenes requires --batch <id>');
        }
        const providerRaw = optionalNonEmptyFlag(parsed.values.provider, '--provider');
        const provider =
          providerRaw === 'auto' ||
          providerRaw === 'openai' ||
          providerRaw === 'gemini' ||
          providerRaw === 'stub-local'
            ? providerRaw
            : undefined;
        const count = parsePositiveIntFlag(parsed.values.count, '--count');
        const model = optionalNonEmptyFlag(parsed.values.model, '--model');
        const res = await orch.generateBatchScenes({
          batchId,
          ...(provider !== undefined ? { provider } : {}),
          ...(count !== undefined ? { count } : {}),
          ...(model !== undefined ? { model } : {}),
        });
        printResult(io, asJson, res, [
          `Generated ${res.generatedCount} scene(s) via ${res.providerId} for batch ${res.batchId}`,
        ]);
        return 0;
      }

      if (sub === 'attribution') {
        const parsed = parseArgs({
          args: restArgs,
          options: {
            batch: { type: 'string' },
            csv: { type: 'string' },
            iterate: { type: 'boolean' },
            json: { type: 'boolean' },
          },
          strict: true,
        });
        const batchId = optionalNonEmptyFlag(parsed.values.batch, '--batch');
        const csvPath = optionalNonEmptyFlag(parsed.values.csv, '--csv');
        if (!batchId || !csvPath) {
          throw new Error('batch attribution requires --batch <id> and --csv <path>');
        }
        const csvText = await readFile(path.resolve(csvPath), 'utf8');
        const report = orch.analyzeAttributionCsv({ batchId, csvText });
        let iterated: ReturnType<SeedStudioOrchestrator['iterateWinner']> | undefined;
        if (parsed.values.iterate && report.recommendedWinnerVariantId) {
          iterated = orch.iterateWinner({
            variantId: report.recommendedWinnerVariantId,
            lockFactors: report.recommendedLockFactors,
          });
        }
        const payload = iterated ? { ...report, iteratedBatch: iterated } : report;
        printResult(io, asJson, payload, [
          report.summary,
          ...(iterated
            ? [`Iterated winner -> child batch ${iterated.batchId} (${iterated.variantCount} variants)`]
            : []),
        ]);
        return 0;
      }
    }

    throw new Error(`Unknown command: ${cleanedArgv.slice(0, 2).join(' ')}`);
  } catch (error) {
    return printError(io, asJson, error);
  } finally {
    if (orch) {
      await orch.close().catch(() => undefined);
    } else {
      await closeSharedBrowser().catch(() => undefined);
    }
  }
}

function runDirectly(): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(path.resolve(arg)) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

export function bootstrapCliMain(): void {
  if (!runDirectly()) return;
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
