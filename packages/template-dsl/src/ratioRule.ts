import { RATIO_IDS, type RatioId } from './schemas/primitives.js';

export const RATIO_TOKEN_RE = /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/;

export function escapeHtmlAttr(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Strip HTML comments and style/script blocks in one pass so comment markers inside CSS/JS never swallow tags. */
export function stripHtmlCommentsAndNonContentTags(html: string): string {
  return html.replace(
    /<!--[\s\S]*?-->|<(style|script)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1>/gi,
    '',
  );
}

/** Read an attribute from a raw HTML tag attribute string via sequential tokenization. */
export function readHtmlAttr(attrs: string, name: string): string | undefined {
  const target = name.toLowerCase();
  const tokenRe = /\s*([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (;;) {
    const match = tokenRe.exec(attrs);
    if (!match) break;
    if (match[1]?.toLowerCase() === target) {
      return match[2] ?? match[3] ?? match[4] ?? '';
    }
  }
  return undefined;
}

/** Normalize case and whitespace/pipe delimiters in a data-ratio-rule attribute value. */
export function normalizeRatioRuleValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return trimmed;
  const prefixMatch = /^(only:|hide:|exclude:)(.*)$/i.exec(trimmed);
  const prefix = prefixMatch?.[1]?.toLowerCase() ?? '';
  const body = prefixMatch?.[2] ?? trimmed;
  const tokens = body
    .split(/[\s,|]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return tokens.length > 0 ? `${prefix}${tokens.join(',')}` : trimmed;
}

function normalizeTagRatioRuleAttr(tagSource: string): string {
  const openMatch = /^<([a-zA-Z0-9:-]+)\b/.exec(tagSource);
  if (!openMatch) return tagSource;
  const tokenRe = /\s*([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  tokenRe.lastIndex = openMatch[0].length;
  let result = tagSource.slice(0, openMatch[0].length);
  let cursor = openMatch[0].length;
  for (;;) {
    const match = tokenRe.exec(tagSource);
    if (!match) break;
    if (match[1]?.toLowerCase() === 'data-ratio-rule') {
      const rawVal = match[2] ?? match[3] ?? match[4];
      if (rawVal !== undefined) {
        const leadingWsLen = match[0].length - match[0].trimStart().length;
        const ws = match[0].slice(0, leadingWsLen);
        const normalized = normalizeRatioRuleValue(rawVal);
        result += tagSource.slice(cursor, match.index) + `${ws}data-ratio-rule="${escapeHtmlAttr(normalized)}"`;
        cursor = match.index + match[0].length;
      }
    }
  }
  result += tagSource.slice(cursor);
  return result;
}

/** Normalize all data-ratio-rule attributes in an HTML string before Chromium import. */
export function normalizeRatioRuleAttributes(html: string): string {
  return html.replace(
    /<!--[\s\S]*?-->|(<(style|script)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\2>)|(<[a-zA-Z0-9:-]+\b(?:[^>"']|"[^"]*"|'[^']*')*>)/gi,
    (full, nonContentBlock: string | undefined, _tagName: string | undefined, openTag: string | undefined) => {
      if (nonContentBlock || !openTag) return full;
      return normalizeTagRatioRuleAttr(openTag);
    },
  );
}

/** Determine whether an element with a given data-ratio-rule is hidden at the target ratio. */
export function isHiddenForRatioRule(rule: string | undefined, ratio: RatioId): boolean {
  if (!rule) return false;
  const trimmed = rule.trim().toLowerCase();
  if (trimmed.length === 0) return false;
  let mode: 'only' | 'hide' = 'only';
  let body = trimmed;
  if (trimmed.startsWith('only:')) {
    mode = 'only';
    body = trimmed.slice(5);
  } else if (trimmed.startsWith('hide:')) {
    mode = 'hide';
    body = trimmed.slice(5);
  } else if (trimmed.startsWith('exclude:')) {
    mode = 'hide';
    body = trimmed.slice(8);
  } else if (trimmed.includes(':')) {
    const firstToken = trimmed.split(/[\s,|]+/)[0]?.trim() ?? '';
    if (!RATIO_TOKEN_RE.test(firstToken)) {
      return false;
    }
  }
  const ratios = body
    .split(/[\s,|]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (ratios.length === 0) return false;
  if (ratios.some((item) => !RATIO_TOKEN_RE.test(item))) return false;
  const matched = ratios.includes(ratio.toLowerCase());
  return mode === 'only' ? !matched : matched;
}

/** Resolve the subset of supported ratios implied by a slot's declared ratio rules. */
export function resolveSupportedRatiosFromRules(
  rules: readonly (string | null)[] | undefined,
): RatioId[] | undefined {
  if (!rules || rules.length === 0) return undefined;
  const visible = RATIO_IDS.filter((ratio) =>
    rules.some((rule) => rule === null || !isHiddenForRatioRule(rule, ratio)),
  );
  if (visible.length > 0 && visible.length < RATIO_IDS.length) {
    return [...visible];
  }
  return undefined;
}

/** Extract all declared data-ratio-rule lists keyed by data-slot id, ignoring comments/style/script. */
export function extractDeclaredSlotRatioRules(
  html: string,
): Map<string, readonly (string | null)[]> {
  const map = new Map<string, Array<string | null>>();
  if (!html) return map;
  const cleaned = stripHtmlCommentsAndNonContentTags(html);
  const tagRe = /<([a-zA-Z0-9:-]+)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  for (;;) {
    const match = tagRe.exec(cleaned);
    if (!match) break;
    const attrs = match[2] ?? '';
    const slotId = readHtmlAttr(attrs, 'data-slot')?.trim();
    if (!slotId) continue;
    const rawRule = readHtmlAttr(attrs, 'data-ratio-rule')?.trim();
    const rules = map.get(slotId) ?? [];
    rules.push(rawRule && rawRule.length > 0 ? rawRule : null);
    map.set(slotId, rules);
  }
  return map;
}
