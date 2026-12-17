import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const ALLOWED_COMMENT_PATTERNS = [
  /^\s*(INVARIANT|TODO|FIXME|NOTE)\(SEED-\d+\):/i,
  /^\s*eslint(-disable|-enable)?(\s|$)/,
  /^\s*@ts-(expect-error|ignore|nocheck)\b/,
  /^\s*\/{1,2}\s*<reference\b/,
  /^\s*(v8|c8)\s+ignore\b/,
  /^\s*@vitest-environment\b/,
  /^\s*(@license|Copyright\s*\(c\))/i,
];

function walkSubtree(node, visitor, seen = new WeakSet()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  visitor(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item.type === 'string') walkSubtree(item, visitor, seen);
      }
    } else if (value && typeof value.type === 'string') {
      walkSubtree(value, visitor, seen);
    }
  }
}

function getCalleeLabel(callee) {
  if (!callee) return null;
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
    const obj = callee.object.type === 'Identifier' ? callee.object.name : '';
    return obj ? `${obj}.${callee.property.name}` : callee.property.name;
  }
  return null;
}

const seedstudioPlugin = {
  meta: { name: 'seedstudio', version: '0.1.0' },
  rules: {
    'no-useless-comments': {
      meta: {
        type: 'suggestion',
        docs: { description: 'Disallow useless explanatory or hack-excusing comments in SeedStudio code.' },
        schema: [],
      },
      create(context) {
        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              if (comment.type === 'Block' && comment.value.startsWith('*')) continue;
              const trimmed = comment.value.trim();
              if (!trimmed) continue;
              if (ALLOWED_COMMENT_PATTERNS.some((re) => re.test(trimmed))) continue;
              context.report({
                loc: comment.loc,
                message:
                  'Useless or hack-excusing comment is forbidden in SeedStudio code. Express intent via clear naming/types, use JSDoc (/** ... */) for public contracts, or document rare invariants as // INVARIANT(SEED-<id>): <reason>.',
              });
            }
          },
        };
      },
    },

    'no-bare-timers': {
      meta: {
        type: 'problem',
        docs: { description: 'Disallow bare setTimeout/requestAnimationFrame readiness patches outside canvas-engine.' },
        schema: [],
      },
      create(context) {
        return {
          CallExpression(node) {
            const label = getCalleeLabel(node.callee);
            if (!label) return;
            const fnName = label.includes('.') ? label.split('.').pop() : label;
            if (fnName === 'requestAnimationFrame') {
              context.report({
                node,
                message:
                  'Bare requestAnimationFrame readiness patches are forbidden outside packages/canvas-engine. Use deterministic asset/layout readiness helpers (waitForImagesAndFonts or Playwright web-first assertions) instead.',
              });
            } else if (fnName === 'setTimeout') {
              context.report({
                node,
                message:
                  'Bare setTimeout is forbidden outside packages/canvas-engine. Use waitForImagesAndFonts for render readiness, AbortSignal.timeout(ms) for timeouts, or node:timers/promises for explicit async delays.',
              });
            }
          },
        };
      },
    },

    'no-bare-use-effect-fetch': {
      meta: {
        type: 'problem',
        docs: { description: 'Disallow bare fetch/axios/api calls directly inside useEffect in apps/web.' },
        schema: [],
      },
      create(context) {
        return {
          CallExpression(node) {
            const label = getCalleeLabel(node.callee);
            if (label !== 'useEffect' && label !== 'React.useEffect') return;
            const callback = node.arguments[0];
            if (!callback) return;
            walkSubtree(callback, (inner) => {
              if (inner.type !== 'CallExpression') return;
              const innerLabel = getCalleeLabel(inner.callee);
              if (!innerLabel) return;
              if (
                innerLabel === 'fetch' ||
                innerLabel === 'window.fetch' ||
                innerLabel === 'globalThis.fetch' ||
                innerLabel === 'axios' ||
                innerLabel.startsWith('axios.') ||
                innerLabel.startsWith('api.') ||
                innerLabel.startsWith('apiClient.')
              ) {
                context.report({
                  node: inner,
                  message: `Bare data fetching (${innerLabel}) inside useEffect is forbidden in apps/web. Move data fetching and synchronization into a controlled store or query hook under apps/web/src/state/ or apps/web/src/hooks/.`,
                });
              }
            });
          },
        };
      },
    },

    'no-mcp-raw-dumps': {
      meta: {
        type: 'problem',
        docs: { description: 'Disallow raw Base64 or full-v44 dumps in default apps/mcp-server tool responses.' },
        schema: [],
      },
      create(context) {
        return {
          Literal(node) {
            if (typeof node.value === 'string' && /data:image\//i.test(node.value)) {
              context.report({
                node,
                message:
                  'Raw data:image/ Base64 strings are forbidden in apps/mcp-server responses. Return handle IDs (assetId/variantId), file paths, or <=2 numbered Contact Sheet image blocks.',
              });
            }
          },
          TemplateElement(node) {
            if (/data:image\//i.test(node.value.raw)) {
              context.report({
                node,
                message:
                  'Raw data:image/ Base64 templates are forbidden in apps/mcp-server responses. Return handle IDs, file paths, or <=2 numbered Contact Sheet image blocks.',
              });
            }
          },
          CallExpression(node) {
            if (
              node.callee.type === 'MemberExpression' &&
              !node.callee.computed &&
              node.callee.property.type === 'Identifier' &&
              node.callee.property.name === 'toString' &&
              node.arguments[0]?.type === 'Literal' &&
              (node.arguments[0].value === 'base64' || node.arguments[0].value === 'base64url')
            ) {
              context.report({
                node,
                message:
                  "Raw .toString('base64') encoding in apps/mcp-server risks blowing the MCP context budget. Return handle IDs / file paths, or delegate Contact Sheet encoding to the dedicated creative-audit image helper.",
              });
            }
          },
          Property(node) {
            if (node.parent?.type !== 'ObjectExpression') return;
            const keyName =
              node.key.type === 'Identifier' && !node.computed
                ? node.key.name
                : node.key.type === 'Literal'
                  ? String(node.key.value)
                  : null;
            if (keyName === 'documentV44' || keyName === 'slides') {
              context.report({
                node,
                message: `Dumping full v44 field "${keyName}" in an apps/mcp-server response violates the context budget. Return a variantId / documentHandle and summary metrics instead.`,
              });
            }
          },
          AssignmentExpression(node) {
            if (node.left.type !== 'MemberExpression') return;
            const prop = node.left.property;
            const keyName =
              prop.type === 'Identifier' && !node.left.computed
                ? prop.name
                : prop.type === 'Literal'
                  ? String(prop.value)
                  : null;
            if (keyName === 'documentV44' || keyName === 'slides') {
              context.report({
                node,
                message: `Assigning full v44 field "${keyName}" in an apps/mcp-server response violates the context budget. Return a variantId / documentHandle and summary metrics instead.`,
              });
            }
          },
        };
      },
    },
  },
};

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-render/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/eval-out/**',
      '**/.dependency-cruiser.cjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts,js,mjs}'],
    languageOptions: {
      globals: { ...globals.es2022 },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['packages/canvas-engine/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    files: [
      'apps/**/*.{ts,tsx}',
      'packages/storage/**/*.ts',
      'packages/media-assets/**/*.ts',
      'packages/template-dsl/**/*.ts',
      'packages/creative-audit/**/*.ts',
      'packages/orchestrator/**/*.ts',
    ],
    plugins: { seedstudio: seedstudioPlugin },
    rules: {
      'seedstudio/no-useless-comments': 'error',
      'seedstudio/no-bare-timers': 'error',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: {
      'react-hooks': reactHooks,
      seedstudio: seedstudioPlugin,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'seedstudio/no-bare-use-effect-fetch': 'error',
    },
  },
  {
    files: ['apps/web/src/hooks/**/*.{ts,tsx}', 'apps/web/src/state/**/*.{ts,tsx}'],
    rules: {
      'seedstudio/no-bare-use-effect-fetch': 'off',
    },
  },
  {
    files: ['apps/mcp-server/src/**/*.ts'],
    ignores: ['apps/mcp-server/src/**/*.test.ts'],
    plugins: { seedstudio: seedstudioPlugin },
    rules: {
      'seedstudio/no-mcp-raw-dumps': 'error',
    },
  },
  {
    files: [
      'packages/{storage,media-assets,template-dsl,creative-audit,orchestrator}/**/*.ts',
      'packages/canvas-engine/scripts/**/*.mjs',
      'packages/canvas-engine/src/render-node/**/*.ts',
      'apps/{cli,mcp-server}/**/*.ts',
    ],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
);
