import type { FreeformDocument } from '@seedstudio/canvas-engine';
import {
  checkDocument,
  type FontFallback,
  type LayoutIssue,
  type SlotBindingMap,
} from '@seedstudio/canvas-engine/render-node';
import {
  buildTemplateAuditContext,
  type AuditIssue,
  type AuditReport,
  type BrandKit,
  type DroppedContentItem,
  type LocaleId,
  type RatioId,
  type SafeZoneId,
  type Subject,
  type TemplateBlueprint,
} from '@seedstudio/template-dsl';
import { evaluateMarketingRules } from './marketingRules.js';
import { classifyRuleSeverity } from './rules.js';

export interface AuditCreativeInput {
  readonly documentV44: FreeformDocument;
  readonly blueprint: TemplateBlueprint;
  readonly brandKit: BrandKit;
  readonly locale: LocaleId;
  readonly ratio: RatioId;
  readonly safeZone?: SafeZoneId | undefined;
  readonly subject?: Subject | undefined;
  readonly slotBindings?: SlotBindingMap | undefined;
  readonly slots?: Readonly<Record<string, string>> | undefined;
  readonly dropped?: readonly DroppedContentItem[] | undefined;
  readonly fontsFallback?: FontFallback | null | undefined;
  readonly fix?: boolean | undefined;
  readonly renderDistDir?: string | undefined;
}

export interface AuditCreativeResult {
  readonly issues: AuditIssue[];
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
  readonly fontsFallback: FontFallback | null;
  readonly autoFixedDoc: FreeformDocument;
  readonly summary: string;
  readonly report: AuditReport;
}

function mergeFontFallbacks(
  first?: FontFallback | null,
  second?: FontFallback | null,
): FontFallback | null {
  if (!first && !second) return null;
  const families = new Set<string>([
    ...(first?.families ?? []),
    ...(second?.families ?? []),
  ]);
  const notes = [
    ...new Set(
      [first?.note, second?.note].filter((note): note is string => Boolean(note && note.trim())),
    ),
  ];
  return {
    families: [...families].sort(),
    note: notes.join(' | '),
  };
}

function mapLayoutIssueToAuditIssue(
  issue: LayoutIssue,
  blueprint: TemplateBlueprint,
  slotBindings?: SlotBindingMap,
): AuditIssue {
  let matchedSlotId: string | null = null;
  let slotRole: (typeof blueprint.slots)[number]['role'] | undefined;
  let required = false;

  if (slotBindings && issue.nodeId) {
    for (const [slotId, entry] of Object.entries(slotBindings)) {
      if (entry.nodeIds.includes(issue.nodeId)) {
        matchedSlotId = slotId;
        const bpSlot = blueprint.slots.find((s) => s.id === slotId);
        slotRole = entry.extras?.role ?? bpSlot?.role;
        required =
          entry.extras?.required !== undefined
            ? entry.extras.required === true
            : bpSlot?.required === true;
        break;
      }
    }
  }

  if (matchedSlotId === null && issue.node) {
    const slotDef = blueprint.slots.find((s) => s.id === issue.node);
    if (slotDef) {
      matchedSlotId = slotDef.id;
      slotRole = slotDef.role;
      required = slotDef.required;
    }
  }

  return {
    ruleId: issue.kind,
    severity: classifyRuleSeverity(issue.kind, {
      ...(slotRole !== undefined ? { slotRole } : {}),
      required,
      strictHeroRatio: blueprint.strictHeroRatio,
    }),
    page: issue.page,
    slideId: issue.slideId,
    nodeId: issue.nodeId,
    nodeName: issue.node,
    slotId: matchedSlotId,
    message: issue.message,
    autoFixed: false,
  };
}

/**
 * Audit a compiled v44 FreeformDocument by running canvas-engine's 22-item checkDocument
 * (with autoFix enabled by default) plus all 6 SeedStudio marketing/compliance rules.
 */
export async function auditCreative(input: AuditCreativeInput): Promise<AuditCreativeResult> {
  const safeZone: SafeZoneId = input.safeZone ?? input.blueprint.safeZoneDefault ?? 'none';
  const auditContext = buildTemplateAuditContext(
    input.blueprint,
    input.slotBindings,
    input.brandKit,
    input.documentV44,
    input.slots,
  );

  const checkResult = await checkDocument(input.documentV44, {
    fix: input.fix ?? true,
    auditContext,
    ...(input.renderDistDir !== undefined ? { renderDistDir: input.renderDistDir } : {}),
  });

  if (!checkResult.ok) {
    throw new Error(`checkDocument failed during auditCreative: ${checkResult.error}`);
  }

  const autoFixedDoc = checkResult.document ?? input.documentV44;
  const engineIssues = checkResult.issues.map((issue) =>
    mapLayoutIssueToAuditIssue(issue, input.blueprint, input.slotBindings),
  );

  const marketingIssues = evaluateMarketingRules({
    documentV44: autoFixedDoc,
    blueprint: input.blueprint,
    brandKit: input.brandKit,
    locale: input.locale,
    ratio: input.ratio,
    safeZone,
    ...(input.subject !== undefined ? { subject: input.subject } : {}),
    ...(input.slotBindings !== undefined ? { slotBindings: input.slotBindings } : {}),
  });

  const issues = [...engineIssues, ...marketingIssues];
  const p0Count = issues.filter((issue) => issue.severity === 'P0').length;
  const p1Count = issues.filter((issue) => issue.severity === 'P1').length;
  const p2Count = issues.filter((issue) => issue.severity === 'P2').length;
  const autoFixedCount =
    (checkResult.fixed?.length ?? 0) + (checkResult.snapped?.length ?? 0);
  const dropped = [...(input.dropped ?? [])];
  const fontsFallback = mergeFontFallbacks(
    input.fontsFallback ?? null,
    checkResult.fonts ?? null,
  );

  const summaryParts = [
    `P0:${p0Count}`,
    `P1:${p1Count}`,
    `P2:${p2Count}`,
    `fixed:${autoFixedCount}`,
    `dropped:${dropped.length}`,
  ];
  if (dropped.length > 0) {
    summaryParts.push(
      `droppedSlots:[${dropped.map((d) => `${d.slotId}(${d.source})`).join(',')}]`,
    );
  }
  if (fontsFallback) {
    summaryParts.push(`fontsFallback:[${fontsFallback.families.join(',')}]`);
  }
  const summary = summaryParts.join(' | ');

  const report: AuditReport = {
    passedP0: p0Count === 0,
    p0Count,
    p1Count,
    p2Count,
    issues,
    dropped,
    fontsFallback,
    autoFixedCount,
    summary,
    auditedAt: new Date().toISOString(),
  };

  return {
    issues,
    p0Count,
    p1Count,
    p2Count,
    fontsFallback,
    autoFixedDoc,
    summary,
    report,
  };
}
