import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { z } from 'zod';
import { computeSha256, inspectImage } from './metadata';
import {
  AssetRefSchema,
  MediaAssetError,
  type AlphaBounds,
  type AspectRatioId,
  type AssetKind,
  type AssetRef,
} from './types';

/** Parameters to inspect and register an image file into `AssetRefRegistry`. */
export interface RegisterAssetFromFileInput {
  readonly filePath: string;
  readonly kind: AssetKind;
  readonly id?: string | undefined;
  readonly aspectRatio?: AspectRatioId | undefined;
  readonly alphaBounds?: AlphaBounds | undefined;
  readonly sourceAssetId?: string | undefined;
  readonly providerId?: string | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly deduplicateBySha256?: boolean | undefined;
}

/** Filter options for querying `AssetRefRegistry`. */
export interface RegistryListFilter {
  readonly kind?: AssetKind | undefined;
  readonly sourceAssetId?: string | undefined;
  readonly tag?: string | undefined;
}

function formatToMimeType(format: string): string {
  switch (format.toLowerCase()) {
    case 'png':
      return 'image/png';
    case 'jpeg':
    case 'jpg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'tiff':
      return 'image/tiff';
    case 'avif':
      return 'image/avif';
    default:
      return `image/${format.toLowerCase()}`;
  }
}

/** In-memory Zod-validated registry of `AssetRef` handles with SHA-256 deduplication. */
export class AssetRefRegistry {
  private readonly items = new Map<string, AssetRef>();

  constructor(initial: readonly AssetRef[] = []) {
    for (const item of initial) {
      this.register(item);
    }
  }

  /** Inspects a file on disk and registers (or deduplicates) its `AssetRef`. */
  async registerFromFile(input: RegisterAssetFromFileInput): Promise<AssetRef> {
    const [stat, metadata, sha256] = await Promise.all([
      fs.stat(input.filePath),
      inspectImage(input.filePath),
      computeSha256(input.filePath),
    ]);

    if (input.deduplicateBySha256 !== false) {
      const existing = this.findBySha256(sha256);
      if (existing && existing.kind === input.kind) {
        return existing;
      }
    }

    const asset: AssetRef = {
      id: input.id ?? randomUUID(),
      kind: input.kind,
      path: input.filePath,
      sha256,
      width: metadata.width,
      height: metadata.height,
      format: metadata.format,
      mimeType: formatToMimeType(metadata.format),
      bytes: stat.size,
      hasAlpha: metadata.hasAlpha,
      createdAt: new Date().toISOString(),
      ...(input.alphaBounds !== undefined ? { alphaBounds: input.alphaBounds } : {}),
      ...(input.aspectRatio !== undefined ? { aspectRatio: input.aspectRatio } : {}),
      ...(input.sourceAssetId !== undefined ? { sourceAssetId: input.sourceAssetId } : {}),
      ...(input.providerId !== undefined ? { providerId: input.providerId } : {}),
      ...(input.tags !== undefined ? { tags: [...input.tags] } : {}),
    };

    return this.register(asset);
  }

  /** Validates and stores an `AssetRef` entry. */
  register(asset: AssetRef): AssetRef {
    const parsed = AssetRefSchema.safeParse(asset);
    if (!parsed.success) {
      throw new MediaAssetError('VALIDATION_FAILED', `Invalid AssetRef: ${parsed.error.message}`);
    }
    const normalized: AssetRef = {
      id: parsed.data.id,
      kind: parsed.data.kind,
      path: parsed.data.path,
      sha256: parsed.data.sha256,
      width: parsed.data.width,
      height: parsed.data.height,
      format: parsed.data.format,
      mimeType: parsed.data.mimeType,
      bytes: parsed.data.bytes,
      hasAlpha: parsed.data.hasAlpha,
      createdAt: parsed.data.createdAt,
      ...(parsed.data.alphaBounds !== undefined ? { alphaBounds: parsed.data.alphaBounds } : {}),
      ...(parsed.data.aspectRatio !== undefined ? { aspectRatio: parsed.data.aspectRatio } : {}),
      ...(parsed.data.sourceAssetId !== undefined
        ? { sourceAssetId: parsed.data.sourceAssetId }
        : {}),
      ...(parsed.data.providerId !== undefined ? { providerId: parsed.data.providerId } : {}),
      ...(parsed.data.tags !== undefined ? { tags: parsed.data.tags } : {}),
    };
    this.items.set(normalized.id, normalized);
    return normalized;
  }

  /** Fetches an `AssetRef` by id, or `null` if absent. */
  get(id: string): AssetRef | null {
    return this.items.get(id) ?? null;
  }

  /** Fetches an `AssetRef` by id or throws `MediaAssetError('NOT_FOUND')`. */
  require(id: string): AssetRef {
    const found = this.items.get(id);
    if (!found) {
      throw new MediaAssetError('NOT_FOUND', `AssetRef "${id}" not found`);
    }
    return found;
  }

  /** Finds the first registered `AssetRef` matching a SHA-256 digest. */
  findBySha256(sha256: string): AssetRef | null {
    for (const item of this.items.values()) {
      if (item.sha256 === sha256) {
        return item;
      }
    }
    return null;
  }

  /** Lists registered `AssetRef` entries matching optional filters. */
  list(filter?: RegistryListFilter): readonly AssetRef[] {
    const result: AssetRef[] = [];
    for (const item of this.items.values()) {
      if (filter?.kind !== undefined && item.kind !== filter.kind) {
        continue;
      }
      if (filter?.sourceAssetId !== undefined && item.sourceAssetId !== filter.sourceAssetId) {
        continue;
      }
      if (filter?.tag !== undefined && !(item.tags?.includes(filter.tag) ?? false)) {
        continue;
      }
      result.push(item);
    }
    return result;
  }

  /** Removes an `AssetRef` by id. */
  remove(id: string): boolean {
    return this.items.delete(id);
  }

  /** Serializes all registered assets as a plain JSON array. */
  toJSON(): readonly AssetRef[] {
    return Array.from(this.items.values());
  }

  /** Rehydrates an `AssetRefRegistry` from an unknown serialized array. */
  static fromJSON(raw: unknown): AssetRefRegistry {
    const parsed = z.array(AssetRefSchema).safeParse(raw);
    if (!parsed.success) {
      throw new MediaAssetError(
        'VALIDATION_FAILED',
        `Invalid AssetRefRegistry JSON: ${parsed.error.message}`,
      );
    }
    const registry = new AssetRefRegistry();
    for (const item of parsed.data) {
      registry.register({
        id: item.id,
        kind: item.kind,
        path: item.path,
        sha256: item.sha256,
        width: item.width,
        height: item.height,
        format: item.format,
        mimeType: item.mimeType,
        bytes: item.bytes,
        hasAlpha: item.hasAlpha,
        createdAt: item.createdAt,
        ...(item.alphaBounds !== undefined ? { alphaBounds: item.alphaBounds } : {}),
        ...(item.aspectRatio !== undefined ? { aspectRatio: item.aspectRatio } : {}),
        ...(item.sourceAssetId !== undefined ? { sourceAssetId: item.sourceAssetId } : {}),
        ...(item.providerId !== undefined ? { providerId: item.providerId } : {}),
        ...(item.tags !== undefined ? { tags: item.tags } : {}),
      });
    }
    return registry;
  }
}

/** Creates a new `AssetRefRegistry` instance. */
export function createAssetRefRegistry(initial: readonly AssetRef[] = []): AssetRefRegistry {
  return new AssetRefRegistry(initial);
}
