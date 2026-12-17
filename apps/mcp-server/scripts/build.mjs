import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(scriptDir, '..');

const EXTERNAL_PATH_MAP = new Map([
  ['@seedstudio/canvas-engine', '../../../packages/canvas-engine/dist/index.js'],
  ['@seedstudio/canvas-engine/render-node', '../../../packages/canvas-engine/dist/render-node/index.js'],
  ['better-sqlite3', '../../../packages/storage/node_modules/better-sqlite3/lib/index.js'],
  ['sharp', '../../../packages/media-assets/node_modules/sharp/lib/index.js'],
  ['@imgly/background-removal-node', '../../../packages/media-assets/node_modules/@imgly/background-removal-node/dist/index.mjs'],
]);

const seedstudioMcpPlugin = {
  name: 'seedstudio-mcp-externals',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      const mapped = EXTERNAL_PATH_MAP.get(args.path);
      if (mapped) {
        return { path: mapped, external: true };
      }
      if (
        args.path === 'zod' ||
        args.path === '@modelcontextprotocol/sdk' ||
        args.path.startsWith('@modelcontextprotocol/sdk/')
      ) {
        return { path: args.path, external: true };
      }
      return null;
    });

    build.onLoad({ filter: /packages[\\/]+media-assets[\\/]+src[\\/]+cutout\.ts$/ }, async (args) => {
      const source = await fs.readFile(args.path, 'utf8');
      const patched = source.replace(
        'createRequire(import.meta.url)',
        "createRequire(new URL('../../../packages/media-assets/package.json', import.meta.url))",
      );
      if (patched === source) {
        throw new Error(`Failed to patch createRequire(import.meta.url) in ${args.path}`);
      }
      return { contents: patched, loader: 'ts' };
    });
  },
};

await esbuild.build({
  entryPoints: [path.join(appDir, 'src', 'index.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: path.join(appDir, 'dist', 'index.mjs'),
  banner: {
    js: '#!/usr/bin/env node\nimport { createRequire as __seedstudioCreateRequire } from "node:module"; const require = __seedstudioCreateRequire(import.meta.url);',
  },
  plugins: [seedstudioMcpPlugin],
  logLevel: 'info',
});
