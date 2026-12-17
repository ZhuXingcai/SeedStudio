import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const shared = {
    bundle: true,
    format: 'esm',
    packages: 'external',
    sourcemap: true,
    target: 'es2022',
    logLevel: 'silent',
  };

  await Promise.all([
    esbuild.build({
      ...shared,
      platform: 'neutral',
      entryPoints: [resolve(pkgRoot, 'src/index.ts')],
      outfile: resolve(pkgRoot, 'dist/index.js'),
    }),
    esbuild.build({
      ...shared,
      platform: 'node',
      entryPoints: [resolve(pkgRoot, 'src/render-node/index.ts')],
      outfile: resolve(pkgRoot, 'dist/render-node/index.js'),
    }),
    esbuild.build({
      ...shared,
      platform: 'browser',
      entryPoints: [resolve(pkgRoot, 'src/dom/index.ts')],
      outfile: resolve(pkgRoot, 'dist/dom/index.js'),
    }),
    esbuild.build({
      ...shared,
      platform: 'browser',
      jsx: 'automatic',
      entryPoints: [resolve(pkgRoot, 'src/render-page/renderPage.tsx')],
      outfile: resolve(pkgRoot, 'dist/render-page/renderPage.js'),
      loader: { '.css': 'empty' },
    }),
    esbuild.build({
      ...shared,
      platform: 'browser',
      jsx: 'automatic',
      entryPoints: [resolve(pkgRoot, 'src/ui/index.ts')],
      outfile: resolve(pkgRoot, 'dist/ui/index.js'),
    }),
  ]);

  const uiDistDir = resolve(pkgRoot, 'dist/ui');
  mkdirSync(uiDistDir, { recursive: true });
  copyFileSync(resolve(pkgRoot, 'src/ui/styles.css'), resolve(uiDistDir, 'styles.css'));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
