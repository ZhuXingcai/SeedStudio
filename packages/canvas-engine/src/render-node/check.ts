import { reduceFreeformDocument } from '../core/document'
import { layoutIssues, type LayoutIssue, type LayoutIssueKind } from '../core/layoutIssues'
import type { FontFallback, TemplateAuditContext } from '../core/renderTypes'
import { normalizeFreeformDocument } from '../core/sceneDocument'
import type { FreeformDocument } from '../core/types'
import { inspectLayout } from './renderer'

export interface CheckSuccess {
  ok: true
  issues: LayoutIssue[]
  summary: {
    slideCount: number
    issueCount: number
    byKind: Partial<Record<LayoutIssueKind, number>>
  }
  document?: FreeformDocument | undefined
  fixed?: Array<{ page: number; slideId: string; node: string | null; fontSize: number }> | undefined
  snapped?: Array<{ page: number; slideId: string; node: string | null; axis: 'x' | 'y'; from: number; to: number }> | undefined
  fonts?: FontFallback | undefined
}

export type CheckResult = CheckSuccess | { ok: false; error: string }

function summarize(document: FreeformDocument, issues: LayoutIssue[]): CheckSuccess['summary'] {
  const byKind: Partial<Record<LayoutIssueKind, number>> = {}
  for (const issue of issues) byKind[issue.kind] = (byKind[issue.kind] ?? 0) + 1
  return { slideCount: document.slides.length, issueCount: issues.length, byKind }
}

export interface CheckDocumentOptions {
  fix?: boolean | undefined
  auditContext?: TemplateAuditContext | undefined
  renderDistDir?: string | undefined
}

export async function checkDocument(value: unknown, options: CheckDocumentOptions = {}): Promise<CheckResult> {
  const document = normalizeFreeformDocument(value)
  if (!document) return { ok: false, error: '文档未通过自由画布文档校验，先用 validate_document 看原因。' }
  try {
    const inspected = await inspectLayout(
      document,
      options.renderDistDir ? { renderDistDir: options.renderDistDir } : {},
    )
    const issues = layoutIssues(document, inspected.slides, options.auditContext)
    const fonts = inspected.fonts ? { fonts: inspected.fonts } : {}
    if (!options.fix) return { ok: true, issues, summary: summarize(document, issues), ...fonts }

    let fixedDocument = document
    const fixed: NonNullable<CheckSuccess['fixed']> = []
    const snapped: NonNullable<CheckSuccess['snapped']> = []
    for (const issue of issues) {
      if (issue.kind === 'text-overflow' && issue.fitFontSize && issue.path) {
        const next = reduceFreeformDocument(fixedDocument, {
          type: 'node/update-style',
          slideId: issue.slideId,
          updates: [{ path: issue.path, patch: { fontSize: issue.fitFontSize } }],
        })
        if (next === fixedDocument) continue
        fixedDocument = next
        fixed.push({ page: issue.page, slideId: issue.slideId, node: issue.node, fontSize: issue.fitFontSize })
        continue
      }
      if (issue.kind === 'misalignment' && issue.alignment) {
        for (const move of issue.alignment.moves) {
          const patch = issue.alignment.axis === 'x' ? { x: move.to } : { y: move.to }
          const next = reduceFreeformDocument(fixedDocument, {
            type: 'node/update-geometry',
            slideId: issue.slideId,
            updates: [{ path: move.path, patch }],
          })
          if (next === fixedDocument) continue
          fixedDocument = next
          snapped.push({
            page: issue.page,
            slideId: issue.slideId,
            node: move.nodeId,
            axis: issue.alignment.axis,
            from: Math.round(move.from),
            to: Math.round(move.to),
          })
        }
      }
    }
    if (fixed.length === 0 && snapped.length === 0) {
      return { ok: true, issues, summary: summarize(document, issues), document, fixed, snapped, ...fonts }
    }
    const again = await inspectLayout(
      fixedDocument,
      options.renderDistDir ? { renderDistDir: options.renderDistDir } : {},
    )
    const remaining = layoutIssues(fixedDocument, again.slides, options.auditContext)
    return {
      ok: true,
      issues: remaining,
      summary: summarize(fixedDocument, remaining),
      document: fixedDocument,
      fixed,
      ...(snapped.length > 0 ? { snapped } : {}),
      ...(again.fonts ? { fonts: again.fonts } : {}),
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
