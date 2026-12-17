import { existsSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, describe, expect, test } from 'vitest'
import { FREEFORM_DOCUMENT_VERSION, type FreeformDocument } from '../../core/types'

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function packageRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
}

async function launchTestBrowser(): Promise<Browser> {
  const chromePath = process.env.SEEDSTUDIO_CHROME_PATH?.trim() || process.env.DINGCARD_CHROME_PATH?.trim()
  const args =
    process.env.SEEDSTUDIO_IMAGE === '1' || process.env.DINGCARD_IMAGE === '1'
      ? ['--no-sandbox', '--disable-dev-shm-usage']
      : []
  if (chromePath) {
    try {
      return await chromium.launch({ executablePath: chromePath, headless: true, args })
    } catch {
      // Fallback to system Chrome or bundled Chromium
    }
  }
  try {
    return await chromium.launch({ channel: 'chrome', headless: true, args })
  } catch {
    return await chromium.launch({ headless: true, args })
  }
}

async function startHarnessServer(pkgRoot: string, doc: FreeformDocument): Promise<{
  url: string
  close: () => Promise<void>
}> {
  const distUiJs = path.join(pkgRoot, 'dist/ui/index.js')
  const distUiCss = path.join(pkgRoot, 'dist/ui/styles.css')
  if (!existsSync(distUiJs) || !existsSync(distUiCss)) {
    throw new Error('Missing dist/ui/index.js or dist/ui/styles.css; build @seedstudio/canvas-engine first.')
  }

  const entrySource = `
    import { createElement } from 'react';
    import { createRoot } from 'react-dom/client';
    import { SingleImageCanvasEditor } from './dist/ui/index.js';

    const doc = ${JSON.stringify(doc)};
    const rootEl = document.getElementById('app');
    createRoot(rootEl).render(
      createElement(SingleImageCanvasEditor, {
        initialDocument: doc,
        onSave: () => undefined,
      })
    );
  `

  const bundled = await esbuild.build({
    stdin: {
      contents: entrySource,
      resolveDir: pkgRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
  })

  const jsCode = bundled.outputFiles[0]?.text ?? ''
  const cssCode = readFileSync(distUiCss, 'utf8')
  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="/styles.css" />
    <style>
      html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
      #app { width: 1280px; height: 800px; display: flex; flex-direction: column; }
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script src="/app.js"></script>
  </body>
</html>`

  const server: Server = createServer((req, res) => {
    if (req.url === '/styles.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' })
      res.end(cssCode)
      return
    }
    if (req.url === '/app.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' })
      res.end(jsCode)
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(html)
  })

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind local test server')
  }

  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()))
      }),
  }
}

let browser: Browser | null = null
let closeServer: (() => Promise<void>) | null = null

afterAll(async () => {
  await browser?.close()
  browser = null
  await closeServer?.()
  closeServer = null
})

describe('SingleImageCanvasEditor Chromium layout & ResizeObserver stability', () => {
  test('mounts 1080x1080 canvas in 1280x800 viewport without shrink loop and docks right panel beside stage', async () => {
    const doc: FreeformDocument = {
      documentVersion: FREEFORM_DOCUMENT_VERSION,
      activeSlideId: 'slide-1',
      slides: [
        {
          id: 'slide-1',
          name: 'Square Test',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'normal-img',
              name: 'Hero Photo',
              locked: false,
              hidden: false,
              type: 'image',
              x: 100,
              y: 120,
              width: 300,
              height: 240,
              rotation: 0,
              scale: 1,
              src: SAMPLE_PNG_DATA_URL,
              alt: 'hero',
              fit: 'cover',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
            {
              id: 'flipped-img',
              name: 'Flipped Photo',
              locked: false,
              hidden: false,
              type: 'image',
              x: 560,
              y: 120,
              width: 300,
              height: 240,
              rotation: 0,
              scale: 1,
              src: SAMPLE_PNG_DATA_URL,
              alt: 'flipped',
              fit: 'cover',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
              flipX: true,
            },
          ],
        },
      ],
    }

    const harness = await startHarnessServer(packageRoot(), doc)
    closeServer = harness.close
    browser = await launchTestBrowser()

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await context.newPage()
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.goto(harness.url, { waitUntil: 'networkidle' })
    const artboard = page.locator('[data-testid="freeform-canvas"]')
    const stageColumn = page.locator('.freeform-stage-column')
    const rightPanel = page.locator('.freeform-right-panel')
    const zoomControl = page.locator('.freeform-zoom')

    await artboard.waitFor({ state: 'visible' })
    await rightPanel.waitFor({ state: 'visible' })

    const initialArtboardBox = await artboard.boundingBox()
    expect(initialArtboardBox).not.toBeNull()

    await page.waitForTimeout(1000)

    const settledArtboardBox = await artboard.boundingBox()
    const stageColumnBox = await stageColumn.boundingBox()
    const rightPanelBox = await rightPanel.boundingBox()
    const zoomBox = await zoomControl.boundingBox()

    expect(settledArtboardBox).not.toBeNull()
    expect(stageColumnBox).not.toBeNull()
    expect(rightPanelBox).not.toBeNull()
    expect(zoomBox).not.toBeNull()

    // Artboard must stabilize > 400px (near fit-to-viewport ~500-700px) and never collapse to 120x120px
    expect(settledArtboardBox!.width).toBeGreaterThan(400)
    expect(settledArtboardBox!.height).toBeGreaterThan(400)
    expect(Math.abs(settledArtboardBox!.width - settledArtboardBox!.height)).toBeLessThanOrEqual(2)
    expect(Math.abs(settledArtboardBox!.width - initialArtboardBox!.width)).toBeLessThanOrEqual(4)

    // Right panel must dock to the right of stage column, not stack underneath
    expect(rightPanelBox!.x).toBeGreaterThanOrEqual(stageColumnBox!.x + stageColumnBox!.width - 1)
    expect(Math.abs(rightPanelBox!.y - stageColumnBox!.y)).toBeLessThanOrEqual(2)
    expect(rightPanelBox!.width).toBeGreaterThanOrEqual(240)
    expect(rightPanelBox!.height).toBeGreaterThanOrEqual(600)

    // Zoom control floats inside the bottom-right corner of stage column
    expect(zoomBox!.x + zoomBox!.width).toBeLessThanOrEqual(stageColumnBox!.x + stageColumnBox!.width + 1)
    expect(zoomBox!.y).toBeGreaterThanOrEqual(stageColumnBox!.y + stageColumnBox!.height - 80)

    // Normal image opens crop overlay on dblclick without handle interception; Escape closes it
    const normalImg = page.locator('[data-scene-node-id="normal-img"]')
    await normalImg.dblclick()
    await page.locator('.freeform-image-crop-overlay').waitFor({ state: 'visible' })
    await page.keyboard.press('Escape')
    await page.locator('.freeform-image-crop-overlay').waitFor({ state: 'hidden' })

    // Flipped image dblclick executes without pointer interception and does not open crop overlay
    const flippedImg = page.locator('[data-scene-node-id="flipped-img"]')
    await flippedImg.dblclick()
    expect(await page.locator('.freeform-image-crop-overlay').count()).toBe(0)

    expect(pageErrors).toEqual([])
    await context.close()
  }, 60_000)
})
