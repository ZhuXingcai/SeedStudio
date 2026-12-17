import { describe, expect, test, vi } from 'vitest'
import {
  browserConfigKey,
  browserIdleMs,
  browserMaxContexts,
  BrowserPool,
  DEFAULT_BROWSER_IDLE_MS,
  DEFAULT_MAX_CONTEXTS,
  MAX_CONTEXTS,
  MIN_CONTEXTS,
  type BrowserLike,
  type SystemMetrics,
} from '../browserPool'

interface FakeBrowser extends BrowserLike {
  id: number
  closed: boolean
  disconnect(): void
}

function makeFakeLauncher() {
  let nextId = 1
  const created: FakeBrowser[] = []
  const launch = vi.fn(async (): Promise<FakeBrowser> => {
    let connected = true
    const listeners: Array<() => void> = []
    const browser: FakeBrowser = {
      id: nextId++,
      closed: false,
      isConnected: () => connected,
      close: vi.fn(async () => {
        if (!connected) return
        connected = false
        browser.closed = true
        for (const listener of [...listeners]) listener()
      }),
      on: (_event, listener) => {
        listeners.push(listener)
      },
      disconnect: () => {
        connected = false
        for (const listener of [...listeners]) listener()
      },
    }
    created.push(browser)
    return browser
  })
  return { launch, created }
}

const healthyMetrics = (): SystemMetrics => ({
  cpuUsageRatio: 0.15,
  usedMemRatio: 0.4,
  totalMemBytes: 8 * 1024 * 1024 * 1024,
  freeMemBytes: 4 * 1024 * 1024 * 1024,
  loadAvg1m: 0.5,
  platform: 'linux',
})

describe('browser pool settings', () => {
  test('reads SEEDSTUDIO_BROWSER_IDLE_MS and falls back on missing or invalid values', () => {
    expect(browserIdleMs({})).toBe(DEFAULT_BROWSER_IDLE_MS)
    expect(browserIdleMs({ SEEDSTUDIO_BROWSER_IDLE_MS: '0' })).toBe(0)
    expect(browserIdleMs({ SEEDSTUDIO_BROWSER_IDLE_MS: '15000' })).toBe(15_000)
    expect(browserIdleMs({ SEEDSTUDIO_BROWSER_IDLE_MS: '-5' })).toBe(DEFAULT_BROWSER_IDLE_MS)
    expect(browserIdleMs({ SEEDSTUDIO_BROWSER_IDLE_MS: 'abc' })).toBe(DEFAULT_BROWSER_IDLE_MS)
  })

  test('clamps SEEDSTUDIO_MAX_CONTEXTS between 2 and 4', () => {
    expect(browserMaxContexts({})).toBe(DEFAULT_MAX_CONTEXTS)
    expect(browserMaxContexts({ SEEDSTUDIO_MAX_CONTEXTS: '1' })).toBe(MIN_CONTEXTS)
    expect(browserMaxContexts({ SEEDSTUDIO_MAX_CONTEXTS: '3' })).toBe(3)
    expect(browserMaxContexts({ SEEDSTUDIO_MAX_CONTEXTS: '10' })).toBe(MAX_CONTEXTS)
    expect(browserMaxContexts({ SEEDSTUDIO_MAX_CONTEXTS: 'invalid' })).toBe(DEFAULT_MAX_CONTEXTS)
  })

  test('tracks chrome path and container mode in the config key', () => {
    expect(browserConfigKey({})).not.toBe(browserConfigKey({ SEEDSTUDIO_CHROME_PATH: '/usr/bin/chromium' }))
    expect(browserConfigKey({})).not.toBe(browserConfigKey({ SEEDSTUDIO_IMAGE: '1' }))
    expect(browserConfigKey({ SEEDSTUDIO_CHROME_PATH: '  ' })).toBe(browserConfigKey({}))
  })
})

