import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  ASPECT_RATIO_DIMENSIONS,
  AssetBriefSchema,
  MediaAssetError,
  type AssetBrief,
  type AssetProvider,
  type GeneratedAsset,
} from './types';

/** Options for the deterministic local SVG->PNG stub asset provider. */
export interface StubAssetProviderOptions {
  readonly outputDir: string;
  readonly id?: string | undefined;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function derivePaletteFromSeed(seedText: string): { readonly top: string; readonly bottom: string; readonly accent: string } {
  const hash = createHash('sha256').update(seedText).digest();
  const h1 = ((hash[0] ?? 120) / 255) * 360;
  const h2 = (h1 + 32) % 360;
  return {
    top: `hsl(${Math.round(h1)}, 26%, 92%)`,
    bottom: `hsl(${Math.round(h2)}, 22%, 78%)`,
    accent: `hsl(${Math.round(h1)}, 40%, 62%)`,
  };
}

/** Registry managing pluggable BYOK or local `AssetProvider` adapters. */
export class AssetProviderRegistry {
  private readonly providers = new Map<string, AssetProvider>();

  /** Registers an `AssetProvider` instance under its `id`. */
  register(provider: AssetProvider): void {
    if (provider.id.trim().length === 0) {
      throw new MediaAssetError('INVALID_INPUT', 'AssetProvider id must not be empty');
    }
    this.providers.set(provider.id, provider);
  }

  /** Unregisters an `AssetProvider` by `id`. */
  unregister(id: string): boolean {
    return this.providers.delete(id);
  }

  /** Fetches a registered `AssetProvider` by `id`. */
  get(id: string): AssetProvider | null {
    return this.providers.get(id) ?? null;
  }

  /** Fetches a registered `AssetProvider` by `id` or throws `MediaAssetError('NOT_FOUND')`. */
  require(id: string): AssetProvider {
    const provider = this.providers.get(id);
    if (!provider) {
      throw new MediaAssetError('NOT_FOUND', `AssetProvider "${id}" is not registered`);
    }
    return provider;
  }

  /** Lists all registered provider ids. */
  list(): readonly string[] {
    return Array.from(this.providers.keys());
  }

  /** Validates `brief` via Zod and delegates generation to the named provider. */
  async generateWith(
    providerId: string,
    brief: AssetBrief,
    signal?: AbortSignal,
  ): Promise<GeneratedAsset> {
    const parsed = AssetBriefSchema.safeParse(brief);
    if (!parsed.success) {
      throw new MediaAssetError('VALIDATION_FAILED', `Invalid AssetBrief: ${parsed.error.message}`);
    }
    const provider = this.require(providerId);
    const normalizedBrief: AssetBrief = {
      id: parsed.data.id,
      prompt: parsed.data.prompt,
      aspectRatio: parsed.data.aspectRatio,
      ...(parsed.data.sceneSlot !== undefined ? { sceneSlot: parsed.data.sceneSlot } : {}),
      ...(parsed.data.styleHint !== undefined ? { styleHint: parsed.data.styleHint } : {}),
      ...(parsed.data.safeAreaHint !== undefined ? { safeAreaHint: parsed.data.safeAreaHint } : {}),
      ...(parsed.data.targetWidth !== undefined ? { targetWidth: parsed.data.targetWidth } : {}),
      ...(parsed.data.targetHeight !== undefined ? { targetHeight: parsed.data.targetHeight } : {}),
      ...(parsed.data.seed !== undefined ? { seed: parsed.data.seed } : {}),
    };
    return provider.generate(normalizedBrief, signal);
  }
}

/** Creates an empty `AssetProviderRegistry`. */
export function createAssetProviderRegistry(): AssetProviderRegistry {
  return new AssetProviderRegistry();
}

/** Creates an offline deterministic SVG-to-PNG stub `AssetProvider` for tests and smoke runs. */
export function createStubAssetProvider(options: StubAssetProviderOptions): AssetProvider {
  const providerId = options.id ?? 'stub-local';

  return {
    id: providerId,
    async generate(brief: AssetBrief, signal?: AbortSignal): Promise<GeneratedAsset> {
      if (signal?.aborted) {
        throw new MediaAssetError('PROVIDER_ERROR', 'Asset generation aborted before execution');
      }

      const defaults = ASPECT_RATIO_DIMENSIONS[brief.aspectRatio];
      const width = brief.targetWidth ?? defaults.width;
      const height = brief.targetHeight ?? defaults.height;
      const palette = derivePaletteFromSeed(`${brief.id}:${brief.prompt}:${brief.seed ?? 0}`);
      const safeId = brief.id.replace(/[^a-zA-Z0-9._-]/g, '_');

      await fs.mkdir(options.outputDir, { recursive: true });
      const outPath = path.join(options.outputDir, `${safeId}.png`);

      const surfaceY = Math.round(height * 0.68);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="studioBg" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${palette.top}" />
      <stop offset="100%" stop-color="${palette.bottom}" />
    </linearGradient>
    <radialGradient id="studioGlow" cx="50%" cy="42%" r="46%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.55" />
      <stop offset="100%" stop-color="${palette.accent}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#studioBg)" />
  <rect width="${width}" height="${height}" fill="url(#studioGlow)" />
  <rect x="0" y="${surfaceY}" width="${width}" height="${height - surfaceY}" fill="#ffffff" fill-opacity="0.32" />
  <line x1="0" y1="${surfaceY}" x2="${width}" y2="${surfaceY}" stroke="#ffffff" stroke-opacity="0.55" stroke-width="2" />
  <desc>${escapeXml(brief.prompt)}</desc>
</svg>`;

      await sharp(Buffer.from(svg, 'utf8')).png().toFile(outPath);

      return {
        path: outPath,
        width,
        height,
        mimeType: 'image/png',
        providerId,
        ...(brief.seed !== undefined ? { seed: brief.seed } : {}),
        metadata: {
          aspectRatio: brief.aspectRatio,
          stub: true,
        },
      };
    },
  };
}
