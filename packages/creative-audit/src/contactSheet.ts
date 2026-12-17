import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  FREEFORM_DOCUMENT_VERSION,
  type FreeformDocument,
  type FreeformImageElement,
  type FreeformSceneNode,
  type FreeformShapeElement,
  type FreeformSlide,
  type FreeformTextElement,
} from '@seedstudio/canvas-engine';
import { renderDocument } from '@seedstudio/canvas-engine/render-node';
import type { LocaleId, RatioId } from '@seedstudio/template-dsl';

export interface ContactSheetItem {
  readonly variantId: string;
  readonly imageSrc: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly label?: string | undefined;
}

export interface GenerateContactSheetsInput {
  readonly items: readonly ContactSheetItem[];
  readonly outputDir: string;
  readonly baseName?: string | undefined;
  readonly format?: 'png' | 'jpeg' | undefined;
  readonly maxSheets?: number | undefined;
  readonly maxTilesPerSheet?: number | undefined;
  readonly renderDistDir?: string | undefined;
}

export interface ContactSheetArtifact {
  readonly index: number;
  readonly path: string;
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly tileCount: number;
  readonly variantIds: readonly string[];
}

export interface GenerateContactSheetsResult {
  readonly sheets: readonly ContactSheetArtifact[];
  readonly omittedCount: number;
}

const SHEET_WIDTH = 1600;
const SHEET_HEIGHT = 1920;
const OUTER_PAD = 40;
const HEADER_HEIGHT = 76;
const TILE_GAP = 20;
const COLS = 4;
const ROWS = 4;

function toIframeSrc(src: string): string {
  const trimmed = src.trim();
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }
  const resolved = path.resolve(trimmed);
  if (!existsSync(resolved)) return trimmed;
  const ext = path.extname(resolved).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${readFileSync(resolved).toString('base64')}`;
}

function selectSheetItems(
  items: readonly ContactSheetItem[],
  maxTotal: number,
): { readonly selected: readonly ContactSheetItem[]; readonly omittedCount: number } {
  if (items.length <= maxTotal) {
    return { selected: items, omittedCount: 0 };
  }
  const prioritized = [
    ...items.filter((item) => item.p0Count > 0),
    ...items.filter((item) => item.p0Count === 0 && item.p1Count > 0),
    ...items.filter((item) => item.p0Count === 0 && item.p1Count === 0),
  ];
  return {
    selected: prioritized.slice(0, maxTotal),
    omittedCount: items.length - maxTotal,
  };
}

function makeShape(
  id: string,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fillHex: string,
  strokeHex: string,
  strokeWidth: number,
  cornerRadius: number,
): FreeformShapeElement {
  return {
    id,
    name,
    locked: false,
    hidden: false,
    type: 'shape',
    shape: 'rect',
    x,
    y,
    width,
    height,
    rotation: 0,
    scale: 1,
    fill: { type: 'solid', color: fillHex },
    stroke: strokeHex,
    strokeWidth,
    cornerRadius,
  };
}

function makeText(
  id: string,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  fontSize: number,
  colorHex: string,
  align: FreeformTextElement['align'] = 'left',
  fontWeight: FreeformTextElement['fontWeight'] = 'bold',
): FreeformTextElement {
  return {
    id,
    name,
    locked: false,
    hidden: false,
    type: 'text',
    x,
    y,
    width,
    height,
    rotation: 0,
    scale: 1,
    text,
    fontSize,
    fontFamily: 'Noto Sans SC, system-ui, sans-serif',
    textFill: { type: 'solid', color: colorHex },
    align,
    fontWeight,
  };
}

function buildContactSheetSlide(
  sheetIdx: number,
  totalSheets: number,
  tileOffset: number,
  chunk: readonly ContactSheetItem[],
): FreeformSlide {
  const nodes: FreeformSceneNode[] = [];
  const slideId = `contact-sheet-${sheetIdx + 1}`;
  nodes.push(
    makeText(
      `${slideId}-title`,
      'sheet-title',
      OUTER_PAD,
      28,
      SHEET_WIDTH - OUTER_PAD * 2,
      44,
      `SeedStudio Audit Contact Sheet ${sheetIdx + 1}/${totalSheets} (${chunk.length} variants)`,
      28,
      '#0f172a',
    ),
  );

  const cellWidth = Math.floor(
    (SHEET_WIDTH - OUTER_PAD * 2 - TILE_GAP * (COLS - 1)) / COLS,
  );
  const gridHeight = SHEET_HEIGHT - OUTER_PAD * 2 - HEADER_HEIGHT;
  const cellHeight = Math.floor((gridHeight - TILE_GAP * (ROWS - 1)) / ROWS);

  chunk.forEach((item, localIdx) => {
    const col = localIdx % COLS;
    const row = Math.floor(localIdx / COLS);
    const x = OUTER_PAD + col * (cellWidth + TILE_GAP);
    const y = OUTER_PAD + HEADER_HEIGHT + row * (cellHeight + TILE_GAP);
    const globalNum = String(tileOffset + localIdx + 1).padStart(2, '0');
    const borderHex =
      item.p0Count > 0 ? '#dc2626' : item.p1Count > 0 ? '#d97706' : '#16a34a';
    const statusLabel =
      item.p0Count > 0 ? `P0:${item.p0Count}` : item.p1Count > 0 ? `P1:${item.p1Count}` : 'PASS';
    const prefix = `${slideId}-tile-${globalNum}`;

    nodes.push(
      makeShape(
        `${prefix}-card`,
        `card-${item.variantId}`,
        x,
        y,
        cellWidth,
        cellHeight,
        '#ffffff',
        borderHex,
        4,
        16,
      ),
    );

    const imgX = x + 12;
    const imgY = y + 52;
    const imgW = cellWidth - 24;
    const imgH = cellHeight - 104;
    const imageNode: FreeformImageElement = {
      id: `${prefix}-img`,
      name: `thumb-${item.variantId}`,
      locked: false,
      hidden: false,
      type: 'image',
      x: imgX,
      y: imgY,
      width: imgW,
      height: imgH,
      rotation: 0,
      scale: 1,
      src: toIframeSrc(item.imageSrc),
      alt: item.variantId,
      fit: 'contain',
      framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
      cornerRadius: 8,
    };
    nodes.push(imageNode);

    nodes.push(
      makeShape(`${prefix}-num-bg`, 'num-pill', x + 12, y + 12, 124, 32, '#0f172a', '#0f172a', 0, 8),
      makeText(
        `${prefix}-num`,
        'num-text',
        x + 16,
        y + 16,
        116,
        24,
        `#${globalNum} ${item.ratio}`,
        16,
        '#ffffff',
        'center',
      ),
      makeShape(
        `${prefix}-status-bg`,
        'status-pill',
        x + cellWidth - 108,
        y + 12,
        96,
        32,
        borderHex,
        borderHex,
        0,
        8,
      ),
      makeText(
        `${prefix}-status`,
        'status-text',
        x + cellWidth - 104,
        y + 16,
        88,
        24,
        statusLabel,
        16,
        '#ffffff',
        'center',
      ),
    );

    const footerRaw = item.label ?? `${item.variantId} · ${item.locale}`;
    const footerText = footerRaw.length > 26 ? `${footerRaw.slice(0, 25)}…` : footerRaw;
    nodes.push(
      makeText(
        `${prefix}-footer`,
        'footer-text',
        x + 12,
        y + cellHeight - 40,
        cellWidth - 24,
        28,
        footerText,
        18,
        '#334155',
        'left',
        'normal',
      ),
    );
  });

  return {
    id: slideId,
    name: `Contact Sheet ${sheetIdx + 1}`,
    width: SHEET_WIDTH,
    height: SHEET_HEIGHT,
    background: { type: 'solid', color: '#f1f5f9' },
    nodes,
  };
}

