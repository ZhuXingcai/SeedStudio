import { Buffer } from 'node:buffer';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { getRepoRoot } from './liveGate.js';

export type RatioId = '1:1' | '4:5' | '9:16' | '16:9';
export type LocaleId = 'en' | 'de' | 'fr' | 'es' | 'ja' | 'ko' | 'zh';
export type SafeZoneId = 'tiktok' | 'ig-reels' | 'yt-shorts' | 'none';
export type GoldenEvalCategory =
  | 'matrix'
  | 'series'
  | 'general'
  | 'multilingual'
  | 'ref-replication';

export interface GoldenEvalThresholds {
  readonly p0PassRate: number;
  readonly silentDropCount: number;
  readonly multiRatioReflowRate: number;
  readonly cutoutTextPreservedRate: number;
  readonly maxDurationMs: number;
}

export interface GoldenEvalBrandKit {
  readonly name: string;
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly fontFamily: string;
  readonly forbiddenWords?: readonly string[];
  readonly disclaimer?: string;
}

export interface GoldenEvalAssets {
  readonly subjectImage?: string;
  readonly sceneImage?: string;
  readonly referenceImage?: string;
}

export interface GoldenEvalExpectations {
  readonly maxP0AfterFix: number;
  readonly allowDropped: boolean;
  readonly requireCutoutPixelIntegrity?: boolean;
  readonly currencyMatch?: string;
  readonly requireZeroImportNotes?: boolean;
}

export interface GoldenEvalItem {
  readonly id: string;
  readonly category: GoldenEvalCategory;
  readonly mode: string;
  readonly templateId: string;
  readonly templateHtmlPath: string;
  readonly ratios: readonly RatioId[];
  readonly locale: LocaleId;
  readonly additionalLocales?: readonly LocaleId[];
  readonly expectedCurrency: string | null;
  readonly safeZone: SafeZoneId;
  readonly cutoutOverlay: boolean;
  readonly factorTags?: Readonly<Record<string, string>>;
  readonly brandKit: GoldenEvalBrandKit;
  readonly assets: GoldenEvalAssets;
  readonly slots: Readonly<Record<string, string>>;
  readonly expectations: GoldenEvalExpectations;
}

export interface GoldenEvalManifest {
  readonly version: number;
  readonly thresholds: GoldenEvalThresholds;
  readonly items: readonly GoldenEvalItem[];
}

export interface PngMetadata {
  readonly signatureOk: boolean;
  readonly width: number;
  readonly height: number;
  readonly bitDepth: number;
  readonly colorType: number;
  readonly bytes: number;
}

export interface FeatureMapInventory {
  readonly rawText: string;
  readonly testIds: readonly string[];
  readonly cliCommands: readonly string[];
  readonly mcpTools: readonly string[];
}

export interface StatechartInventory {
  readonly rawText: string;
  readonly batchStates: readonly string[];
  readonly variantStates: readonly string[];
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Loads and validates the structural shape of fixtures/golden-eval-30.json. */
export function loadGoldenEvalManifest(
  manifestRelPath = 'fixtures/golden-eval-30.json',
): GoldenEvalManifest {
  const fullPath = path.resolve(getRepoRoot(), manifestRelPath);
  if (!existsSync(fullPath)) {
    throw new Error(`Golden eval manifest not found: ${fullPath}`);
  }
  const parsed: unknown = JSON.parse(readFileSync(fullPath, 'utf8'));
  if (!isRecord(parsed) || !isRecord(parsed.thresholds) || !Array.isArray(parsed.items)) {
    throw new Error(`Invalid Golden eval manifest structure at ${fullPath}`);
  }
  return parsed as unknown as GoldenEvalManifest;
}

/** Reads PNG signature and IHDR chunk metadata from a PNG file on disk. */
export function readPngMetadata(filePath: string): PngMetadata {
  const fullPath = path.isAbsolute(filePath) ? filePath : path.resolve(getRepoRoot(), filePath);
  const buf = readFileSync(fullPath);
  if (buf.length < 26) {
    return { signatureOk: false, width: 0, height: 0, bitDepth: 0, colorType: 0, bytes: buf.length };
  }
  const signatureOk = buf.subarray(0, 8).equals(PNG_SIGNATURE) && buf.toString('ascii', 12, 16) === 'IHDR';
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24] ?? 0;
  const colorType = buf[25] ?? 0;
  return { signatureOk, width, height, bitDepth, colorType, bytes: buf.length };
}

