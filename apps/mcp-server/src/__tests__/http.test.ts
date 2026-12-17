import { existsSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { parseMcpCliArgs, startStreamableHttpMcpServer } from '../index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = path.join(os.tmpdir(), `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('apps/mcp-server Streamable HTTP transport', () => {
  it('supports multiple sequential requests and multiple clients over StreamableHTTPClientTransport and returns 400 on malformed JSON', async () => {
    const dir = makeTempDir('seed-mcp-http-');
    const server = await startStreamableHttpMcpServer({
      host: '127.0.0.1',
      port: 0,
      orchestratorOptions: { dataDir: dir },
    });

    const client1 = new Client({ name: 'http-client-1', version: '0.1.0' });
    const transport1 = new StreamableHTTPClientTransport(new URL(server.url));

    const client2 = new Client({ name: 'http-client-2', version: '0.1.0' });
    const transport2 = new StreamableHTTPClientTransport(new URL(server.url));

    try {
      await client1.connect(transport1);
      const listing = await client1.listTools();
      expect(listing.tools).toHaveLength(15);

      const guideRes = await client1.callTool({
        name: 'get_guide',
        arguments: { topic: 'slot-html' },
      });
      expect(guideRes.isError).not.toBe(true);
      const guideText = (guideRes.content as Array<{ type: string; text?: string }>)
        .filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('');
      const guideParsed = JSON.parse(guideText) as { topic: string; text: string };
      expect(guideParsed.topic).toBe('slot-html');
      expect(guideParsed.text).toContain('data-slot');

      await client2.connect(transport2);
      const templatesRes = await client2.callTool({
        name: 'list_templates',
        arguments: {},
      });
      expect(templatesRes.isError).not.toBe(true);
      const templatesText = (templatesRes.content as Array<{ type: string; text?: string }>)
        .filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('');
      const templatesParsed = JSON.parse(templatesText) as { total: number; templates: unknown[] };
      expect(templatesParsed.total).toBeGreaterThanOrEqual(16);

      const badJsonRes = await fetch(server.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{not-valid-json',
      });
      expect(badJsonRes.status).toBe(400);

      const oversizedRes = await fetch(server.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 99, pad: 'x'.repeat(2 * 1024 * 1024 + 4096) }),
      });
      expect(oversizedRes.status).toBe(413);
    } finally {
      await client1.close().catch(() => undefined);
      await client2.close().catch(() => undefined);
      await server.close();
    }
  });

  it('enforces strict CLI flag parsing for --port and --host', () => {
    expect(() => parseMcpCliArgs(['--http', '--port'])).toThrow();
    expect(() => parseMcpCliArgs(['--http', '--host'])).toThrow();
    expect(() => parseMcpCliArgs(['--http', '--port', '0', '--typo-flag'])).toThrow();
    expect(() => parseMcpCliArgs(['--http', '--host', ''])).toThrow();
    expect(() => parseMcpCliArgs(['--http', '--port', ''])).toThrow();
    expect(() => parseMcpCliArgs(['--http', '--port', '70000'])).toThrow();
    expect(parseMcpCliArgs(['--http', '--port', '4123', '--host', '127.0.0.1'])).toEqual({
      http: true,
      port: 4123,
      host: '127.0.0.1',
    });
  });
});
