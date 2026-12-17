import type { FreeformTextElement } from '@seedstudio/canvas-engine';
import type { LocaleId, SlotOverflowPolicy } from './schemas/primitives.js';

export const DEFAULT_TEXT_FIT_PADDING = 8;
export const DEFAULT_TEXT_FIT_LINE_HEIGHT = 1.18;
export const DEFAULT_MIN_FIT_SCALE = 0.72;
export const DEFAULT_MIN_FONT_SIZE = 10;
const WIDTH_SAFETY = 1.06;
const WIDE_SLACK = 1.01;

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\uffe0-\uffe6\u3000-\u303f—…“”‘’]/;
const NARROW_LATIN = /^[iljftrI.,:;!|'’‘•·]$/;
const WIDE_LATIN = /^[mwMW@%&ŒÆ]$/;
const UNICODE_UPPER = /^\p{Lu}$/u;
const ASCII_DIGIT = /^[0-9]$/;
const HANGUL_CHAR = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;

const NO_LINE_START = /^[，。、；：！？）」』》〉,.;:!?)\]}%…—»›€]/;
const NO_LINE_END = /[（「『《〈([{“‘«‹¿¡]$/;
const LEADING_NO_LINE_START = /^[ \u00a0\u202f]*[，。、；：！？）」』》〉,.;:!?)\]}%…—»›€]/;
const TRAILING_NO_LINE_END = /[（「『《〈([{“‘«‹¿¡][ \u00a0\u202f]*$/;
const NBSP_CHAR = /[\u00a0\u202f]/;
const PAUSE = /[，、；：,;:]$/;
const STRONG_PAUSE = /[：；！？—｜:;!?|]$/;

const ZH_NO_DISPLAY_LINE_START = /^[的了着过地得们吗呢吧啊之]/;
const ZH_NO_DISPLAY_LINE_END = /(?:第|和|与|及|或|在|从|把|被|对|向|为|每|越|最|更)$/;
const ZH_SUFFIX = /^[者性化们庆节季日角师员家集线液界论感式型率度区馆店室站成]$/;
const ZH_MEASURE = /^[年月日天周次个条元岁位种步章期届号页本张名家只道句篇课]$/;
const ZH_COUNTED = /^(?:[第每]|[0-9一二三四五六七八九十百千万两几]+)$/;
const ZH_ALONE = /^[的了着过地得吗呢吧啊之和与及或在从把被对向为都也就才又再还很越更最不没]$/;
const HAN_CHAR = /^\p{Script=Han}$/u;
const JA_PARTICLE = /^[はがをにでともへのや]$/;

export interface FitTextInput {
  readonly text: string;
  readonly width: number;
  readonly height: number;
  readonly fontSize: number;
  readonly lineHeight?: number | undefined;
  readonly letterSpacing?: number | undefined;
  readonly fontWeight?: 'normal' | 'bold' | undefined;
  readonly vertical?: boolean | undefined;
  readonly locale: LocaleId;
  readonly minScale?: number | undefined;
  readonly minFontSize?: number | undefined;
  readonly padding?: number | undefined;
  readonly maxLines?: number | undefined;
  readonly overflow?: SlotOverflowPolicy | undefined;
  readonly balanceHeading?: boolean | undefined;
}

export interface FitTextResult {
  readonly fittedFontSize: number;
  readonly lines: readonly string[];
  readonly overflowChars: number;
  readonly dropped: readonly string[];
}

interface WrapToken {
  readonly text: string;
  readonly isSpace: boolean;
  readonly isSoftHyphen: boolean;
  readonly endsWithSoftHyphen: boolean;
}

/** Estimate advance width of one character in em units across Latin, accented, and CJK scripts. */
export function glyphEm(char: string): number {
  if (char === ' ' || char === '\u00a0') return 0.3;
  if (char === '\u202f') return 0.18;
  if (WIDE.test(char)) return 1.0;
  if (char === '1') return 0.5;
  if (NARROW_LATIN.test(char)) return 0.34;
  if (WIDE_LATIN.test(char)) return 0.88;
  if (char === 'ß') return 0.62;
  if (UNICODE_UPPER.test(char) || ASCII_DIGIT.test(char)) return 0.66;
  return 0.56;
}

/** Compute total width of a string in em units. */
export function emWidth(text: string): number {
  let sum = 0;
  for (const char of text) {
    sum += glyphEm(char);
  }
  return sum;
}

function splitLatinSegment(segment: string): WrapToken[] {
  const tokens: WrapToken[] = [];
  let buffer = '';
  const chars = [...segment];
  for (let index = 0; index < chars.length; index += 1) {
    const ch = chars[index];
    if (ch === undefined) continue;
    if (ch === '\u00ad') {
      if (buffer.length > 0) {
        tokens.push({
          text: buffer,
          isSpace: false,
          isSoftHyphen: true,
          endsWithSoftHyphen: true,
        });
        buffer = '';
      }
      continue;
    }
    buffer += ch;
    const prev = index > 0 ? chars[index - 1] : undefined;
    const next = chars[index + 1];
    const isBreakableHyphen =
      ch === '-' &&
      buffer.length > 1 &&
      prev !== '-' &&
      prev !== ' ' &&
      next !== undefined &&
      next !== '-' &&
      next !== ' ';
    const isBreakableSlash = ch === '/' && next !== undefined && next !== '/';
    if (isBreakableHyphen || isBreakableSlash) {
      tokens.push({
        text: buffer,
        isSpace: false,
        isSoftHyphen: false,
        endsWithSoftHyphen: false,
      });
      buffer = '';
    }
  }
  if (buffer.length > 0) {
    tokens.push({
      text: buffer,
      isSpace: false,
      isSoftHyphen: false,
      endsWithSoftHyphen: false,
    });
  }
  return tokens;
}

function splitFrenchAwareSpaces(paragraph: string): string[] {
  const chunks: string[] = [];
  let current = '';
  const chars = [...paragraph];
  for (let index = 0; index < chars.length; index += 1) {
    const ch = chars[index];
    if (ch === undefined) continue;
    if (ch === ' ') {
      const next = chars[index + 1];
      const prev = chars[index - 1];
      if (
        (next !== undefined && /^[:;!?€»›%]$/.test(next)) ||
        (prev !== undefined && /^[«‹]$/.test(prev))
      ) {
        current += ch;
        continue;
      }
      if (current.length > 0) {
        chunks.push(current);
        current = '';
      }
      chunks.push(' ');
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

/** Tokenize a single paragraph according to locale wrapping rules. */
export function tokenizeForLocale(paragraph: string, locale: LocaleId): string[] {
  if (paragraph.length === 0) return [];
  if (locale === 'ko') {
    const tokens: string[] = [];
    let word = '';
    for (const ch of paragraph) {
      if (ch === ' ') {
        if (word.length > 0) {
          tokens.push(word);
          word = '';
        }
        tokens.push(' ');
      } else if (WIDE.test(ch) && !HANGUL_CHAR.test(ch)) {
        if (word.length > 0) {
          tokens.push(word);
          word = '';
        }
        tokens.push(ch);
      } else {
        word += ch;
      }
    }
    if (word.length > 0) {
      tokens.push(word);
    }
    return tokens;
  }

  if (locale === 'zh' || locale === 'ja') {
    const tokens: string[] = [];
    let latinRun = '';
    for (const ch of paragraph) {
      if (WIDE.test(ch) || ch === ' ') {
        if (latinRun.length > 0) {
          tokens.push(...splitLatinSegment(latinRun).map((t) => t.text));
          latinRun = '';
        }
        tokens.push(ch);
      } else {
        latinRun += ch;
      }
    }
    if (latinRun.length > 0) {
      tokens.push(...splitLatinSegment(latinRun).map((t) => t.text));
    }
    return tokens;
  }

  const spaceParts =
    locale === 'fr'
      ? splitFrenchAwareSpaces(paragraph)
      : paragraph.split(/( )/).filter((part) => part.length > 0);
  const result: string[] = [];
  for (const part of spaceParts) {
    if (part === ' ') {
      result.push(' ');
    } else {
      for (const tok of splitLatinSegment(part)) {
        result.push(tok.endsWithSoftHyphen ? `${tok.text}\u00ad` : tok.text);
      }
    }
  }
  return result;
}

function measureTokenWidth(
  text: string,
  fontSize: number,
  spacing: number,
  weight: number,
  tight: boolean,
): number {
  let total = 0;
  for (const ch of text) {
    if (ch === '\u00ad') continue;
    const isWide = WIDE.test(ch);
    const factor = (tight && isWide ? WIDE_SLACK : weight) * (tight ? 1 : WIDTH_SAFETY);
    total += glyphEm(ch) * fontSize * factor + spacing;
  }
  return total;
}

function findSafePullBackIndex(chars: readonly string[]): number {
  let idx = chars.length - 1;
  while (idx > 0) {
    const pulled = chars[idx];
    const prev = chars[idx - 1];
    if (pulled === undefined || prev === undefined) break;
    const pulledCannotStart =
      NO_LINE_START.test(pulled) ||
      pulled === ' ' ||
      pulled === '\u00a0' ||
      pulled === '\u202f' ||
      pulled === '\u00ad';
    const prevCannotEnd =
      NO_LINE_END.test(prev) || prev === '\u00a0' || prev === '\u202f' || prev === '\u00ad';
    if (!pulledCannotStart && !prevCannotEnd) {
      return idx;
    }
    idx -= 1;
  }
  return 0;
}

function wrapParagraph(
  paragraph: string,
  available: number,
  fontSize: number,
  spacing: number,
  weight: number,
  locale: LocaleId,
  tight: boolean,
): { readonly lines: readonly string[]; readonly lineHorizontalOverflow: readonly number[] } {
  if (paragraph.length === 0) {
    return { lines: [''], lineHorizontalOverflow: [0] };
  }
  const rawTokens = tokenizeForLocale(paragraph, locale);
  const lines: string[] = [];
  const lineHorizontalOverflow: number[] = [];
  let current = '';
  let used = 0;
  let currentHorizontalOverflow = 0;

  const commitLine = (lineText: string) => {
    const rendered = lineText.replace(/\u00ad/g, '');
    lines.push(rendered);
    let measuredOverflow = 0;
    if (rendered.length > 0) {
      let acc = 0;
      const chars = [...rendered];
      for (let i = 0; i < chars.length; i += 1) {
        const ch = chars[i];
        if (ch === undefined) continue;
        acc += measureTokenWidth(ch, fontSize, spacing, weight, tight);
        if (acc > available + 1e-6) {
          measuredOverflow = chars.length - i;
          break;
        }
      }
    }
    lineHorizontalOverflow.push(Math.max(currentHorizontalOverflow, measuredOverflow));
    currentHorizontalOverflow = 0;
  };

  for (const rawToken of rawTokens) {
    const hasSoftHyphen = rawToken.endsWith('\u00ad');
    const cleanToken = hasSoftHyphen ? rawToken.slice(0, -1) : rawToken;
    const isSpace = cleanToken === ' ';
    const tokenWidth = measureTokenWidth(cleanToken, fontSize, spacing, weight, tight);
    const softHyphenWidth = hasSoftHyphen
      ? measureTokenWidth('-', fontSize, spacing, weight, tight)
      : 0;

    if (current.length === 0 && isSpace) {
      continue;
    }

    if (used + tokenWidth + softHyphenWidth <= available) {
      current += rawToken;
      used += tokenWidth;
      continue;
    }

    if (isSpace) {
      continue;
    }

    const tokenCannotStart =
      LEADING_NO_LINE_START.test(cleanToken) || NBSP_CHAR.test(cleanToken[0] ?? '');
    if (current.length > 0 && tokenCannotStart) {
      const currentChars = [...current];
      const splitIdx = findSafePullBackIndex(currentChars);
      if (splitIdx > 0) {
        const prefix = currentChars.slice(0, splitIdx).join('');
        const pulled = currentChars.slice(splitIdx).join('');
        commitLine(prefix.endsWith('\u00ad') ? `${prefix.slice(0, -1)}-` : prefix);
        current = `${pulled}${rawToken}`;
        used = measureTokenWidth(current, fontSize, spacing, weight, tight);
        continue;
      }
      current += rawToken;
      used += tokenWidth;
      continue;
    }

    if (current.length > 0) {
      if (current.endsWith('\u00ad')) {
        commitLine(`${current.slice(0, -1)}-`);
      } else {
        const currentChars = [...current];
        const lastCh = currentChars[currentChars.length - 1];
        const currentCannotEnd =
          TRAILING_NO_LINE_END.test(current) ||
          (lastCh !== undefined && NBSP_CHAR.test(lastCh));
        if (currentCannotEnd && currentChars.length > 1) {
          const splitIdx = findSafePullBackIndex(currentChars);
          if (splitIdx > 0) {
            const prefix = currentChars.slice(0, splitIdx).join('');
            const pulled = currentChars.slice(splitIdx).join('');
            commitLine(prefix.endsWith('\u00ad') ? `${prefix.slice(0, -1)}-` : prefix);
            current = `${pulled}${rawToken}`;
            used = measureTokenWidth(current, fontSize, spacing, weight, tight);
            continue;
          }
        }
        commitLine(current);
      }
      current = '';
      used = 0;
    }

    if (tokenWidth + softHyphenWidth <= available) {
      current = rawToken;
      used = tokenWidth;
      continue;
    }

    const cleanChars = [...cleanToken];
    for (let chIdx = 0; chIdx < cleanChars.length; chIdx += 1) {
      const ch = cleanChars[chIdx];
      if (ch === undefined) continue;
      const nextCh = cleanChars[chIdx + 1];
      const chWidth = measureTokenWidth(ch, fontSize, spacing, weight, tight);
      const charBindWithPrev =
        NO_LINE_START.test(ch) ||
        NBSP_CHAR.test(ch) ||
        (ch === ' ' && nextCh !== undefined && NO_LINE_START.test(nextCh));
      const currentChars = current.length > 0 ? [...current] : [];
      const prevChar = currentChars[currentChars.length - 1];
      const prev2Char = currentChars[currentChars.length - 2];
      const prevBindWithNext =
        prevChar !== undefined &&
        (NO_LINE_END.test(prevChar) ||
          NBSP_CHAR.test(prevChar) ||
          (prevChar === ' ' && prev2Char !== undefined && NO_LINE_END.test(prev2Char)));
      if (used + chWidth > available && current.length > 0) {
        if (charBindWithPrev || prevBindWithNext) {
          const splitIdx = findSafePullBackIndex(currentChars);
          if (splitIdx > 0) {
            const prefix = currentChars.slice(0, splitIdx).join('');
            const pulled = currentChars.slice(splitIdx).join('');
            commitLine(prefix);
            current = `${pulled}${ch}`;
            used = measureTokenWidth(current, fontSize, spacing, weight, tight);
            continue;
          }
          current += ch;
          used += chWidth;
          continue;
        }
        commitLine(current);
        current = '';
        used = 0;
      }
      if (chWidth > available && used === 0) {
        currentHorizontalOverflow += 1;
      }
      current += ch;
      used += chWidth;
    }
    if (hasSoftHyphen) {
      if (used + softHyphenWidth > available && current.length > 1) {
        const currentChars = [...current];
        const splitIdx = findSafePullBackIndex(currentChars);
        if (splitIdx > 0) {
          commitLine(currentChars.slice(0, splitIdx).join(''));
          current = `${currentChars.slice(splitIdx).join('')}\u00ad`;
          used = measureTokenWidth(current, fontSize, spacing, weight, tight);
          continue;
        }
      }
      current += '\u00ad';
    }
  }

  if (current.length > 0 || lines.length === 0) {
    commitLine(current);
  }

  return { lines, lineHorizontalOverflow };
}

function wrapTextAll(
  text: string,
  available: number,
  fontSize: number,
  spacing: number,
  weight: number,
  locale: LocaleId,
  tight: boolean,
): { readonly lines: readonly string[]; readonly lineHorizontalOverflow: readonly number[] } {
  const paragraphs = text.split('\n');
  const allLines: string[] = [];
  const allHorizontalOverflow: number[] = [];
  for (const paragraph of paragraphs) {
    const wrapped = wrapParagraph(paragraph, available, fontSize, spacing, weight, locale, tight);
    allLines.push(...wrapped.lines);
    allHorizontalOverflow.push(...wrapped.lineHorizontalOverflow);
  }
  return { lines: allLines, lineHorizontalOverflow: allHorizontalOverflow };
}

/** Segment display heading words according to locale rules (zh-only 2-char Han pairing). */
export function displayWords(text: string, locale: LocaleId): string[] {
  if (text.length === 0) return [];
  if (locale === 'zh') {
    const joined: string[] = [];
    for (const { segment } of new Intl.Segmenter('zh', { granularity: 'word' }).segment(text)) {
      const previous = joined[joined.length - 1];
      const isSuffix =
        previous !== undefined &&
        ZH_SUFFIX.test(segment) &&
        [...previous].length >= 2 &&
        [...previous].every((char) => HAN_CHAR.test(char));
      const isCounted =
        previous !== undefined && ZH_MEASURE.test(segment) && ZH_COUNTED.test(previous);
      if ((isSuffix || isCounted) && previous !== undefined) {
        joined[joined.length - 1] = previous + segment;
      } else {
        joined.push(segment);
      }
    }
    const words: string[] = [];
    let run: string[] = [];
    const flush = () => {
      for (let index = 0; index < run.length; index += 2) {
        words.push(run.slice(index, index + 2).join(''));
      }
      run = [];
    };
    for (const word of joined) {
      if (HAN_CHAR.test(word) && !ZH_ALONE.test(word)) {
        run.push(word);
      } else {
        flush();
        words.push(word);
      }
    }
    flush();
    return words;
  }

  if (locale === 'ja') {
    const joined: string[] = [];
    for (const { segment } of new Intl.Segmenter('ja', { granularity: 'word' }).segment(text)) {
      const previous = joined[joined.length - 1];
      if (previous !== undefined && JA_PARTICLE.test(segment)) {
        joined[joined.length - 1] = previous + segment;
      } else {
        joined.push(segment);
      }
    }
    return joined;
  }

  return tokenizeForLocale(text, locale);
}

function breaksWellForLocale(parts: readonly string[], locale: LocaleId): boolean {
  const validOuter = parts.every(
    (part, index) =>
      (index === 0 || !LEADING_NO_LINE_START.test(part)) &&
      (index === parts.length - 1 || !TRAILING_NO_LINE_END.test(part)),
  );
  if (!validOuter) return false;
  if (locale !== 'zh') return true;
  return parts.every(
    (part, index) =>
      (index === 0 || !ZH_NO_DISPLAY_LINE_START.test(part)) &&
      (index === parts.length - 1 || !ZH_NO_DISPLAY_LINE_END.test(part)) &&
      (parts.length === 1 || !HAN_CHAR.test(part)),
  );
}

function formatBalancedSlice(
  words: readonly string[],
  start: number,
  end: number,
  isLastLine: boolean,
): string {
  const joined = words.slice(start, end).join('').trim();
  if (!isLastLine && joined.endsWith('\u00ad')) {
    return `${joined.slice(0, -1).replace(/\u00ad/g, '')}-`;
  }
  return joined.replace(/\u00ad/g, '');
}

function balanceDisplayLines(
  text: string,
  available: number,
  fontSize: number,
  spacing: number,
  weight: number,
  locale: LocaleId,
  targetLines: number,
): readonly string[] | null {
  if (text.includes('\n') || targetLines < 2) return null;
  const words = displayWords(text, locale);
  if (words.length < targetLines) return null;

  const n = words.length;
  const lineWidth = (start: number, end: number): number => {
    const formatted = formatBalancedSlice(words, start, end, end === n);
    return measureTokenWidth(formatted, fontSize, spacing, weight, true);
  };

  const dp: number[][] = Array.from({ length: targetLines + 1 }, () =>
    Array.from({ length: n + 1 }, () => Infinity),
  );
  const prevCut: number[][] = Array.from({ length: targetLines + 1 }, () =>
    Array.from({ length: n + 1 }, () => -1),
  );
  const firstRow = dp[0];
  if (firstRow) firstRow[0] = 0;

  for (let lineIdx = 1; lineIdx <= targetLines; lineIdx += 1) {
    const currRow = dp[lineIdx];
    const prevRow = dp[lineIdx - 1];
    const cutRow = prevCut[lineIdx];
    if (!currRow || !prevRow || !cutRow) continue;
    for (let end = lineIdx; end <= n; end += 1) {
      for (let start = lineIdx - 1; start < end; start += 1) {
        const prevCost = prevRow[start];
        if (prevCost === undefined || !Number.isFinite(prevCost)) continue;
        const rawSlice = words.slice(start, end).join('').trim();
        if (rawSlice.length === 0) continue;
        if (start > 0 && LEADING_NO_LINE_START.test(rawSlice)) continue;
        if (end < n && TRAILING_NO_LINE_END.test(rawSlice)) continue;
        const w = lineWidth(start, end);
        if (w > available) continue;
        const slackRatio = Math.max(0, (available - w) / available);
        let penalty = slackRatio * slackRatio;
        if (end < n) {
          if (STRONG_PAUSE.test(rawSlice)) penalty -= 0.15;
          else if (PAUSE.test(rawSlice)) penalty -= 0.08;
        }
        const total = prevCost + penalty;
        const existing = currRow[end] ?? Infinity;
        if (total < existing) {
          currRow[end] = total;
          cutRow[end] = start;
        }
      }
    }
  }

  const finalRow = dp[targetLines];
  if (!finalRow || !Number.isFinite(finalRow[n])) return null;

  const segments: string[] = [];
  let cursor = n;
  for (let lineIdx = targetLines; lineIdx >= 1; lineIdx -= 1) {
    const start = prevCut[lineIdx]?.[cursor] ?? -1;
    if (start < 0) return null;
    segments.unshift(formatBalancedSlice(words, start, cursor, cursor === n));
    cursor = start;
  }

  if (!breaksWellForLocale(segments, locale)) {
    return null;
  }
  return segments;
}

function countCodePoints(text: string): number {
  let count = 0;
  for (const _char of text) {
    count += 1;
  }
  return count;
}

/**
 * Fit text cleanly within the target box across 7 supported locales without silent truncation.
 * Returns fitted font size, line array, overflow character count, and any explicitly truncated segments.
 */
export function fitText(input: FitTextInput): FitTextResult {
  const padding =
    typeof input.padding === 'number' && Number.isFinite(input.padding) && input.padding >= 0
      ? input.padding
      : DEFAULT_TEXT_FIT_PADDING;
  const lineHeight =
    typeof input.lineHeight === 'number' &&
    Number.isFinite(input.lineHeight) &&
    input.lineHeight > 0
      ? input.lineHeight
      : DEFAULT_TEXT_FIT_LINE_HEIGHT;
  const spacing =
    typeof input.letterSpacing === 'number' && Number.isFinite(input.letterSpacing)
      ? input.letterSpacing
      : 0;
  const weight = input.fontWeight === 'bold' ? 1.04 : 1;
  const minScale =
    typeof input.minScale === 'number' && Number.isFinite(input.minScale) && input.minScale > 0
      ? Math.min(1, Math.max(0.1, input.minScale))
      : DEFAULT_MIN_FIT_SCALE;
  const minFontSize =
    typeof input.minFontSize === 'number' &&
    Number.isFinite(input.minFontSize) &&
    input.minFontSize >= 1
      ? input.minFontSize
      : DEFAULT_MIN_FONT_SIZE;
  const fontSize =
    typeof input.fontSize === 'number' && Number.isFinite(input.fontSize) && input.fontSize > 0
      ? input.fontSize
      : minFontSize;
  const maxLines =
    typeof input.maxLines === 'number' && Number.isFinite(input.maxLines) && input.maxLines >= 1
      ? Math.floor(input.maxLines)
      : undefined;
  const overflow: SlotOverflowPolicy =
    input.overflow === 'shrink' || input.overflow === 'truncate' || input.overflow === 'spill'
      ? input.overflow
      : 'shrink';
  const boxWidth =
    typeof input.width === 'number' && Number.isFinite(input.width) && input.width > 0
      ? input.width
      : 1;
  const boxHeight =
    typeof input.height === 'number' && Number.isFinite(input.height) && input.height > 0
      ? input.height
      : 1;

  const along = Math.max(1, (input.vertical ? boxHeight : boxWidth) - padding * 2);
  const across = Math.max(1, (input.vertical ? boxWidth : boxHeight) - padding * 2);
  const startSize = Math.max(minFontSize, Math.floor(fontSize));
  const floorSize = Math.max(minFontSize, Math.floor(fontSize * minScale));

  if (input.text.length === 0) {
    return {
      fittedFontSize: startSize,
      lines: [],
      overflowChars: 0,
      dropped: [],
    };
  }

  const computeAtSize = (size: number, tight: boolean) => {
    const wrapped = wrapTextAll(input.text, along, size, spacing, weight, input.locale, tight);
    const maxByHeight = Math.max(1, Math.floor((across + 0.5) / (size * lineHeight)));
    const fitLimit = maxLines !== undefined ? Math.min(maxLines, maxByHeight) : maxByHeight;
    const totalHorizontalOverflow = wrapped.lineHorizontalOverflow.reduce(
      (sum, count) => sum + count,
      0,
    );
    return {
      lines: wrapped.lines,
      lineHorizontalOverflow: wrapped.lineHorizontalOverflow,
      horizontalOverflowChars: totalHorizontalOverflow,
      fitLimit,
      fits: wrapped.lines.length <= fitLimit && totalHorizontalOverflow === 0,
    };
  };

  let chosenSize = floorSize;
  let chosen = computeAtSize(floorSize, false);
  for (let size = startSize; size >= floorSize; size -= 1) {
    const attempt = computeAtSize(size, false);
    if (attempt.fits) {
      chosenSize = size;
      chosen = attempt;
      break;
    }
  }

  let finalLines = chosen.lines;
  if (
    input.balanceHeading &&
    !input.vertical &&
    chosen.fits &&
    finalLines.length >= 2 &&
    finalLines.length <= 4
  ) {
    const balanced = balanceDisplayLines(
      input.text,
      along,
      chosenSize,
      spacing,
      weight,
      input.locale,
      finalLines.length,
    );
    if (balanced !== null && balanced.length <= chosen.fitLimit) {
      finalLines = balanced;
    }
  }

  if (finalLines.length <= chosen.fitLimit && chosen.horizontalOverflowChars === 0) {
    return {
      fittedFontSize: chosenSize,
      lines: finalLines,
      overflowChars: 0,
      dropped: [],
    };
  }

  const keptHorizontalOverflow = chosen.lineHorizontalOverflow
    .slice(0, chosen.fitLimit)
    .reduce((sum, count) => sum + count, 0);

  if (overflow === 'truncate' && finalLines.length > chosen.fitLimit) {
    const kept = finalLines.slice(0, chosen.fitLimit);
    const dropped = finalLines.slice(chosen.fitLimit);
    const droppedChars = dropped.reduce((sum, line) => sum + countCodePoints(line), 0);
    return {
      fittedFontSize: chosenSize,
      lines: kept,
      overflowChars: droppedChars + keptHorizontalOverflow,
      dropped,
    };
  }

  const excessLines = finalLines.slice(chosen.fitLimit);
  const excessChars = excessLines.reduce((sum, line) => sum + countCodePoints(line), 0);
  return {
    fittedFontSize: chosenSize,
    lines: finalLines,
    overflowChars: excessChars + keptHorizontalOverflow,
    dropped: [],
  };
}

/** Convenience wrapper fitting text for a FreeformTextElement box. */
export function fitTextNode(
  node: FreeformTextElement,
  text: string,
  locale: LocaleId,
  options: {
    readonly minScale?: number | undefined;
    readonly maxLines?: number | undefined;
    readonly overflow?: SlotOverflowPolicy | undefined;
    readonly balanceHeading?: boolean | undefined;
  } = {},
): FitTextResult {
  return fitText({
    text,
    width: node.width,
    height: node.height,
    fontSize: node.fontSize,
    ...(node.lineHeight !== undefined ? { lineHeight: node.lineHeight } : {}),
    ...(node.letterSpacing !== undefined ? { letterSpacing: node.letterSpacing } : {}),
    fontWeight: node.fontWeight,
    ...(node.vertical !== undefined ? { vertical: node.vertical } : {}),
    locale,
    ...(options.minScale !== undefined ? { minScale: options.minScale } : {}),
    ...(options.maxLines !== undefined ? { maxLines: options.maxLines } : {}),
    ...(options.overflow !== undefined ? { overflow: options.overflow } : {}),
    ...(options.balanceHeading !== undefined ? { balanceHeading: options.balanceHeading } : {}),
  });
}