/** Reads an HTML template fixture as UTF-8 text. */
export function readTemplateHtml(relPath: string): string {
  const fullPath = path.resolve(getRepoRoot(), relPath);
  return readFileSync(fullPath, 'utf8');
}

function walkFiles(dir: string, extension: string): string[] {
  if (!existsSync(dir)) return [];
  const collected: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...walkFiles(fullPath, extension));
    } else if (entry.isFile() && entry.name.endsWith(extension)) {
      collected.push(fullPath);
    }
  }
  return collected.sort();
}

/** Lists all .html template fixtures under fixtures/templates. */
export function listFixtureTemplates(): string[] {
  return walkFiles(path.join(getRepoRoot(), 'fixtures', 'templates'), '.html');
}

/** Lists all .png image fixtures under fixtures/images. */
export function listFixturePngs(): string[] {
  return walkFiles(path.join(getRepoRoot(), 'fixtures', 'images'), '.png');
}

/** Extracts documented data-testid tokens, CLI commands, and MCP tool names from docs/feature-map.md. */
export function parseFeatureMap(relPath = 'docs/feature-map.md'): FeatureMapInventory {
  const rawText = readFileSync(path.resolve(getRepoRoot(), relPath), 'utf8');
  const testIds = new Set<string>();
  const cliCommands = new Set<string>();
  const mcpTools = new Set<string>();

  for (const line of rawText.split(/\r?\n/)) {
    if (line.startsWith('|') && !line.includes('`seedstudio ')) {
      for (const match of line.matchAll(/`([a-z0-9-]+(?:-[a-z0-9<>-]+)*)`/g)) {
        const token = match[1];
        if (token) testIds.add(token);
      }
    }
    const cliMatch = line.match(/`seedstudio\s+([^`]+)`/);
    if (cliMatch?.[1]) {
      cliCommands.add(`seedstudio ${cliMatch[1].trim()}`);
    }
    if (line.startsWith('- **')) {
      for (const match of line.matchAll(/`([a-z][a-z0-9_]+)`/g)) {
        const token = match[1];
        if (token && token.includes('_')) {
          mcpTools.add(token);
        }
      }
    }
  }

  return {
    rawText,
    testIds: [...testIds],
    cliCommands: [...cliCommands],
    mcpTools: [...mcpTools],
  };
}

/** Extracts Batch.status and Variant.status state names from docs/statechart.md. */
export function parseStatechart(relPath = 'docs/statechart.md'): StatechartInventory {
  const rawText = readFileSync(path.resolve(getRepoRoot(), relPath), 'utf8');
  const batchStates = new Set<string>();
  const variantStates = new Set<string>();

  let section: 'none' | 'batch' | 'variant' = 'none';
  for (const line of rawText.split(/\r?\n/)) {
    if (line.includes('Batch Lifecycle')) section = 'batch';
    else if (line.includes('Variant Lifecycle')) section = 'variant';
    else if (line.includes('BrowserPool')) section = 'none';

    const transition = line.match(/^\s*([A-Za-z0-9_*[\]]+)\s*-->\s*([A-Za-z0-9_*[\]]+)/);
    if (!transition) continue;
    const fromState = transition[1];
    const toState = transition[2];
    const target = section === 'batch' ? batchStates : section === 'variant' ? variantStates : null;
    if (!target) continue;
    if (fromState && fromState !== '[*]') target.add(fromState);
    if (toState && toState !== '[*]') target.add(toState);
  }

  return {
    rawText,
    batchStates: [...batchStates],
    variantStates: [...variantStates],
  };
}
