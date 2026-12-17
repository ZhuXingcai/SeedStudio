import { z } from 'zod';
import {
  LocaleIdSchema,
  RatioIdSchema,
  SafeZoneIdSchema,
  SlotOverflowPolicySchema,
  SlotRoleSchema,
} from './primitives.js';

export const SlotExtrasSchema = z
  .object({
    role: SlotRoleSchema.optional(),
    required: z.boolean().optional(),
    maxChars: z.number().int().positive().optional(),
    maxLines: z.number().int().positive().optional(),
    minFontScale: z.number().min(0.3).max(1).optional(),
    overflow: SlotOverflowPolicySchema.optional(),
    preserveCutout: z.boolean().optional(),
    contactShadow: z.boolean().optional(),
    safeZone: SafeZoneIdSchema.optional(),
    minCoverageRatio: z.number().min(0.1).max(1).optional(),
    locale: LocaleIdSchema.optional(),
  })
  .catchall(z.unknown());
export type SlotExtrasInput = z.infer<typeof SlotExtrasSchema>;

export const SLOT_KINDS = ['text', 'image', 'table', 'badge', 'group'] as const;
export const SlotKindSchema = z.enum(SLOT_KINDS);
export type SlotKind = z.infer<typeof SlotKindSchema>;

export const SlotSchema = z.object({
  id: z.string().min(1),
  kind: SlotKindSchema,
  role: SlotRoleSchema,
  required: z.boolean().default(false),
  sampleText: z.string().optional(),
  placeholderMarkers: z.array(z.string().min(1)).optional(),
  defaultValue: z.string().optional(),
  description: z.string().max(120).optional(),
  extras: SlotExtrasSchema.optional(),
  supportedRatios: z.array(RatioIdSchema).min(1).optional(),
});
export type SlotDefinition = z.infer<typeof SlotSchema>;

export const TEMPLATE_MODES = ['matrix', 'series', 'both'] as const;
export const TemplateModeSchema = z.enum(TEMPLATE_MODES);
export type TemplateMode = z.infer<typeof TemplateModeSchema>;

export const SERIES_ROLES = [
  'clean-hero',
  'lifestyle-banner',
  'spec-table',
  'how-to-steps',
  'whats-in-box',
  'trust-guarantee',
] as const;
export const SeriesRoleSchema = z.enum(SERIES_ROLES);
export type SeriesRole = z.infer<typeof SeriesRoleSchema>;

export const TemplateBlueprintSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mode: TemplateModeSchema,
  category: z.string().min(1),
  description: z.string().max(240),
  styles: z.array(z.string()).default([]),
  supportedRatios: z.array(RatioIdSchema).min(1),
  seriesRole: SeriesRoleSchema.optional(),
  html: z.string().min(1),
  slots: z.array(SlotSchema).min(1),
  safeZoneDefault: SafeZoneIdSchema.default('none'),
  requiredDisclaimer: z.string().min(1).optional(),
  strictHeroRatio: z.boolean().default(false),
  approvedColourPairs: z.array(z.tuple([z.string(), z.string()])).default([]),
  decorationNames: z.array(z.string()).default([]),
  templateNodeNames: z.array(z.string()).default([]),
  source: z.enum(['builtin', 'custom']).default('custom'),
  archived: z.boolean().default(false),
  version: z.number().int().positive().default(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TemplateBlueprint = z.infer<typeof TemplateBlueprintSchema>;

export const TemplateSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mode: TemplateModeSchema,
  category: z.string().min(1),
  description: z.string().max(240),
  styles: z.array(z.string()),
  supportedRatios: z.array(RatioIdSchema).min(1),
  seriesRole: SeriesRoleSchema.optional(),
  slotIds: z.array(z.string()),
  archived: z.boolean(),
});
export type TemplateSummary = z.infer<typeof TemplateSummarySchema>;

/** Project a full TemplateBlueprint into a compact summary card for MCP list responses. */
export function toTemplateSummaryCard(blueprint: TemplateBlueprint): TemplateSummary {
  return {
    id: blueprint.id,
    name: blueprint.name,
    mode: blueprint.mode,
    category: blueprint.category,
    description: blueprint.description,
    styles: blueprint.styles,
    supportedRatios: blueprint.supportedRatios,
    ...(blueprint.seriesRole !== undefined ? { seriesRole: blueprint.seriesRole } : {}),
    slotIds: blueprint.slots.map((slot) => slot.id),
    archived: blueprint.archived,
  };
}
