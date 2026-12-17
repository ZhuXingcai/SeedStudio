import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { createStubAssetProvider } from './providers';
import {
  ASPECT_RATIO_DIMENSIONS,
  MediaAssetError,
  type AssetBrief,
  type AssetProvider,
  type GeneratedAsset,
} from './types';

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  readonly statusText: string;
  json(): Promise<unknown>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface OpenAIImageProviderOptions {
  readonly apiKey: string;
  readonly outputDir: string;
  readonly baseUrl?: string | undefined;
  readonly model?: string | undefined;
  readonly id?: string | undefined;
  readonly fetchImpl?: FetchLike | undefined;
}

export interface GeminiImageProviderOptions {
  readonly apiKey: string;
  readonly outputDir: string;
  readonly baseUrl?: string | undefined;
  readonly model?: string | undefined;
  readonly id?: string | undefined;
  readonly fetchImpl?: FetchLike | undefined;
}

export interface ConfiguredAssetProviderOptions {
  readonly outputDir: string;
  readonly provider?: 'auto' | 'openai' | 'gemini' | 'stub-local' | undefined;
  readonly apiKey?: string | undefined;
  readonly baseUrl?: string | undefined;
  readonly model?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly fetchImpl?: FetchLike | undefined;
}

function openAiSizeForRatio(ratio: AssetBrief['aspectRatio']): string {
  switch (ratio) {
    case '9:16':
    case '4:5':
      return '1024x1536';
    case '16:9':
      return '1536x1024';
    case '1:1':
      return '1024x1024';
  }
}

async function writeFittedPng(
  rawBytes: Buffer,
  outputDir: string,
  brief: AssetBrief,
): Promise<{ readonly outPath: string; readonly width: number; readonly height: number }> {
  const defaults = ASPECT_RATIO_DIMENSIONS[brief.aspectRatio];
  const width = brief.targetWidth ?? defaults.width;
  const height = brief.targetHeight ?? defaults.height;
  const safeId = brief.id.replace(/[^a-zA-Z0-9._-]/g, '_');
  await fs.mkdir(outputDir, { recursive: true });
  const outPath = path.join(outputDir, `${safeId}.png`);
  await sharp(rawBytes)
    .rotate()
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .png()
    .toFile(outPath);
  return { outPath, width, height };
}

/** Creates an OpenAI-compatible Images API (`POST /v1/images/generations`) `AssetProvider`. */
export function createOpenAIImageProvider(options: OpenAIImageProviderOptions): AssetProvider {
  const apiKey = options.apiKey.trim();
  if (apiKey.length === 0) {
    throw new MediaAssetError('INVALID_INPUT', 'OpenAI image provider requires a non-empty apiKey');
  }
  const providerId = options.id ?? 'openai';
  const baseUrl = (options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = options.model ?? 'gpt-image-1';
  const fetcher: FetchLike = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);

  return {
    id: providerId,
    async generate(brief: AssetBrief, signal?: AbortSignal): Promise<GeneratedAsset> {
      const response = await fetcher(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          prompt: brief.prompt,
          size: openAiSizeForRatio(brief.aspectRatio),
          n: 1,
        }),
        ...(signal ? { signal } : {}),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => response.statusText);
        throw new MediaAssetError(
          'PROVIDER_ERROR',
          `OpenAI image generation failed (${response.status}): ${detail.slice(0, 300)}`,
        );
      }
      const payload = (await response.json()) as {
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      const first = payload.data?.[0];
      let imageBytes: Buffer;
      if (first?.b64_json) {
        imageBytes = Buffer.from(first.b64_json, 'base64');
      } else if (first?.url) {
        const imgRes = await fetcher(first.url, ...(signal ? [{ signal }] : []));
        if (!imgRes.ok) {
          throw new MediaAssetError(
            'PROVIDER_ERROR',
            `Failed to download OpenAI image URL (${imgRes.status})`,
          );
        }
        imageBytes = Buffer.from(await imgRes.arrayBuffer());
      } else {
        throw new MediaAssetError(
          'PROVIDER_ERROR',
          'OpenAI image response did not include data[0].b64_json or data[0].url',
        );
      }

      const fitted = await writeFittedPng(imageBytes, options.outputDir, brief);
      return {
        path: fitted.outPath,
        width: fitted.width,
        height: fitted.height,
        mimeType: 'image/png',
        providerId,
        ...(brief.seed !== undefined ? { seed: brief.seed } : {}),
        metadata: {
          model,
          aspectRatio: brief.aspectRatio,
        },
      };
    },
  };
}

