import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { FREEFORM_DOCUMENT_VERSION } from '../../core/types'
import { checkDocument } from '../check'
import { closeSharedBrowser, importHtml, renderDocument } from '../renderer'

const tmpDirs: string[] = []

afterAll(async () => {
  await closeSharedBrowser()
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('Chromium M1 smoke test', () => {
  test('imports 9:16 HTML with data-slot attributes, renders PNG 1080x1920, and passes checkDocument', async () => {
    const html = `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { width: 1080px; height: 1920px; background: #141824; color: #f8fafc; font-family: system-ui, sans-serif; }
            .stage { width: 1080px; height: 1920px; padding: 96px 80px; display: flex; flex-direction: column; justify-content: space-between; }
            .hero-badge { display: inline-block; padding: 12px 24px; border-radius: 999px; background: #38bdf8; color: #0f172a; font-size: 28px; font-weight: 700; width: fit-content; }
            .headline { font-size: 92px; font-weight: 700; line-height: 1.15; color: #ffffff; }
            .cta { display: inline-block; padding: 28px 48px; border-radius: 20px; background: #f97316; color: #ffffff; font-size: 40px; font-weight: 700; width: fit-content; }
          </style>
        </head>
        <body>
          <div class="stage">
            <div class="hero-badge" data-slot="badge" data-slot-extras='{"role":"badge"}'>NEW</div>
            <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","maxChars":24,"required":true}' data-ratio-rule="only:9:16">SeedStudio Creative Engine</h1>
            <div class="cta" data-slot="cta" data-slot-extras='{"role":"cta","safeZone":"tiktok"}'>Shop Now</div>
          </div>
        </body>
      </html>`

    const imported = await importHtml(html, {
      width: 1080,
      height: 1920,
      ratio: '9:16',
    })
    expect(imported.ok).toBe(true)
    if (!imported.ok) throw new Error(imported.error)

    expect(imported.document.documentVersion).toBe(FREEFORM_DOCUMENT_VERSION)
    expect(imported.document.slides[0]?.width).toBe(1080)
    expect(imported.document.slides[0]?.height).toBe(1920)
    expect(imported.slotBindings.headline).toBeDefined()
    expect(imported.slotBindings.headline?.extras).toEqual({ role: 'headline', maxChars: 24, required: true })
    expect(imported.slotBindings.headline?.ratioRule).toBe('only:9:16')
    expect(imported.slotBindings.cta?.extras).toEqual({ role: 'cta', safeZone: 'tiktok' })

    const outDir = mkdtempSync(path.join(tmpdir(), 'seedstudio-smoke-'))
    tmpDirs.push(outDir)
    const rendered = await renderDocument(imported.document, {
      outputDir: outDir,
      format: 'png',
      scale: 1,
    })
    expect(rendered.ok).toBe(true)
    if (!rendered.ok) throw new Error(rendered.error)

    const file = rendered.files[0]
    expect(file).toBeDefined()
    expect(existsSync(file!.path)).toBe(true)
    expect(statSync(file!.path).size).toBeGreaterThan(0)
    expect(file!.width).toBe(1080)
    expect(file!.height).toBe(1920)

    const checked = await checkDocument(imported.document, {
      fix: true,
      auditContext: {
        templateNodeNames: [],
      },
    })
    expect(checked.ok).toBe(true)
    if (!checked.ok) throw new Error(checked.error)
    expect(checked.summary.slideCount).toBe(1)
  }, 60_000)

  test('emits an explicit HtmlImportNote warning when an inline data-slot span merges into paragraph text', async () => {
    const html = `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { width: 1080px; height: 1080px; background: #ffffff; color: #111827; font-family: system-ui, sans-serif; padding: 80px; }
            p { font-size: 40px; line-height: 1.4; }
          </style>
        </head>
        <body>
          <p>Save <strong>20%</strong> <span data-slot="inline-tag">TODAY</span> only</p>
        </body>
      </html>`

    const imported = await importHtml(html, {
      width: 1080,
      height: 1080,
      ratio: '1:1',
    })
    expect(imported.ok).toBe(true)
    if (!imported.ok) throw new Error(imported.error)

    expect(imported.slotBindings['inline-tag']).toBeUndefined()
    expect(imported.notes).toContainEqual(expect.objectContaining({
      page: 1,
      target: 'inline-tag',
      message: expect.stringContaining('inline-tag'),
    }))

    const firstChildInlineHtml = `<!doctype html>
      <html>
        <body style="width:1080px;height:1080px;background:#ffffff;font-family:sans-serif">
          <p style="font-size:32px;color:#111111">Save <span data-slot="inline_badge">25%</span> today</p>
        </body>
      </html>`
    const firstChildImported = await importHtml(firstChildInlineHtml, {
      width: 1080,
      height: 1080,
      ratio: '1:1',
    })
    expect(firstChildImported.ok).toBe(true)
    if (!firstChildImported.ok) throw new Error(firstChildImported.error)
    expect(firstChildImported.slotBindings.inline_badge).toBeUndefined()
    expect(firstChildImported.notes).toContainEqual(expect.objectContaining({
      page: 1,
      target: 'inline_badge',
      message: expect.stringContaining('inline_badge'),
    }))
  }, 60_000)
})
