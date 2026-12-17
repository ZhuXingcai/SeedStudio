/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies are forbidden across all SeedStudio modules.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-unresolvable',
      severity: 'error',
      comment: 'All imports must resolve cleanly (prevents broken relative paths or unexported subpaths).',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'canvas-engine-barrel-only',
      severity: 'error',
      comment:
        'Packages outside packages/canvas-engine must import only its 5 public barrels (., ./render-node, ./dom, ./render-page, ./ui), never deep src/ internals.',
      from: {
        pathNot: '^packages/canvas-engine/',
      },
      to: {
        path: '^packages/canvas-engine/src/',
        pathNot: [
          '^packages/canvas-engine/src/index\\.ts$',
          '^packages/canvas-engine/src/render-node/index\\.ts$',
          '^packages/canvas-engine/src/dom/index\\.ts$',
          '^packages/canvas-engine/src/render-page/renderPage\\.tsx$',
          '^packages/canvas-engine/src/ui/index\\.ts$',
        ],
      },
    },
    {
      name: 'canvas-engine-is-leaf',
      severity: 'error',
      comment: 'packages/canvas-engine is a vendored isolated core and may not depend on any other SeedStudio workspace.',
      from: { path: '^packages/canvas-engine/' },
      to: { path: '^(apps|packages)/', pathNot: '^packages/canvas-engine/' },
    },
    {
      name: 'canvas-engine-core-purity',
      severity: 'error',
      comment:
        'packages/canvas-engine/src/core/ must stay pure TypeScript: no React, DOM/raster, Playwright, Node built-ins, or higher subpaths.',
      from: { path: '^packages/canvas-engine/src/core/' },
      to: {
        path: [
          '^packages/canvas-engine/src/(dom|ui|render-page|render-node)/',
          'node_modules/(react|react-dom|html-to-image|playwright|playwright-core)/',
        ],
      },
    },
    {
      name: 'canvas-engine-core-no-node-builtins',
      severity: 'error',
      comment: 'packages/canvas-engine/src/core/ must not import Node.js built-ins.',
      from: { path: '^packages/canvas-engine/src/core/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'canvas-engine-render-node-no-react-dom',
      severity: 'error',
      comment: 'packages/canvas-engine/src/render-node/ runs in Node/Playwright and must not import React, html-to-image, dom, ui, or render-page.',
      from: { path: '^packages/canvas-engine/src/render-node/' },
      to: {
        path: [
          '^packages/canvas-engine/src/(dom|ui|render-page)/',
          'node_modules/(react|react-dom|html-to-image)/',
        ],
      },
    },
    {
      name: 'canvas-engine-dom-no-react-node',
      severity: 'error',
      comment: 'packages/canvas-engine/src/dom/ must not import React, Playwright, Node built-ins, ui, render-page, or render-node.',
      from: { path: '^packages/canvas-engine/src/dom/' },
      to: {
        path: [
          '^packages/canvas-engine/src/(ui|render-page|render-node)/',
          'node_modules/(react|react-dom|playwright|playwright-core)/',
        ],
      },
    },
    {
      name: 'canvas-engine-dom-no-node-builtins',
      severity: 'error',
      comment: 'packages/canvas-engine/src/dom/ runs in browser DOM and must not import Node.js built-ins.',
      from: { path: '^packages/canvas-engine/src/dom/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'backend-no-react-dom-or-ui-barrels',
      severity: 'error',
      comment:
        'Backend packages and CLIs/MCP cannot import react, react-dom, html-to-image, or canvas-engine UI/DOM/render-page barrels.',
      from: {
        path: '^(packages/(storage|media-assets|template-dsl|creative-audit|orchestrator)|apps/(cli|mcp-server))/',
      },
      to: {
        path: [
          'node_modules/(react|react-dom|html-to-image)/',
          '^packages/canvas-engine/src/(ui|dom|render-page)/',
        ],
      },
    },
    {
      name: 'storage-and-media-no-canvas-engine',
      severity: 'error',
      comment: 'packages/storage and packages/media-assets must never depend on packages/canvas-engine.',
      from: { path: '^packages/(storage|media-assets)/' },
      to: { path: '^packages/canvas-engine/' },
    },
    {
      name: 'storage-is-leaf',
      severity: 'error',
      comment: 'packages/storage may not depend on other workspace packages.',
      from: { path: '^packages/storage/' },
      to: { path: '^(apps|packages)/', pathNot: '^packages/storage/' },
    },
    {
      name: 'media-assets-boundary',
      severity: 'error',
      comment: 'packages/media-assets may only import itself (or packages/storage if needed), never DSL/audit/orchestrator/apps.',
      from: { path: '^packages/media-assets/' },
      to: {
        path: '^(apps|packages)/',
        pathNot: '^packages/(media-assets|storage)/',
      },
    },
    {
      name: 'template-dsl-boundary',
      severity: 'error',
      comment: 'packages/template-dsl may only import @seedstudio/canvas-engine (. and ./render-node barrels).',
      from: { path: '^packages/template-dsl/' },
      to: {
        path: '^(apps|packages)/',
        pathNot: [
          '^packages/template-dsl/',
          '^packages/canvas-engine/src/index\\.ts$',
          '^packages/canvas-engine/src/render-node/index\\.ts$',
        ],
      },
    },
    {
      name: 'creative-audit-boundary',
      severity: 'error',
      comment: 'packages/creative-audit may only import @seedstudio/template-dsl and @seedstudio/canvas-engine (. and ./render-node barrels).',
      from: { path: '^packages/creative-audit/' },
      to: {
        path: '^(apps|packages)/',
        pathNot: [
          '^packages/creative-audit/',
          '^packages/template-dsl/',
          '^packages/canvas-engine/src/index\\.ts$',
          '^packages/canvas-engine/src/render-node/index\\.ts$',
        ],
      },
    },
    {
      name: 'orchestrator-boundary',
      severity: 'error',
      comment: 'packages/orchestrator may import template-dsl, creative-audit, media-assets, and storage — never canvas-engine directly or apps/*.',
      from: { path: '^packages/orchestrator/' },
      to: {
        path: '^(apps|packages)/',
        pathNot: '^packages/(orchestrator|template-dsl|creative-audit|media-assets|storage)/',
      },
    },
    {
      name: 'cli-boundary',
      severity: 'error',
      comment: 'apps/cli may import orchestrator, creative-audit, template-dsl, storage, and media-assets — never canvas-engine directly, apps/mcp-server, or apps/web.',
      from: { path: '^apps/cli/' },
      to: {
        path: '^(apps|packages)/',
        pathNot: [
          '^apps/cli/',
          '^packages/(orchestrator|creative-audit|template-dsl|storage|media-assets)/',
        ],
      },
    },
    {
      name: 'mcp-server-boundary',
      severity: 'error',
      comment: 'apps/mcp-server may import orchestrator, creative-audit, template-dsl, storage, and media-assets — never canvas-engine directly, apps/cli, or apps/web.',
      from: { path: '^apps/mcp-server/' },
      to: {
        path: '^(apps|packages)/',
        pathNot: [
          '^apps/mcp-server/',
          '^packages/(orchestrator|creative-audit|template-dsl|storage|media-assets)/',
        ],
      },
    },
    {
      name: 'web-boundary',
      severity: 'error',
      comment: 'apps/web may only import orchestrator client/types and canvas-engine (. and ./ui barrels) — never storage, SQLite, media-assets, template-dsl, creative-audit, or render-node.',
      from: { path: '^apps/web/' },
      to: {
        path: '^(apps|packages)/',
        pathNot: [
          '^apps/web/',
          '^packages/orchestrator/',
          '^packages/canvas-engine/src/index\\.ts$',
          '^packages/canvas-engine/src/ui/index\\.ts$',
        ],
      },
    },
    {
      name: 'web-no-node-or-sqlite',
      severity: 'error',
      comment: 'apps/web runs in the browser and must never import Node built-ins or backend packages.',
      from: { path: '^apps/web/' },
      to: {
        dependencyTypes: ['core'],
      },
    },
    {
      name: 'web-no-backend-npm-pkgs',
      severity: 'error',
      comment: 'apps/web cannot import backend npm packages (better-sqlite3, playwright-core, @imgly, sharp, @modelcontextprotocol/sdk).',
      from: { path: '^apps/web/' },
      to: {
        path: 'node_modules/(better-sqlite3|playwright|playwright-core|@imgly/background-removal-node|sharp|@modelcontextprotocol/sdk)/',
      },
    },
  ],
  options: {
    doNotFollow: {
      path: ['node_modules'],
    },
    exclude: {
      path: ['dist/', 'dist-render/', 'coverage/', 'eval-out/'],
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.base.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['types', 'import', 'node', 'default'],
      mainFields: ['types', 'typings', 'module', 'main'],
      extensions: ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '.json'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
