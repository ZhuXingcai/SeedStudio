import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { getRepoRoot } from './liveGate.js';

export interface PlaywrightDownload {
  path(): Promise<string | null>;
  suggestedFilename(): string;
}

export interface PlaywrightConsoleMessage {
  type(): string;
  text(): string;
}

export interface PlaywrightLocator {
  first(): PlaywrightLocator;
  getByTestId(testId: string): PlaywrightLocator;
  waitFor(options?: { readonly state?: 'visible' | 'hidden' | 'attached' | 'detached'; readonly timeout?: number }): Promise<void>;
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  selectOption(value: string): Promise<string[]>;
  isVisible(): Promise<boolean>;
  count(): Promise<number>;
  textContent(): Promise<string | null>;
  getAttribute(name: string): Promise<string | null>;
}

export interface PlaywrightPage {
  on(event: 'pageerror', listener: (err: Error) => void): void;
  on(event: 'console', listener: (msg: PlaywrightConsoleMessage) => void): void;
  goto(url: string, options?: { readonly waitUntil?: 'load' | 'domcontentloaded' | 'networkidle'; readonly timeout?: number }): Promise<unknown>;
  getByTestId(testId: string): PlaywrightLocator;
  waitForEvent(event: 'download', options?: { readonly timeout?: number }): Promise<PlaywrightDownload>;
  readonly keyboard: { press(key: string): Promise<void> };
}

export interface PlaywrightContext {
  newPage(): Promise<PlaywrightPage>;
  close(): Promise<void>;
}

export interface PlaywrightBrowser {
  isConnected(): boolean;
  newContext(options?: { readonly acceptDownloads?: boolean }): Promise<PlaywrightContext>;
  close(): Promise<void>;
}

interface PlaywrightCoreModule {
  readonly chromium: {
    launch(options?: {
      readonly executablePath?: string;
      readonly channel?: string;
      readonly headless?: boolean;
      readonly args?: string[];
    }): Promise<PlaywrightBrowser>;
  };
}

export type SafeAreaMode = 'none' | 'tiktok' | 'ig-reels' | 'yt-shorts';
export type ReviewShortcut =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'K'
  | 'J'
  | '1'
  | 'A'
  | '2'
  | 'X'
  | 'S'
  | 'E';

const MAX_LOCAL_CONTEXTS = 2;

function loadPlaywrightCore(): PlaywrightCoreModule {
  const requireFromCanvasEngine = createRequire(
    path.join(getRepoRoot(), 'packages', 'canvas-engine', 'package.json'),
  );
  return requireFromCanvasEngine('playwright-core') as PlaywrightCoreModule;
}

function resolveMaxContexts(): number {
  const raw = process.env.SEEDSTUDIO_MAX_CONTEXTS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return MAX_LOCAL_CONTEXTS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return MAX_LOCAL_CONTEXTS;
  return Math.min(MAX_LOCAL_CONTEXTS, parsed);
}

function containerArgs(): string[] {
  return process.env.SEEDSTUDIO_IMAGE === '1'
    ? ['--no-sandbox', '--disable-dev-shm-usage']
    : [];
}

async function launchSystemBrowser(): Promise<PlaywrightBrowser> {
  const { chromium } = loadPlaywrightCore();
  const chromePath = process.env.SEEDSTUDIO_CHROME_PATH?.trim();
  if (chromePath) {
    try {
      return await chromium.launch({
        executablePath: chromePath,
        headless: true,
        args: containerArgs(),
      });
    } catch {
      /* fall through to system chrome channel */
    }
  }
  try {
    return await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: containerArgs(),
    });
  } catch {
    return chromium.launch({ headless: true, args: containerArgs() });
  }
}

/**
 * Opaque-box Playwright-core session driving `apps/web` strictly via documented
 * `data-testid` attributes and keyboard shortcuts (`docs/feature-map.md`).
 * Enforces a hard `maxContexts <= 2` cap on local workstations.
 */
export class WebReviewDriver {
  private browser: PlaywrightBrowser | null = null;
  private launchingBrowser: Promise<PlaywrightBrowser> | null = null;
  private activeContexts = 0;
  private readonly maxContexts = resolveMaxContexts();