/** Creates a Google Gemini / Imagen REST API `AssetProvider` using native fetch. */
export function createGeminiImageProvider(options: GeminiImageProviderOptions): AssetProvider {
  const apiKey = options.apiKey.trim();
  if (apiKey.length === 0) {
    throw new MediaAssetError('INVALID_INPUT', 'Gemini image provider requires a non-empty apiKey');
  }
  const providerId = options.id ?? 'gemini';
  const baseUrl = (
    options.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta'
  ).replace(/\/+$/, '');
  const model = options.model ?? 'gemini-2.5-flash-image';
  const fetcher: FetchLike = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);

  return {
    id: providerId,
    async generate(brief: AssetBrief, signal?: AbortSignal): Promise<GeneratedAsset> {
      const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: brief.prompt }] }],
          generationConfig: {
            responseModalities: ['IMAGE'],
          },
        }),
        ...(signal ? { signal } : {}),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => response.statusText);
        throw new MediaAssetError(
          'PROVIDER_ERROR',
          `Gemini image generation failed (${response.status}): ${detail.slice(0, 300)}`,
        );
      }
      const payload = (await response.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { data?: string; mimeType?: string };
              inline_data?: { data?: string; mime_type?: string };
            }>;
          };
        }>;
      };
      const parts = payload.candidates?.[0]?.content?.parts ?? [];
      const b64 = parts
        .map((p) => p.inlineData?.data ?? p.inline_data?.data)
        .find((value): value is string => typeof value === 'string' && value.length > 0);
      if (!b64) {
        throw new MediaAssetError(
          'PROVIDER_ERROR',
          'Gemini image response did not include inlineData image bytes',
        );
      }

      const fitted = await writeFittedPng(Buffer.from(b64, 'base64'), options.outputDir, brief);
      return {
        path: fitted.outPath,
        width: fitted.width,
        height: fitted.height,
        mimeType: 'image/png',
        providerId,
        ...(brief.seed !== undefined ? { seed: brief.seed } : {}),
        metadata: {
          model,
          aspectRatio: brief.aspectRatio,
        },
      };
    },
  };
}

/** Resolve the best available `AssetProvider` from explicit config, environment keys, or offline studio fallback. */
export function createConfiguredAssetProvider(
  options: ConfiguredAssetProviderOptions,
): AssetProvider {
  const env = options.env ?? process.env;
  const requested =
    options.provider ??
    ((env.SEEDSTUDIO_IMAGE_PROVIDER?.trim().toLowerCase() as
      | 'auto'
      | 'openai'
      | 'gemini'
      | 'stub-local'
      | undefined) || 'auto');

  const openAiKey = options.apiKey?.trim() || env.OPENAI_API_KEY?.trim() || '';
  const geminiKey = options.apiKey?.trim() || env.GEMINI_API_KEY?.trim() || '';

  if (requested === 'openai') {
    return createOpenAIImageProvider({
      apiKey: openAiKey,
      outputDir: options.outputDir,
      ...(options.baseUrl ?? env.OPENAI_BASE_URL
        ? { baseUrl: options.baseUrl ?? env.OPENAI_BASE_URL }
        : {}),
      ...(options.model ?? env.SEEDSTUDIO_OPENAI_IMAGE_MODEL
        ? { model: options.model ?? env.SEEDSTUDIO_OPENAI_IMAGE_MODEL }
        : {}),
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
  }

  if (requested === 'gemini') {
    return createGeminiImageProvider({
      apiKey: geminiKey,
      outputDir: options.outputDir,
      ...(options.baseUrl ?? env.GEMINI_BASE_URL
        ? { baseUrl: options.baseUrl ?? env.GEMINI_BASE_URL }
        : {}),
      ...(options.model ?? env.SEEDSTUDIO_GEMINI_IMAGE_MODEL
        ? { model: options.model ?? env.SEEDSTUDIO_GEMINI_IMAGE_MODEL }
        : {}),
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
  }

  if (requested === 'auto') {
    if (openAiKey.length > 0) {
      return createOpenAIImageProvider({
        apiKey: openAiKey,
        outputDir: options.outputDir,
        ...(options.baseUrl ?? env.OPENAI_BASE_URL
          ? { baseUrl: options.baseUrl ?? env.OPENAI_BASE_URL }
          : {}),
        ...(options.model ?? env.SEEDSTUDIO_OPENAI_IMAGE_MODEL
          ? { model: options.model ?? env.SEEDSTUDIO_OPENAI_IMAGE_MODEL }
          : {}),
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      });
    }
    if (geminiKey.length > 0) {
      return createGeminiImageProvider({
        apiKey: geminiKey,
        outputDir: options.outputDir,
        ...(options.baseUrl ?? env.GEMINI_BASE_URL
          ? { baseUrl: options.baseUrl ?? env.GEMINI_BASE_URL }
          : {}),
        ...(options.model ?? env.SEEDSTUDIO_GEMINI_IMAGE_MODEL
          ? { model: options.model ?? env.SEEDSTUDIO_GEMINI_IMAGE_MODEL }
          : {}),
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      });
    }
  }

  return createStubAssetProvider({
    outputDir: options.outputDir,
    id: 'stub-local',
  });
}
