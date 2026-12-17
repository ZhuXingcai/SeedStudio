import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { SeedStudioOrchestrator, startReviewServer } from '../packages/orchestrator/src/index.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = process.env.SEEDSTUDIO_BOARD_HOST?.trim() || '127.0.0.1';
const portRaw = Number(process.env.SEEDSTUDIO_BOARD_PORT ?? 4310);
const port = Number.isInteger(portRaw) && portRaw >= 0 && portRaw <= 65535 ? portRaw : 4310;
const dataDir = path.resolve(
  process.env.SEEDSTUDIO_DATA_DIR?.trim() || path.join(ROOT_DIR, '.seedstudio'),
);
const webDistDir = path.resolve(
  process.env.SEEDSTUDIO_WEB_DIST_DIR?.trim() || path.join(ROOT_DIR, 'apps', 'web', 'dist'),
);

async function main(): Promise<void> {
  const orchestrator = SeedStudioOrchestrator.create({ dataDir });
  const server = await startReviewServer(orchestrator, {
    host,
    port,
    webDistDir,
  });

  process.stdout.write(`SeedStudio Review Board listening at ${server.url}\n`);
  process.stdout.write(`Data directory: ${dataDir}\n`);

  const shutdown = async () => {
    await server.close().catch(() => undefined);
    await orchestrator.close().catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
});
