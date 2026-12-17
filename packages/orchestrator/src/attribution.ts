import type { StorageRepository, VariantRecord } from '@seedstudio/storage';
import {
  OrchestratorError,
  type AnalyzeAttributionInput,
  type AnalyzeAttributionResult,
  type AttributionFactorLiftDto,
  type AttributionVariantMetricsDto,
} from './types.js';

function parseCsvRows(rawCsv: string): string[][] {
  const text = rawCsv.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function normalizeHeader(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function parseNumericCell(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[$€¥£₩%,\s]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function findColumnIndex(headers: readonly string[], aliases: readonly string[]): number {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx >= 0) return idx;
  }
  return -1;
}

function matchVariantForIdentifier(
  rawIdentifier: string,
  variants: readonly VariantRecord[],
): VariantRecord | null {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  for (const variant of variants) {
    if (variant.id.toLowerCase() === lower || lower.includes(variant.id.toLowerCase())) {
      return variant;
    }
  }

  for (const variant of variants) {
    const ratioToken = variant.ratio.replace(':', 'x');
    if (
      lower.includes(variant.templateId.toLowerCase()) &&
      (lower.includes(variant.ratio.toLowerCase()) || lower.includes(ratioToken)) &&
      lower.includes(variant.locale.toLowerCase())
    ) {
      return variant;
    }
  }
  return null;
}

function roundMetric(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function computeCompositeScore(ctr: number, roas: number, conversions: number): number {
  return roundMetric(roas * 2.5 + ctr * 100 * 0.8 + Math.log1p(conversions) * 0.5, 4);
}

/** Parse Meta/TikTok/SeedStudio ad-performance CSV, aggregate factor lift, and recommend winner + lock factors. */
export function analyzeBatchAttributionCsv(
  repo: StorageRepository,
  input: AnalyzeAttributionInput,
): AnalyzeAttributionResult {
  const batch = repo.getBatch(input.batchId);
  if (!batch) {
    throw new OrchestratorError('NOT_FOUND', `Batch "${input.batchId}" not found`);
  }
  const rows = parseCsvRows(input.csvText);
  if (rows.length < 2) {
    throw new OrchestratorError(
      'INVALID_INPUT',
      'Attribution CSV must include a header row and at least one data row',
    );
  }
  const headerRow = rows[0] ?? [];
  const headers = headerRow.map(normalizeHeader);

  const idIdx = findColumnIndex(headers, [
    'variant_id',
    'variantid',
    'creative_name',
    'ad_name',
    'filename',
    'file_name',
    'creative',
    'ad',
    'name',
  ]);
  if (idIdx < 0) {
    throw new OrchestratorError(
      'INVALID_INPUT',
      'Attribution CSV requires a creative identifier column (e.g. variant_id, ad_name, creative_name, or filename)',
    );
  }

  const impressionsIdx = findColumnIndex(headers, ['impressions', 'impr', 'views']);
  const clicksIdx = findColumnIndex(headers, ['clicks', 'link_clicks', 'outbound_clicks']);
  const spendIdx = findColumnIndex(headers, ['spend', 'cost', 'amount_spent']);
  const conversionsIdx = findColumnIndex(headers, ['conversions', 'purchases', 'results', 'orders']);
  const revenueIdx = findColumnIndex(headers, ['revenue', 'purchase_value', 'conversion_value', 'sales']);
  const ctrIdx = findColumnIndex(headers, ['ctr', 'click_through_rate']);
  const roasIdx = findColumnIndex(headers, ['roas', 'return_on_ad_spend']);

  const batchVariants = repo.listVariants(batch.id);
  const aggByVariant = new Map<
    string,
    {
      variant: VariantRecord;
      impressions: number;
      clicks: number;
      spend: number;
      conversions: number;
      revenue: number;
      explicitCtrSum: number;
      explicitRoasSum: number;
      rowCount: number;
    }
  >();
  const unmatchedRows: string[] = [];
  let matchedRowCount = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const cols = rows[i] ?? [];
    const identifier = cols[idIdx] ?? '';
    if (!identifier) continue;
    const matched = matchVariantForIdentifier(identifier, batchVariants);
    if (!matched) {
      unmatchedRows.push(identifier);
      continue;
    }
    matchedRowCount += 1;

    const impressions = impressionsIdx >= 0 ? parseNumericCell(cols[impressionsIdx]) : 0;
    const clicks = clicksIdx >= 0 ? parseNumericCell(cols[clicksIdx]) : 0;
    const spend = spendIdx >= 0 ? parseNumericCell(cols[spendIdx]) : 0;
    const conversions = conversionsIdx >= 0 ? parseNumericCell(cols[conversionsIdx]) : 0;
    let revenue = revenueIdx >= 0 ? parseNumericCell(cols[revenueIdx]) : 0;
    const rawCtr = ctrIdx >= 0 ? parseNumericCell(cols[ctrIdx]) : 0;
    const rawRoas = roasIdx >= 0 ? parseNumericCell(cols[roasIdx]) : 0;
    const normalizedCtr = rawCtr > 1 ? rawCtr / 100 : rawCtr;
    if (revenue === 0 && rawRoas > 0 && spend > 0) {
      revenue = rawRoas * spend;
    }

    const existing = aggByVariant.get(matched.id) ?? {
      variant: matched,
      impressions: 0,
      clicks: 0,
      spend: 0,
      conversions: 0,
      revenue: 0,
      explicitCtrSum: 0,
      explicitRoasSum: 0,
      rowCount: 0,
    };
    existing.impressions += impressions;
    existing.clicks += clicks;
    existing.spend += spend;
    existing.conversions += conversions;
    existing.revenue += revenue;
    existing.explicitCtrSum += normalizedCtr;
    existing.explicitRoasSum += rawRoas;
    existing.rowCount += 1;
    aggByVariant.set(matched.id, existing);
  }

  const variants: AttributionVariantMetricsDto[] = [...aggByVariant.values()]
    .map((entry) => {
      const ctr =
        entry.impressions > 0
          ? entry.clicks / entry.impressions
          : entry.rowCount > 0
            ? entry.explicitCtrSum / entry.rowCount
            : 0;
      const roas =
        entry.spend > 0
          ? entry.revenue / entry.spend
          : entry.rowCount > 0
            ? entry.explicitRoasSum / entry.rowCount
            : 0;
      const cpa = entry.conversions > 0 && entry.spend > 0 ? entry.spend / entry.conversions : null;
      const hookAngle =
        typeof entry.variant.factorTags.hookAngle === 'string'
          ? entry.variant.factorTags.hookAngle
          : typeof entry.variant.factorTags.angle === 'string'
            ? entry.variant.factorTags.angle
            : null;
      const sceneAssetId =
        typeof entry.variant.factorTags.sceneAssetId === 'string'
          ? entry.variant.factorTags.sceneAssetId
          : null;
      return {
        variantId: entry.variant.id,
        templateId: entry.variant.templateId,
        ratio: entry.variant.ratio,
        locale: entry.variant.locale,
        hookAngle,
        sceneAssetId,
        impressions: Math.round(entry.impressions),
        clicks: Math.round(entry.clicks),
        spend: roundMetric(entry.spend, 2),
        conversions: Math.round(entry.conversions),
        revenue: roundMetric(entry.revenue, 2),
        ctr: roundMetric(ctr, 4),
        roas: roundMetric(roas, 2),
        cpa: cpa !== null ? roundMetric(cpa, 2) : null,
        score: computeCompositeScore(ctr, roas, entry.conversions),
      };
    })
    .sort((a, b) => b.score - a.score || b.roas - a.roas || b.ctr - a.ctr);

  type DimKey = AttributionFactorLiftDto['dimension'];
  const factorBuckets = new Map<
    string,
    {
      dimension: DimKey;
      value: string;
      variantCount: number;
      impressions: number;
      clicks: number;
      spend: number;
      revenue: number;
      ctrSum: number;
      roasSum: number;
      scoreSum: number;
    }
  >();

  const addFactor = (dimension: DimKey, value: string | null, item: AttributionVariantMetricsDto) => {
    if (!value) return;
    const key = `${dimension}::${value}`;
    const bucket = factorBuckets.get(key) ?? {
      dimension,
      value,
      variantCount: 0,
      impressions: 0,
      clicks: 0,
      spend: 0,
      revenue: 0,
      ctrSum: 0,
      roasSum: 0,
      scoreSum: 0,
    };
    bucket.variantCount += 1;
    bucket.impressions += item.impressions;
    bucket.clicks += item.clicks;
    bucket.spend += item.spend;
    bucket.revenue += item.revenue;
    bucket.ctrSum += item.ctr;
    bucket.roasSum += item.roas;
    bucket.scoreSum += item.score;
    factorBuckets.set(key, bucket);
  };

  for (const item of variants) {
    addFactor('templateId', item.templateId, item);
    addFactor('ratio', item.ratio, item);
    addFactor('locale', item.locale, item);
    addFactor('hookAngle', item.hookAngle, item);
    addFactor('sceneAssetId', item.sceneAssetId, item);
  }

  const factorLift: AttributionFactorLiftDto[] = [...factorBuckets.values()]
    .map((b) => ({
      dimension: b.dimension,
      value: b.value,
      variantCount: b.variantCount,
      impressions: b.impressions,
      clicks: b.clicks,
      spend: roundMetric(b.spend, 2),
      revenue: roundMetric(b.revenue, 2),
      avgCtr: roundMetric(b.ctrSum / b.variantCount, 4),
      avgRoas: roundMetric(b.roasSum / b.variantCount, 2),
      score: roundMetric(b.scoreSum / b.variantCount, 4),
    }))
    .sort((a, b) => b.score - a.score);

  const winner = variants[0] ?? null;
  const recommendedLockFactors: string[] = [];
  if (winner) {
    const distinctTemplates = new Set(variants.map((v) => v.templateId)).size;
    const distinctRatios = new Set(variants.map((v) => v.ratio)).size;
    if (distinctTemplates > 1) recommendedLockFactors.push('template');
    if (distinctRatios > 1) recommendedLockFactors.push('ratio');
    if (recommendedLockFactors.length === 0) recommendedLockFactors.push('template');
  }

  const summary = winner
    ? `Matched ${matchedRowCount} row(s) across ${variants.length} variant(s). Top winner: ${winner.variantId} (${winner.templateId} · ${winner.ratio}, CTR ${(winner.ctr * 100).toFixed(2)}%, ROAS ${winner.roas.toFixed(2)}x).`
    : `No rows matched variants in batch "${batch.id}" (${unmatchedRows.length} unmatched).`;

  return {
    batchId: batch.id,
    matchedRowCount,
    unmatchedRows,
    variants,
    factorLift,
    recommendedWinnerVariantId: winner?.variantId ?? null,
    recommendedLockFactors,
    summary,
  };
}
