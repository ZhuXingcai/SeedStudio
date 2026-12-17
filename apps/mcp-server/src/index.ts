import { realpathSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  SeedStudioOrchestrator,
  type OrchestratorSummary,
  type SeedStudioOrchestratorOptions,
} from '@seedstudio/orchestrator';
import { createSeedStudioMcpServer, type SeedStudioMcpRuntime } from './server.js';

export interface McpServerStubStatus {
  readonly name: '@seedstudio/mcp-server';
  readonly modes: readonly OrchestratorSummary['mode'][];
}

/** MCP server status descriptor preserved for downstream callers. */
export function getMcpStubStatus(): McpServerStubStatus {
  return { name: '@seedstudio/mcp-server', modes: ['matrix', 'series'] };
}

export { createSeedStudioMcpServer, type SeedStudioMcpRuntime };

const MAX_MCP_HTTP_BODY_BYTES = 2 * 1024 * 1024;

export interface StartHttpMcpServerOptions {
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly maxBodyBytes?: number | undefined;
  readonly orchestratorOptions?: SeedStudioOrchestratorOptions | undefined;
}

/** Start a Streamable HTTP MCP server endpoint alongside shared SeedStudioOrchestrator. */
export async function startStreamableHttpMcpServer(
  options: StartHttpMcpServerOptions = {},
): Promise<{ readonly url: string; close(): Promise<void> }> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 3333;
  const maxBodyBytes = options.maxBodyBytes ?? MAX_MCP_HTTP_BODY_BYTES;
  const orchestrator = SeedStudioOrchestrator.create(options.orchestratorOptions);

  const server = http.createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      for await (const chunk of req) {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer);
        totalBytes += buf.byteLength;
        if (totalBytes > maxBodyBytes) {
          req.resume();
          res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              error: { code: -32000, message: `Payload Too Large: exceeds ${maxBodyBytes} byte limit` },
              id: null,
            }),
          );
          return;
        }
        chunks.push(buf);
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      let parsedBody: unknown;
      if (raw.length > 0) {
        try {
          parsedBody = JSON.parse(raw) as unknown;
        } catch (error) {
          if (error instanceof SyntaxError) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                error: { code: -32700, message: `Invalid JSON: ${error.message}` },
                id: null,
              }),
            );
            return;
          }
          throw error;
        }
      }

      const requestRuntime = createSeedStudioMcpServer({ orchestrator });
      const transport = new StreamableHTTPServerTransport({
        enableJsonResponse: true,
      });

      let cleanedUp = false;
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        void transport.close().catch(() => undefined);
        void requestRuntime.close().catch(() => undefined);
      };
      res.once('close', cleanup);

      await requestRuntime.server.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
    })().catch((error) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      }
    });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    await orchestrator.close().catch(() => undefined);
    throw error;
  }

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  return {
    url: `http://${host}:${actualPort}/mcp`,
    async close(): Promise<void> {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
      await orchestrator.close();
    },
  };
}

export function parseMcpCliArgs(argv: readonly string[]): {
  readonly http: boolean;
  readonly port: number;
  readonly host?: string | undefined;
} {
  const parsed = parseArgs({
    args: [...argv],
    options: {
      http: { type: 'boolean' },
      port: { type: 'string' },
      host: { type: 'string' },
    },
    strict: true,
  });

  let port = 3333;
  if (parsed.values.port !== undefined) {
    const trimmed = parsed.values.port.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new Error(`Invalid --port value "${parsed.values.port}"`);
    }
    port = Number.parseInt(trimmed, 10);
    if (port < 0 || port > 65535) {
      throw new Error(`Port out of range (0-65535): ${port}`);
    }
  }

  let host: string | undefined;
  if (parsed.values.host !== undefined) {
    const trimmedHost = parsed.values.host.trim();
    if (trimmedHost.length === 0) {
      throw new Error('--host cannot be empty');
    }
    host = trimmedHost;
  }

  return {
    http: parsed.values.http ?? false,
    port,
    ...(host !== undefined ? { host } : {}),
  };
}

async function runMain(): Promise<void> {
  const cli = parseMcpCliArgs(process.argv.slice(2));

  if (cli.http) {
    const running = await startStreamableHttpMcpServer({
      port: cli.port,
      ...(cli.host !== undefined ? { host: cli.host } : {}),
    });
    process.stderr.write(`SeedStudio MCP Streamable HTTP listening at ${running.url}\n`);
    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      void running.close().finally(() => process.exit(0));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    return;
  }

  const runtime = createSeedStudioMcpServer();
  const transport = new StdioServerTransport();
  await runtime.server.connect(transport);

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    void runtime.close().finally(() => {
      process.exit(0);
    });
  };

  process.stdin.once('end', shutdown);
  process.stdin.once('close', shutdown);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

function runDirectly(): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(path.resolve(arg)) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (runDirectly()) {
  void runMain().catch((error) => {
    process.stderr.write(`SeedStudio MCP fatal error: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
