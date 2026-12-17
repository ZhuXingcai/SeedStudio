import os from 'node:os'

export const DEFAULT_BROWSER_IDLE_MS = 60_000
export const DEFAULT_MAX_CONTEXTS = 2
export const MIN_CONTEXTS = 2
export const MAX_CONTEXTS = 4
export const DEFAULT_MAX_CPU_RATIO = 0.95
export const DEFAULT_MAX_MEM_USED_RATIO = 0.92
export const DEFAULT_MIN_FREE_MEM_BYTES = 256 * 1024 * 1024
export const DEFAULT_LOAD_WAIT_TIMEOUT_MS = 30_000
export const DEFAULT_LOAD_POLL_MS = 500

export interface BrowserLike {
  isConnected(): boolean
  close(): Promise<void>
  on(event: 'disconnected', listener: () => void): unknown
}

export interface SystemMetrics {
  platform: NodeJS.Platform
  cpuUsageRatio: number
  loadAvg1m: number
  freeMemBytes: number
  totalMemBytes: number
  usedMemRatio: number
}

export interface CpuTotals {
  idle: number
  total: number
}

function readCpuTotals(): CpuTotals {
  const cpus = os.cpus()
  let idle = 0
  let total = 0
  for (const cpu of cpus) {
    const times = cpu.times
    idle += times.idle
    total += times.user + times.nice + times.sys + times.irq + times.idle
  }
  return { idle, total }
}

export function createSystemMetricsSampler(): () => SystemMetrics {
  let prev = readCpuTotals()
  let lastCpuUsageRatio = 0

  return () => {
    const next = readCpuTotals()
    const deltaTotal = next.total - prev.total
    const deltaIdle = next.idle - prev.idle
    if (deltaTotal > 0) {
      lastCpuUsageRatio = Math.max(0, Math.min(1, 1 - deltaIdle / deltaTotal))
      prev = next
    }
    const totalMemBytes = os.totalmem()
    const freeMemBytes = os.freemem()
    const usedMemRatio = totalMemBytes > 0 ? Math.max(0, Math.min(1, 1 - freeMemBytes / totalMemBytes)) : 0
    const loadAvg1m = process.platform === 'win32' ? 0 : (os.loadavg()[0] ?? 0)
    return {
      platform: process.platform,
      cpuUsageRatio: lastCpuUsageRatio,
      loadAvg1m,
      freeMemBytes,
      totalMemBytes,
      usedMemRatio,
    }
  }
}

export function browserIdleMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.SEEDSTUDIO_BROWSER_IDLE_MS?.trim() || env.DINGCARD_BROWSER_IDLE_MS?.trim()
  if (!raw) return DEFAULT_BROWSER_IDLE_MS
  if (!/^\d+$/.test(raw)) return DEFAULT_BROWSER_IDLE_MS
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_BROWSER_IDLE_MS
}

export function browserMaxContexts(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.SEEDSTUDIO_MAX_CONTEXTS?.trim()
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_MAX_CONTEXTS
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed)) return DEFAULT_MAX_CONTEXTS
  return Math.max(MIN_CONTEXTS, Math.min(MAX_CONTEXTS, parsed))
}

export function browserConfigKey(env: NodeJS.ProcessEnv = process.env): string {
  const chromePath = env.SEEDSTUDIO_CHROME_PATH?.trim() || env.DINGCARD_CHROME_PATH?.trim() || ''
  const isImage = env.SEEDSTUDIO_IMAGE === '1' || env.DINGCARD_IMAGE === '1' ? '1' : '0'
  return `${chromePath}\0${isImage}`
}

export interface BrowserPoolOptions {
  idleMs?: (() => number) | undefined
  configKey?: (() => string) | undefined
  maxContexts?: number | undefined
  maxCpuRatio?: number | undefined
  maxMemUsedRatio?: number | undefined
  minFreeMemBytes?: number | undefined
  maxLoadAvg?: number | undefined
  loadWaitTimeoutMs?: number | undefined
  loadPollMs?: number | undefined
  sampleMetrics?: (() => SystemMetrics) | undefined
}