/**
 * Render 1-2 numbered, ID-badged multi-tile Contact Sheet PNG/JPEG images from
 * variant thumbnails via canvas-engine renderDocument().
 */
export async function generateContactSheets(
  input: GenerateContactSheetsInput,
): Promise<GenerateContactSheetsResult> {
  if (input.items.length === 0) {
    return { sheets: [], omittedCount: 0 };
  }
  const maxSheets = Math.min(2, Math.max(1, input.maxSheets ?? 2));
  const maxTilesPerSheet = Math.min(16, Math.max(1, input.maxTilesPerSheet ?? 16));
  const { selected, omittedCount } = selectSheetItems(
    input.items,
    maxSheets * maxTilesPerSheet,
  );

  const chunks: ContactSheetItem[][] = [];
  for (let i = 0; i < selected.length; i += maxTilesPerSheet) {
    chunks.push(selected.slice(i, i + maxTilesPerSheet));
  }

  let offset = 0;
  const slides: FreeformSlide[] = chunks.map((chunk, idx) => {
    const slide = buildContactSheetSlide(idx, chunks.length, offset, chunk);
    offset += chunk.length;
    return slide;
  });

  const firstSlide = slides[0];
  if (!firstSlide) {
    return { sheets: [], omittedCount };
  }

  const doc: FreeformDocument = {
    documentVersion: FREEFORM_DOCUMENT_VERSION,
    activeSlideId: firstSlide.id,
    slides,
  };

  const format = input.format ?? 'png';
  const rendered = await renderDocument(doc, {
    outputDir: input.outputDir,
    baseName: input.baseName ?? 'contact-sheet',
    format,
    scale: 1,
    ...(input.renderDistDir !== undefined ? { renderDistDir: input.renderDistDir } : {}),
  });

  if (!rendered.ok) {
    throw new Error(`Contact sheet rendering failed: ${rendered.error}`);
  }

  const mimeType: 'image/png' | 'image/jpeg' =
    format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const sheets: ContactSheetArtifact[] = rendered.files.map((file, idx) => ({
    index: idx + 1,
    path: file.path,
    mimeType,
    width: file.width,
    height: file.height,
    bytes: file.bytes,
    tileCount: chunks[idx]?.length ?? 0,
    variantIds: (chunks[idx] ?? []).map((item) => item.variantId),
  }));

  return { sheets, omittedCount };
}
