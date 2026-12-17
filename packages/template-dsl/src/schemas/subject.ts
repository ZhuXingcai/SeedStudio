import { z } from 'zod';
import { LocaleIdSchema } from './primitives.js';

export const CutoutAlphaBoundsSchema = z.object({
  x: z.number().nonnegative(),
  y: z.number().nonnegative(),
  width: z.number().positive(),
  height: z.number().positive(),
});
export type CutoutAlphaBounds = z.infer<typeof CutoutAlphaBoundsSchema>;

export const CutoutBoundsSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
  alphaBounds: CutoutAlphaBoundsSchema,
});
export type CutoutBounds = z.infer<typeof CutoutBoundsSchema>;

export const SubjectSchema = z
  .object({
    id: z.string().min(1),
    brandId: z.string().nullable().optional(),
    title: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    category: z.string().min(1).optional(),
    sku: z.string().nullable().optional(),
    sourceUrl: z.string().nullable().optional(),
    locale: LocaleIdSchema.nullable().optional(),
    priceInfo: z.record(z.string(), z.unknown()).nullable().optional(),
    claims: z.array(z.string()).optional(),
    rawAssetId: z.string().min(1).optional(),
    rawAssetIds: z.array(z.string().min(1)).optional(),
    cutoutAssetId: z.string().optional(),
    cutoutAssetIds: z.array(z.string().min(1)).optional(),
    cutoutBounds: CutoutBoundsSchema.optional(),
    productFacts: z.record(z.string(), z.string()).optional(),
    sellingPoints: z.array(z.string()).optional(),
    disclaimer: z.string().optional(),
    createdAt: z.union([z.string(), z.number().int().nonnegative()]),
    updatedAt: z.union([z.string(), z.number().int().nonnegative()]),
  })
  .superRefine((val, ctx) => {
    const hasTitle = (val.title?.trim().length ?? 0) > 0 || (val.name?.trim().length ?? 0) > 0;
    if (!hasTitle) {
      ctx.addIssue({
        code: 'custom',
        path: ['title'],
        message: 'Subject requires either title or name',
      });
    }
    const hasRaw =
      (val.rawAssetId?.trim().length ?? 0) > 0 || (val.rawAssetIds?.length ?? 0) > 0;
    if (!hasRaw) {
      ctx.addIssue({
        code: 'custom',
        path: ['rawAssetIds'],
        message: 'Subject requires rawAssetId or non-empty rawAssetIds',
      });
    }
  });
export type Subject = z.infer<typeof SubjectSchema>;

/** Resolve canonical subject title across storage SubjectRecord (`title`) and DSL (`name`). */
export function resolveSubjectTitle(subject: Subject): string {
  return subject.title ?? subject.name ?? '';
}

/** Resolve all raw asset IDs across storage (`rawAssetIds`) and DSL (`rawAssetId`). */
export function resolveSubjectRawAssetIds(subject: Subject): string[] {
  if (subject.rawAssetIds && subject.rawAssetIds.length > 0) {
    return [...subject.rawAssetIds];
  }
  return subject.rawAssetId ? [subject.rawAssetId] : [];
}

/** Resolve primary cutout asset ID across storage (`cutoutAssetIds`) and DSL (`cutoutAssetId`). */
export function resolveSubjectCutoutAssetId(subject: Subject | undefined): string | undefined {
  if (!subject) return undefined;
  return subject.cutoutAssetId ?? subject.cutoutAssetIds?.[0];
}