  private async ensureBrowser(): Promise<PlaywrightBrowser> {
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }
    if (!this.launchingBrowser) {
      this.launchingBrowser = launchSystemBrowser()
        .then((browser) => {
          this.browser = browser;
          return browser;
        })
        .finally(() => {
          this.launchingBrowser = null;
        });
    }
    return this.launchingBrowser;
  }

  /** Opens an isolated browser context and navigates to the Review Board URL. */
  async openBoardPage(url: string): Promise<ReviewBoardSession> {
    if (this.activeContexts >= this.maxContexts) {
      throw new Error(
        `WebReviewDriver context limit reached (${this.activeContexts}/${this.maxContexts})`,
      );
    }
    this.activeContexts += 1;
    let context: PlaywrightContext | null = null;
    try {
      const browser = await this.ensureBrowser();
      context = await browser.newContext({ acceptDownloads: true });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];
      page.on('pageerror', (err: Error) => {
        pageErrors.push(err.message);
      });
      page.on('console', (msg: PlaywrightConsoleMessage) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });

      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.getByTestId('review-board-header').waitFor({ state: 'visible', timeout: 15_000 });

      let released = false;
      const releaseContext = async (): Promise<void> => {
        if (released) return;
        released = true;
        try {
          await context?.close();
        } finally {
          this.activeContexts = Math.max(0, this.activeContexts - 1);
        }
      };

      return new ReviewBoardSession(page, pageErrors, consoleErrors, releaseContext);
    } catch (error) {
      if (context) {
        await context.close().catch(() => undefined);
      }
      this.activeContexts = Math.max(0, this.activeContexts - 1);
      throw error;
    }
  }

  /** Closes the underlying browser instance cleanly. */
  async close(): Promise<void> {
    if (this.launchingBrowser) {
      await this.launchingBrowser.catch(() => undefined);
    }
    const browser = this.browser;
    this.browser = null;
    this.activeContexts = 0;
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}

/** High-level page object over documented `docs/feature-map.md` test IDs. */
export class ReviewBoardSession {
  private closed = false;

  constructor(
    readonly page: PlaywrightPage,
    readonly pageErrors: readonly string[],
    readonly consoleErrors: readonly string[],
    private readonly releaseFn: () => Promise<void>,
  ) {}

  byTestId(testId: string): PlaywrightLocator {
    return this.page.getByTestId(testId);
  }

  async getHeaderMode(): Promise<string | null> {
    return this.byTestId('review-board-header').getAttribute('data-mode');
  }

  async getBatchStatusText(): Promise<string> {
    return (await this.byTestId('batch-status-badge').textContent())?.trim() ?? '';
  }

  async getProgressCountsText(): Promise<string> {
    return (await this.byTestId('batch-progress-counts').textContent())?.trim() ?? '';
  }

  async selectFilter(
    filterTestId:
      | 'filter-template'
      | 'filter-scene'
      | 'filter-angle'
      | 'filter-locale'
      | 'filter-ratio'
      | 'filter-audit-status'
      | 'filter-decision',
    value: string,
  ): Promise<void> {
    await this.byTestId(filterTestId).selectOption(value);
  }

  async resetFilters(): Promise<void> {
    await this.byTestId('filter-reset-btn').click();
  }

  async setSafeAreaOverlay(mode: SafeAreaMode): Promise<void> {
    await this.byTestId(`safe-area-toggle-${mode}`).click();
  }

  async getVisibleVariantCount(): Promise<number> {
    return this.byTestId('variant-card').count();
  }

  async keepVariant(variantId: string): Promise<void> {
    const card = this.byTestId(`variant-card-${variantId}`);
    await card.getByTestId('variant-decision-keep').click();
  }

  async rejectVariant(variantId: string): Promise<void> {
    const card = this.byTestId(`variant-card-${variantId}`);
    await card.getByTestId('variant-decision-reject').click();
  }

  async applyBulkSlotRewrite(params: {
    readonly selectAll?: boolean | undefined;
    readonly slotName: string;
    readonly slotValue: string;
    readonly brandColor?: string | undefined;
  }): Promise<void> {
    if (params.selectAll !== false) {
      await this.byTestId('bulk-select-all').click();
    }
    await this.byTestId('bulk-slot-rewrite-open').click();
    await this.byTestId('bulk-slot-name-select').selectOption(params.slotName);
    await this.byTestId('bulk-slot-value-input').fill(params.slotValue);
    if (params.brandColor) {
      await this.byTestId('bulk-brand-color-input').fill(params.brandColor);
    }
    await this.byTestId('bulk-slot-apply-btn').click();
  }

  async openCanvasForVariant(variantId: string): Promise<void> {
    const card = this.byTestId(`variant-card-${variantId}`);
    await card.getByTestId('variant-open-canvas-btn').click();
    await this.byTestId('canvas-modal').waitFor({ state: 'visible', timeout: 15_000 });
    await this.byTestId('canvas-editor-root').waitFor({ state: 'visible', timeout: 15_000 });
  }

  async saveCanvasModal(): Promise<void> {
    await this.byTestId('canvas-save-btn').click();
    await this.byTestId('canvas-modal').waitFor({ state: 'hidden', timeout: 20_000 });
  }

  async cancelCanvasModal(): Promise<void> {
    await this.byTestId('canvas-cancel-btn').click();
    await this.byTestId('canvas-modal').waitFor({ state: 'hidden', timeout: 10_000 });
  }

  async pressShortcut(key: ReviewShortcut): Promise<void> {
    await this.page.keyboard.press(key);
  }

  async exportZip(): Promise<PlaywrightDownload> {
    const [download] = await Promise.all([
      this.page.waitForEvent('download', { timeout: 30_000 }),
      this.byTestId('export-zip-btn').click(),
    ]);
    return download;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.releaseFn();
  }
}
