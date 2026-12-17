import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createConfiguredAssetProvider,
  createGeminiImageProvider,
  createOpenAIImageProvider,
  inspectImage,
  type FetchLike,
} from '../index';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'seedstudio-http-img-'));
  tempDirs.push(dir);
  return dir;
}

async function makeSamplePngBase64(): Promise<string> {
  const buf = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 224, g: 205, b: 182 } },
  })
    .png()
    .toBuffer();
  return buf.toString('base64');
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('HTTP BYOK image providers & auto-selection', () => {
  it('calls OpenAI-compatible images/generations endpoint and resizes to target dimensions', async () => {
    const dir = await makeTempDir();
    const b64 = await makeSamplePngBase64();
    let seenAuth = '';
    let seenSize = '';
    const fetchImpl: FetchLike = async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenAuth = headers.Authorization ?? '';
      const body = JSON.parse(String(init?.body ?? '{}')) as { size?: string };
      seenSize = body.size ?? '';
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        async json() {
          return { data: [{ b64_json: b64 }] };
        },
        async text() {
          return '';
        },
        async arrayBuffer() {
          return new ArrayBuffer(0);
        },
      };
    };

    const provider = createOpenAIImageProvider({
      apiKey: 'sk-test-key',
      outputDir: dir,
      fetchImpl,
    });
    const out = await provider.generate({
      id: 'brief-openai-1',
      prompt: 'Warm travertine stone studio surface',
      aspectRatio: '4:5',
      targetWidth: 540,
      targetHeight: 675,
    });
    expect(seenAuth).toBe('Bearer sk-test-key');
    expect(seenSize).toBe('1024x1536');
    expect(out.providerId).toBe('openai');
    const meta = await inspectImage(out.path);
    expect(meta.width).toBe(540);
    expect(meta.height).toBe(675);
  });

  it('calls Gemini generateContent image endpoint and extracts inlineData PNG', async () => {
    const dir = await makeTempDir();
    const b64 = await makeSamplePngBase64();
    let seenKey = '';
    const fetchImpl: FetchLike = async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenKey = headers['x-goog-api-key'] ?? '';
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        async json() {
          return {
            candidates: [
              { content: { parts: [{ inlineData: { data: b64, mimeType: 'image/png' } }] } },
            ],
          };
        },
        async text() {
          return '';
        },
        async arrayBuffer() {
          return new ArrayBuffer(0);
        },
      };
    };

    const provider = createGeminiImageProvider({
      apiKey: 'gem-test-key',
      outputDir: dir,
      fetchImpl,
    });
    const out = await provider.generate({
      id: 'brief-gemini-1',
      prompt: 'Minimalist morning window light tabletop',
      aspectRatio: '1:1',
      targetWidth: 512,
      targetHeight: 512,
    });
    expect(seenKey).toBe('gem-test-key');
    expect(out.providerId).toBe('gemini');
    const meta = await inspectImage(out.path);
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(512);
  });

  it('falls back to stub-local when no BYOK env keys are present and picks openai/gemini when set', () => {
    const stub = createConfiguredAssetProvider({ outputDir: os.tmpdir(), env: {} });
    expect(stub.id).toBe('stub-local');

    const oa = createConfiguredAssetProvider({
      outputDir: os.tmpdir(),
      env: { OPENAI_API_KEY: 'sk-auto' },
    });
    expect(oa.id).toBe('openai');

    const gem = createConfiguredAssetProvider({
      outputDir: os.tmpdir(),
      env: { GEMINI_API_KEY: 'gem-auto' },
    });
    expect(gem.id).toBe('gemini');
  });
});
