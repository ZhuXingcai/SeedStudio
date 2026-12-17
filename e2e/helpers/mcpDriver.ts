import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { getRepoRoot, resolveMcpEntryPath } from './liveGate.js';

export const MCP_MAX_TOOL_DESC_CHARS = 500;
export const MCP_MAX_CATALOG_CHARS = 28_000;
export const MCP_MAX_LIST_TEMPLATES_CHARS = 15_000;
export const MCP_MAX_CONTACT_SHEETS = 2;

export interface McpToolDefinition {
  readonly name: string;
  readonly description?: string | undefined;
  readonly inputSchema?: unknown;
}

export interface McpContentBlock {
  readonly type: string;
  readonly text?: string | undefined;
  readonly data?: string | undefined;
  readonly mimeType?: string | undefined;
}

export interface McpCallResult {
  readonly raw: unknown;
  readonly isError: boolean;
  readonly content: readonly McpContentBlock[];
  readonly text: string;
  readonly images: readonly McpContentBlock[];
  readonly parsedJson: unknown;
  readonly serializedChars: number;
}

export interface McpResourceDefinition {
  readonly uri: string;
  readonly name?: string | undefined;
  readonly description?: string | undefined;
  readonly mimeType?: string | undefined;
}

interface JsonRpcResponse {
  readonly id?: number | string | undefined;
  readonly result?: unknown;
  readonly error?: { readonly code?: number; readonly message?: string; readonly data?: unknown } | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tryParseJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

/**
 * Opaque-box stdio JSON-RPC client for `apps/mcp-server`.
 * Communicates strictly over stdin/stdout newline-delimited JSON-RPC 2.0.
 */
export class McpStdioClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private buffer = '';
  private readonly stderrLines: string[] = [];
  private readonly pending = new Map<
    number,
    { resolve: (value: JsonRpcResponse) => void; reject: (error: Error) => void }
  >();

