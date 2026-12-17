import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { renderDistDirFrom, resolveRenderDistDir } from '../renderer'

describe('renderDistDir resolution', () => {
  test('locates packages/canvas-engine/dist-render/render.html from src or dist', () => {
    const resolved = resolveRenderDistDir()
    expect(existsSync(path.join(resolved, 'render.html'))).toBe(true)

    const fakeDist = path.join(path.dirname(resolved), 'dist', 'render-node')
    expect(renderDistDirFrom(fakeDist)).toBe(resolved)
  })

  test('honors explicit override and SEEDSTUDIO_RENDER_DIST_DIR', () => {
    const temp = mkdtempSync(path.join(tmpdir(), 'seedstudio-dist-'))
    writeFileSync(path.join(temp, 'render.html'), '<!doctype html>')

    expect(resolveRenderDistDir(temp)).toBe(temp)
    expect(resolveRenderDistDir(undefined, { SEEDSTUDIO_RENDER_DIST_DIR: temp })).toBe(temp)
  })

  test('throws a clear error when override directory lacks render.html', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'seedstudio-empty-'))
    expect(() => resolveRenderDistDir(empty)).toThrow(/render\.html/)
  })
})