describe('BrowserPool', () => {
  test('reuses one browser across consecutive calls and closes on explicit close()', async () => {
    const { launch, created } = makeFakeLauncher()
    const pool = new BrowserPool(launch, {
      idleMs: () => 60_000,
      configKey: () => 'default',
      sampleMetrics: healthyMetrics,
    })

    const first = await pool.withBrowser(async (b) => b.id)
    const second = await pool.withBrowser(async (b) => b.id)
    expect(first).toBe(1)
    expect(second).toBe(1)
    expect(launch).toHaveBeenCalledTimes(1)
    expect(pool.hasBrowser()).toBe(true)

    await pool.close()
    expect(created[0]?.closed).toBe(true)
    expect(pool.hasBrowser()).toBe(false)
  })

  test('shares a single launch when two calls start concurrently', async () => {
    let releaseLaunch!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseLaunch = resolve
    })
    const { launch } = makeFakeLauncher()
    const slowLaunch = vi.fn(async () => {
      await gate
      return launch()
    })
    const pool = new BrowserPool(slowLaunch, {
      idleMs: () => 60_000,
      configKey: () => 'default',
      sampleMetrics: healthyMetrics,
    })

    const p1 = pool.withBrowser(async (b) => b.id)
    const p2 = pool.withBrowser(async (b) => b.id)
    releaseLaunch()
    const [id1, id2] = await Promise.all([p1, p2])

    expect(id1).toBe(1)
    expect(id2).toBe(1)
    expect(slowLaunch).toHaveBeenCalledTimes(1)
    await pool.close()
  })

  test('caps concurrent contexts via FIFO semaphore within 2..4', async () => {
    const { launch } = makeFakeLauncher()
    const pool = new BrowserPool(launch, {
      idleMs: () => 60_000,
      configKey: () => 'default',
      maxContexts: 2,
      sampleMetrics: healthyMetrics,
    })
    expect(pool.concurrencyLimit).toBe(2)

    let active = 0
    let maxObserved = 0
    const order: number[] = []
    const gates: Array<() => void> = []

    const runTask = (id: number) =>
      pool.withBrowser(async () => {
        active += 1
        maxObserved = Math.max(maxObserved, active)
        order.push(id)
        await new Promise<void>((resolve) => {
          gates.push(resolve)
        })
        active -= 1
        return id
      })

    const tasks = [runTask(1), runTask(2), runTask(3), runTask(4)]
    await new Promise((r) => globalThis.setTimeout(r, 20))
    expect(order).toEqual([1, 2])
    expect(maxObserved).toBe(2)

    gates.shift()?.()
    await new Promise((r) => globalThis.setTimeout(r, 20))
    expect(order).toEqual([1, 2, 3])
    expect(maxObserved).toBe(2)

    gates.shift()?.()
    await new Promise((r) => globalThis.setTimeout(r, 20))
    expect(order).toEqual([1, 2, 3, 4])
    expect(maxObserved).toBe(2)

    while (gates.length > 0) gates.shift()?.()
    expect(await Promise.all(tasks)).toEqual([1, 2, 3, 4])
    await pool.close()
  })

  test('pauses when CPU or memory load guard trips and resumes once healthy', async () => {
    const { launch } = makeFakeLauncher()
    let calls = 0
    const pool = new BrowserPool(launch, {
      idleMs: () => 60_000,
      configKey: () => 'default',
      loadPollMs: 5,
      loadWaitTimeoutMs: 500,
      sampleMetrics: () => {
        calls += 1
        return calls < 3
          ? { cpuUsageRatio: 0.99, usedMemRatio: 0.5, totalMemBytes: 4e9, freeMemBytes: 2e9, loadAvg1m: 0.5, platform: 'linux' }
          : healthyMetrics()
      },
    })

    const id = await pool.withBrowser(async (b) => b.id)
    expect(id).toBe(1)
    expect(calls).toBeGreaterThanOrEqual(3)
    await pool.close()
  })

  test('closes immediately after each call when idleMs is 0', async () => {
    const { launch, created } = makeFakeLauncher()
    const pool = new BrowserPool(launch, {
      idleMs: () => 0,
      configKey: () => 'default',
      sampleMetrics: healthyMetrics,
    })

    const first = await pool.withBrowser(async (b) => b.id)
    expect(created[0]?.closed).toBe(true)
    expect(pool.hasBrowser()).toBe(false)

    const second = await pool.withBrowser(async (b) => b.id)
    expect(first).toBe(1)
    expect(second).toBe(2)
    expect(created[1]?.closed).toBe(true)
    expect(launch).toHaveBeenCalledTimes(2)
  })

  test('closes after the idle timeout and relaunches cleanly on the next call', async () => {
    vi.useFakeTimers()
    try {
      const { launch, created } = makeFakeLauncher()
      const pool = new BrowserPool(launch, {
        idleMs: () => 500,
        configKey: () => 'default',
        sampleMetrics: healthyMetrics,
      })

      await pool.withBrowser(async (b) => b.id)
      expect(created[0]?.closed).toBe(false)

      await vi.advanceTimersByTimeAsync(499)
      expect(created[0]?.closed).toBe(false)

      await vi.advanceTimersByTimeAsync(2)
      expect(created[0]?.closed).toBe(true)
      expect(pool.hasBrowser()).toBe(false)

      const next = await pool.withBrowser(async (b) => b.id)
      expect(next).toBe(2)
      expect(launch).toHaveBeenCalledTimes(2)
      await pool.close()
    } finally {
      vi.useRealTimers()
    }
  })

  test('recovers automatically when the pooled browser disconnects unexpectedly', async () => {
    const { launch, created } = makeFakeLauncher()
    const pool = new BrowserPool(launch, {
      idleMs: () => 60_000,
      configKey: () => 'default',
      sampleMetrics: healthyMetrics,
    })

    const first = await pool.withBrowser(async (b) => b.id)
    expect(first).toBe(1)

    created[0]?.disconnect()
    expect(pool.hasBrowser()).toBe(false)

    const second = await pool.withBrowser(async (b) => b.id)
    expect(second).toBe(2)
    expect(launch).toHaveBeenCalledTimes(2)
    await pool.close()
  })

  test('replaces the browser when launch config changes', async () => {
    let key = 'chrome-a'
    const { launch, created } = makeFakeLauncher()
    const pool = new BrowserPool(launch, {
      idleMs: () => 60_000,
      configKey: () => key,
      sampleMetrics: healthyMetrics,
    })

    const first = await pool.withBrowser(async (b) => b.id)
    expect(first).toBe(1)

    key = 'chrome-b'
    const second = await pool.withBrowser(async (b) => b.id)
    expect(second).toBe(2)
    expect(created[0]?.closed).toBe(true)
    expect(launch).toHaveBeenCalledTimes(2)
    await pool.close()
  })

  test('keeps the pool usable after a failing work callback', async () => {
    const { launch } = makeFakeLauncher()
    const pool = new BrowserPool(launch, {
      idleMs: () => 60_000,
      configKey: () => 'default',
      sampleMetrics: healthyMetrics,
    })

    await expect(pool.withBrowser(async () => { throw new Error('boom') })).rejects.toThrow('boom')
    const id = await pool.withBrowser(async (b) => b.id)
    expect(id).toBe(1)
    expect(launch).toHaveBeenCalledTimes(1)
    await pool.close()
  })

  test('transfers slot ownership directly to queued waiters without microtask over-admission', async () => {
    const { launch } = makeFakeLauncher()
    const pool = new BrowserPool(launch, {
      idleMs: () => 60_000,
      configKey: () => 'default',
      maxContexts: 3,
      sampleMetrics: healthyMetrics,
    })

    let active = 0
    let peakActive = 0
    let peakSlots = 0
    const started: string[] = []
    const gates = new Map<string, () => void>()

    const run = (label: string) =>
      pool.withBrowser(async () => {
        active += 1
        peakActive = Math.max(peakActive, active)
        peakSlots = Math.max(peakSlots, pool.activeSlotCount())
        started.push(label)
        await new Promise<void>((resolve) => {
          gates.set(label, resolve)
        })
        active -= 1
        return label
      })

    const p1 = run('p1')
    const p2 = run('p2')
    const p3 = run('p3')
    await new Promise((r) => globalThis.setTimeout(r, 15))
    expect(started).toEqual(['p1', 'p2', 'p3'])
    expect(pool.activeSlotCount()).toBe(3)

    const pWaiter = run('waiter')
    expect(pool.activeSlotCount()).toBe(3)

    let pIntruderMicrotask!: Promise<string>

    gates.get('p1')?.()
    const pIntruderSameTick = run('intruder-same-tick')
    peakSlots = Math.max(peakSlots, pool.activeSlotCount())

    await Promise.resolve().then(() => {
      peakSlots = Math.max(peakSlots, pool.activeSlotCount())
      pIntruderMicrotask = run('intruder-microtask')
      peakSlots = Math.max(peakSlots, pool.activeSlotCount())
    })

    await p1
    await new Promise((r) => globalThis.setTimeout(r, 15))
    expect(peakActive).toBeLessThanOrEqual(3)
    expect(peakSlots).toBeLessThanOrEqual(3)
    expect(started).toEqual(['p1', 'p2', 'p3', 'waiter'])

    gates.get('p2')?.()
    gates.get('p3')?.()
    gates.get('waiter')?.()
    await new Promise((r) => globalThis.setTimeout(r, 15))
    gates.get('intruder-same-tick')?.()
    gates.get('intruder-microtask')?.()

    expect(await Promise.all([p2, p3, pWaiter, pIntruderSameTick, pIntruderMicrotask])).toEqual([
      'p2',
      'p3',
      'waiter',
      'intruder-same-tick',
      'intruder-microtask',
    ])
    expect(peakActive).toBeLessThanOrEqual(3)
    expect(peakSlots).toBeLessThanOrEqual(3)
    expect(pool.activeSlotCount()).toBe(0)
    await pool.close()
  })

  test('waitForHealthyLoad polls with refd timers and rejects cleanly on sustained overload', async () => {
    const { launch } = makeFakeLauncher()
    let metricCalls = 0
    const pool = new BrowserPool(launch, {
      idleMs: () => 60_000,
      configKey: () => 'default',
      loadPollMs: 10,
      loadWaitTimeoutMs: 35,
      sampleMetrics: () => {
        metricCalls += 1
        return {
          platform: 'win32',
          cpuUsageRatio: 0.2,
          loadAvg1m: 0,
          freeMemBytes: 10 * 1024 * 1024,
          totalMemBytes: 8 * 1024 * 1024 * 1024,
          usedMemRatio: 0.9,
        }
      },
    })

    const unrefSpy = vi.fn()
    const realSetTimeout = globalThis.setTimeout
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: (...args: unknown[]) => void,
      ms?: number,
      ...args: unknown[]
    ) => {
      const handle = realSetTimeout(fn, ms, ...args)
      const origUnref = handle.unref.bind(handle)
      handle.unref = () => {
        unrefSpy()
        return origUnref()
      }
      return handle
    }) as typeof setTimeout)

    try {
      await expect(pool.withBrowser(async () => 'never')).rejects.toThrow(
        'System load guard tripped: freeMem=10MB < 256MB',
      )
      expect(metricCalls).toBeGreaterThanOrEqual(2)
      expect(unrefSpy).not.toHaveBeenCalled()
      expect(pool.activeSlotCount()).toBe(0)
    } finally {
      spy.mockRestore()
      await pool.close()
    }
  })
})