  /** Spawns the MCP server process and completes the MCP initialize handshake. */
  async connect(options: {
    readonly cwd?: string | undefined;
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
    readonly timeoutMs?: number | undefined;
  } = {}): Promise<void> {
    if (this.child) return;
    const entryPath = resolveMcpEntryPath();
    const cwd = options.cwd ?? getRepoRoot();
    const child = spawn(process.execPath, [entryPath], {
      cwd,
      env: { ...process.env, ...(options.env ?? {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (chunk: string) => {
      this.handleStdoutChunk(chunk);
    });
    child.stderr.on('data', (chunk: string) => {
      this.stderrLines.push(chunk);
    });
    child.on('exit', (code: number | null) => {
      const error = new Error(
        `MCP server exited unexpectedly (code=${code ?? 'null'}): ${this.stderrLines.join('').slice(-500)}`,
      );
      for (const waiter of this.pending.values()) {
        waiter.reject(error);
      }
      this.pending.clear();
      this.child = null;
    });

    try {
      await this.request(
        'initialize',
        {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'seedstudio-e2e', version: '0.1.0' },
        },
        options.timeoutMs ?? 20_000,
      );
      this.notify('notifications/initialized', {});
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  /** Lists all exposed MCP tools and computes the serialized catalog character count. */
  async listTools(): Promise<{ readonly tools: readonly McpToolDefinition[]; readonly serializedChars: number }> {
    const result = await this.request('tools/list', {});
    const serializedChars = JSON.stringify(result).length;
    if (!isRecord(result) || !Array.isArray(result.tools)) {
      throw new Error(`Invalid tools/list response: ${JSON.stringify(result)}`);
    }
    return {
      tools: result.tools as readonly McpToolDefinition[],
      serializedChars,
    };
  }

  /** Calls a named MCP tool and returns normalized text/image blocks plus JSON payload. */
  async callTool(
    name: string,
    args: Readonly<Record<string, unknown>> = {},
    timeoutMs = 60_000,
  ): Promise<McpCallResult> {
    const result = await this.request('tools/call', { name, arguments: args }, timeoutMs);
    const serializedChars = JSON.stringify(result).length;
    const isError = isRecord(result) && result.isError === true;
    const rawContent = isRecord(result) && Array.isArray(result.content) ? result.content : [];
    const content = rawContent.filter(isRecord) as unknown as McpContentBlock[];
    const text = content
      .filter((item) => item.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text ?? '')
      .join('\n');
    const images = content.filter((item) => item.type === 'image');
    return {
      raw: result,
      isError,
      content,
      text,
      images,
      parsedJson: tryParseJson(text),
      serializedChars,
    };
  }

  /** Lists available MCP resources. */
  async listResources(): Promise<readonly McpResourceDefinition[]> {
    const result = await this.request('resources/list', {});
    if (!isRecord(result) || !Array.isArray(result.resources)) {
      throw new Error(`Invalid resources/list response: ${JSON.stringify(result)}`);
    }
    return result.resources as readonly McpResourceDefinition[];
  }

  /** Reads a specific MCP resource URI. */
  async readResource(uri: string): Promise<{ readonly raw: unknown; readonly text: string }> {
    const result = await this.request('resources/read', { uri });
    const contents = isRecord(result) && Array.isArray(result.contents) ? result.contents : [];
    const text = contents
      .filter(isRecord)
      .map((entry) => (typeof entry.text === 'string' ? entry.text : ''))
      .join('\n');
    return { raw: result, text };
  }

  /** Closes stdin and terminates the MCP server child process cleanly. */
  async close(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = null;
    try {
      child.stdin.end();
    } catch {
      /* ignore already-closed stdin */
    }
    const timerCancel = new AbortController();
    try {
      await Promise.race([
        new Promise<void>((resolve) => {
          child.once('exit', () => resolve());
        }),
        delay(1_500, undefined, { ref: false, signal: timerCancel.signal })
          .then(() => {
            if (!child.killed) child.kill();
          })
          .catch(() => undefined),
      ]);
    } finally {
      timerCancel.abort();
    }
  }

  private handleStdoutChunk(chunk: string): void {
    this.buffer += chunk;
    for (;;) {
      const newlineIndex = this.buffer.indexOf('\n');
      if (newlineIndex < 0) break;
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line) as unknown;
      } catch {
        continue;
      }
      if (!isRecord(parsed)) continue;
      const response = parsed as unknown as JsonRpcResponse;
      if (typeof response.id === 'number') {
        const waiter = this.pending.get(response.id);
        if (waiter) {
          this.pending.delete(response.id);
          waiter.resolve(response);
        }
      }
    }
  }

  private notify(method: string, params: Readonly<Record<string, unknown>>): void {
    const child = this.child;
    if (!child) throw new Error('MCP client is not connected.');
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  private async request(
    method: string,
    params: Readonly<Record<string, unknown>>,
    timeoutMs = 30_000,
  ): Promise<unknown> {
    const child = this.child;
    if (!child) throw new Error('MCP client is not connected.');
    const id = this.nextId;
    this.nextId += 1;
    const payload = `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;

    const response = await new Promise<JsonRpcResponse>((resolve, reject) => {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const onAbort = () => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
      };
      timeoutSignal.addEventListener('abort', onAbort, { once: true });

      this.pending.set(id, {
        resolve: (res) => {
          timeoutSignal.removeEventListener('abort', onAbort);
          resolve(res);
        },
        reject: (err) => {
          timeoutSignal.removeEventListener('abort', onAbort);
          reject(err);
        },
      });
      child.stdin.write(payload);
    });

    if (response.error) {
      throw new Error(
        `MCP error (${response.error.code ?? 'unknown'}): ${response.error.message ?? 'unknown error'}`,
      );
    }
    return response.result;
  }
}

/** Validates MCP tool catalog budgets (`<= 500` chars/tool, `< 28_000` chars total). */
export function assertMcpToolCatalogBudgets(
  tools: readonly McpToolDefinition[],
  serializedChars: number,
): void {
  if (tools.length < 14 || tools.length > 15) {
    throw new Error(`Expected 14-15 MCP tools, received ${tools.length}`);
  }
  for (const tool of tools) {
    const len = (tool.description ?? '').length;
    if (len > MCP_MAX_TOOL_DESC_CHARS) {
      throw new Error(
        `MCP tool "${tool.name}" description length ${len} exceeds ${MCP_MAX_TOOL_DESC_CHARS} chars`,
      );
    }
  }
  if (serializedChars >= MCP_MAX_CATALOG_CHARS) {
    throw new Error(
      `MCP tools/list catalog length ${serializedChars} reaches/exceeds ${MCP_MAX_CATALOG_CHARS} chars`,
    );
  }
}

/** Validates `list_templates` output character budget (`<= 15_000` chars). */
export function assertListTemplatesBudget(result: McpCallResult): void {
  if (result.serializedChars > MCP_MAX_LIST_TEMPLATES_CHARS) {
    throw new Error(
      `list_templates serialized length ${result.serializedChars} exceeds ${MCP_MAX_LIST_TEMPLATES_CHARS} chars`,
    );
  }
}

/** Validates `audit_batch` Contact Sheet count (`<= 2` image blocks). */
export function assertContactSheetBudget(result: McpCallResult): void {
  if (result.images.length > MCP_MAX_CONTACT_SHEETS) {
    throw new Error(
      `audit_batch returned ${result.images.length} Contact Sheets (limit ${MCP_MAX_CONTACT_SHEETS})`,
    );
  }
}

/** Ensures a tool response text payload does not leak raw Base64 data URIs or full v44 document dumps. */
export function assertNoRawBase64OrV44Dump(result: McpCallResult): void {
  if (/data:image\//i.test(result.text)) {
    throw new Error('MCP text payload leaked raw data:image/ Base64 string');
  }
  if (/"documentV44"\s*:/.test(result.text) || /"slides"\s*:/.test(result.text)) {
    throw new Error('MCP text payload leaked raw v44 document/slides structure');
  }
}