function clampPoolConcurrency(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_CONTEXTS
  return Math.max(1, Math.min(MAX_CONTEXTS, Math.round(value)))
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

export class BrowserPool<T extends BrowserLike> {
  private browser: T | null = null
  private browserKey: string | null = null
  private launching: { key: string; promise: Promise<T> } | null = null
  private closing: Promise<void> | null = null
  private inUse = 0
  private activeSlots = 0
  private readonly slotWaiters: Array<() => void> = []
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private readonly idleMs: () => number
  private readonly configKey: () => string
  private readonly maxContexts: number
  private readonly maxCpuRatio: number
  private readonly maxMemUsedRatio: number
  private readonly minFreeMemBytes: number
  private readonly maxLoadAvg: number | undefined
  private readonly loadWaitTimeoutMs: number
  private readonly loadPollMs: number
  private readonly sampleMetrics: () => SystemMetrics

  constructor(
    private readonly launch: () => Promise<T>,
    options: BrowserPoolOptions = {},
  ) {
    this.idleMs = options.idleMs ?? (() => browserIdleMs())
    this.configKey = options.configKey ?? (() => browserConfigKey())
    this.maxContexts = clampPoolConcurrency(options.maxContexts ?? browserMaxContexts())
    this.maxCpuRatio = options.maxCpuRatio ?? DEFAULT_MAX_CPU_RATIO
    this.maxMemUsedRatio = options.maxMemUsedRatio ?? DEFAULT_MAX_MEM_USED_RATIO
    this.minFreeMemBytes = options.minFreeMemBytes ?? DEFAULT_MIN_FREE_MEM_BYTES
    this.maxLoadAvg = options.maxLoadAvg
    this.loadWaitTimeoutMs = options.loadWaitTimeoutMs ?? DEFAULT_LOAD_WAIT_TIMEOUT_MS
    this.loadPollMs = options.loadPollMs ?? DEFAULT_LOAD_POLL_MS
    this.sampleMetrics = options.sampleMetrics ?? createSystemMetricsSampler()
  }

  get concurrencyLimit(): number {
    return this.maxContexts
  }

  activeSlotCount(): number {
    return this.activeSlots
  }

  async withBrowser<R>(work: (browser: T) => Promise<R>): Promise<R> {
    await this.acquireSlot()
    let acquired: { browser: T; pooled: boolean } | null = null
    let entered = false
    try {
      await this.waitForHealthyLoad()
      this.clearIdleTimer()
      this.inUse += 1
      entered = true
      acquired = await this.acquire()
      return await work(acquired.browser)
    } finally {
      if (entered) {
        await this.release(acquired)
      }
      this.releaseSlot()
    }
  }

  async close(): Promise<void> {
    this.clearIdleTimer()
    const pendingLaunch = this.launching
    if (pendingLaunch) {
      await pendingLaunch.promise.catch(() => undefined)
    }
    const target = this.browser
    this.browser = null
    this.browserKey = null
    if (!target) {
      if (this.closing) await this.closing
      return
    }
    const closing = target.close().catch(() => undefined)
    this.closing = closing
    try {
      await closing
    } finally {
      if (this.closing === closing) this.closing = null
    }
  }

  hasBrowser(): boolean {
    return this.browser !== null && this.browser.isConnected()
  }

  private async acquireSlot(): Promise<void> {
    if (this.activeSlots < this.maxContexts && this.slotWaiters.length === 0) {
      this.activeSlots += 1
      return
    }
    await new Promise<void>((resolve) => {
      this.slotWaiters.push(resolve)
    })
  }

  private releaseSlot(): void {
    const next = this.slotWaiters.shift()
    if (next) {
      next()
      return
    }
    this.activeSlots = Math.max(0, this.activeSlots - 1)
    if (this.inUse === 0 && this.browser && this.idleMs() > 0 && this.idleTimer === null) {
      this.armIdleTimer()
    }
  }

  private checkLoadViolation(metrics: SystemMetrics): string | null {
    if (metrics.totalMemBytes > 0 && metrics.freeMemBytes < this.minFreeMemBytes) {
      const freeMb = Math.round(metrics.freeMemBytes / (1024 * 1024))
      const minMb = Math.round(this.minFreeMemBytes / (1024 * 1024))
      return `System load guard tripped: freeMem=${freeMb}MB < ${minMb}MB`
    }
    if (metrics.totalMemBytes > 0 && metrics.usedMemRatio > this.maxMemUsedRatio) {
      return `System load guard tripped: memUsed=${Math.round(metrics.usedMemRatio * 100)}% > ${Math.round(this.maxMemUsedRatio * 100)}%`
    }
    if (metrics.cpuUsageRatio > this.maxCpuRatio) {
      return `System load guard tripped: cpuUsage=${Math.round(metrics.cpuUsageRatio * 100)}% > ${Math.round(this.maxCpuRatio * 100)}%`
    }
    if (this.maxLoadAvg !== undefined && metrics.platform !== 'win32' && metrics.loadAvg1m > this.maxLoadAvg) {
      return `System load guard tripped: loadAvg1m=${metrics.loadAvg1m.toFixed(2)} > ${this.maxLoadAvg}`
    }
    return null
  }

  private async waitForHealthyLoad(): Promise<void> {
    const start = Date.now()
    for (;;) {
      const violation = this.checkLoadViolation(this.sampleMetrics())
      if (!violation) return
      if (this.loadWaitTimeoutMs <= 0 || Date.now() - start >= this.loadWaitTimeoutMs) {
        throw new Error(violation)
      }
      await sleep(this.loadPollMs)
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }

  private armIdleTimer(): void {
    const idle = this.idleMs()
    if (idle <= 0) return
    this.clearIdleTimer()
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      if (this.inUse === 0 && this.slotWaiters.length === 0) void this.close()
    }, idle)
    this.idleTimer.unref?.()
  }

  private async acquire(): Promise<{ browser: T; pooled: boolean }> {
    if (this.closing) await this.closing
    const key = this.configKey()

    if (this.browser) {
      if (!this.browser.isConnected()) {
        this.browser = null
        this.browserKey = null
      } else if (this.browserKey === key) {
        return { browser: this.browser, pooled: true }
      } else if (this.inUse === 1) {
        const stale = this.browser
        this.browser = null
        this.browserKey = null
        await stale.close().catch(() => undefined)
      } else {
        return { browser: await this.launch(), pooled: false }
      }
    }

    if (this.launching) {
      if (this.launching.key === key) {
        const shared = await this.launching.promise
        if (shared.isConnected()) return { browser: shared, pooled: true }
      } else {
        return { browser: await this.launch(), pooled: false }
      }
    }

    const promise = this.launch()
    const entry = { key, promise }
    this.launching = entry
    try {
      const created = await promise
      created.on('disconnected', () => {
        if (this.browser === created) {
          this.browser = null
          this.browserKey = null
          this.clearIdleTimer()
        }
      })
      this.browser = created
      this.browserKey = key
      return { browser: created, pooled: true }
    } finally {
      if (this.launching === entry) this.launching = null
    }
  }

  private async release(acquired: { browser: T; pooled: boolean } | null): Promise<void> {
    if (acquired && !acquired.pooled) {
      await acquired.browser.close().catch(() => undefined)
    }
    this.inUse = Math.max(0, this.inUse - 1)
    if (this.inUse > 0) return

    if (this.browser && !this.browser.isConnected()) {
      this.browser = null
      this.browserKey = null
      return
    }
    if (!this.browser) return

    const idle = this.idleMs()
    if (idle <= 0) {
      await this.close()
      return
    }
    if (this.slotWaiters.length === 0) {
      this.armIdleTimer()
    }
  }
}

export function createBrowserPool<T extends BrowserLike>(
  launch: () => Promise<T>,
  options: BrowserPoolOptions = {},
): BrowserPool<T> {
  return new BrowserPool(launch, options)
}
