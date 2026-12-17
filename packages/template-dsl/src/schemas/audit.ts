import { LAYOUT_ISSUE_KINDS } from '@seedstudio/canvas-engine';
import { z } from 'zod';

export const AUDIT_SEVERITIES = ['P0', 'P1', 'P2'] as const;
export const AuditSeveritySchema = z.enum(AUDIT_SEVERITIES);
export type AuditSeverity = z.infer<typeof AuditSeveritySchema>;

export const CREATIVE_AUDIT_CUSTOM_RULE_IDS = [
  'safe-area-violation',
  'currency-locale-mismatch',
  'forbidden-word',
  'missing-disclaimer',
  'hero-ratio-violation',
  'missing-slot-image',
  'ad-policy-risk',
] as const;
export type CreativeAuditCustomRuleId = (typeof CREATIVE_AUDIT_CUSTOM_RULE_IDS)[number];

export const CREATIVE_AUDIT_RULE_IDS = [
  ...LAYOUT_ISSUE_KINDS,
  ...CREATIVE_AUDIT_CUSTOM_RULE_IDS,
] as const;
export const CreativeAuditRuleIdSchema = z.enum(CREATIVE_AUDIT_RULE_IDS);
export type CreativeAuditRuleId = z.infer<typeof CreativeAuditRuleIdSchema>;

export const DroppedContentSourceSchema = z.enum([
  'text-fit',
  'html-import',
  'table-cell',
  'ratio-rule',
]);
export type DroppedContentSource = z.infer<typeof DroppedContentSourceSchema>;

export const DroppedContentItemSchema = z.object({
  slotId: z.string().min(1),
  source: DroppedContentSourceSchema,
  originalLength: z.number().int().nonnegative(),
  keptLength: z.number().int().nonnegative(),
  droppedText: z.string(),
  reason: z.string().min(1),
});
export type DroppedContentItem = z.infer<typeof DroppedContentItemSchema>;

export const AuditIssueSchema = z.object({
  ruleId: CreativeAuditRuleIdSchema,
  severity: AuditSeveritySchema,
  page: z.number().int().positive(),
  slideId: z.string(),
  nodeId: z.string().nullable(),
  nodeName: z.string().nullable(),
  slotId: z.string().nullable(),
  message: z.string().min(1),
  autoFixed: z.boolean().default(false),
});
export type AuditIssue = z.infer<typeof AuditIssueSchema>;

export const FontFallbackSchema = z.object({
  families: z.array(z.string()),
  note: z.string(),
});
export type AuditFontFallback = z.infer<typeof FontFallbackSchema>;

export const AuditReportSchema = z.object({
  passedP0: z.boolean(),
  p0Count: z.number().int().nonnegative(),
  p1Count: z.number().int().nonnegative(),
  p2Count: z.number().int().nonnegative(),
  issues: z.array(AuditIssueSchema),
  dropped: z.array(DroppedContentItemSchema),
  fontsFallback: FontFallbackSchema.nullable(),
  autoFixedCount: z.number().int().nonnegative(),
  summary: z.string(),
  auditedAt: z.string(),
});
export type AuditReport = z.infer<typeof AuditReportSchema>;
