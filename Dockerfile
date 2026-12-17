FROM node:22-slim AS builder
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/canvas-engine/package.json ./packages/canvas-engine/
COPY packages/storage/package.json ./packages/storage/
COPY packages/media-assets/package.json ./packages/media-assets/
COPY packages/template-dsl/package.json ./packages/template-dsl/
COPY packages/creative-audit/package.json ./packages/creative-audit/
COPY packages/orchestrator/package.json ./packages/orchestrator/
COPY apps/cli/package.json ./apps/cli/
COPY apps/mcp-server/package.json ./apps/mcp-server/
COPY apps/web/package.json ./apps/web/

RUN CI=true npm_config_onnxruntime_node_install_cuda=skip corepack pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps ./apps

RUN corepack pnpm build

FROM builder AS prod-deps

RUN CI=true npm_config_onnxruntime_node_install_cuda=skip corepack pnpm install --frozen-lockfile --prod --offline \
    && rm -rf packages/*/src packages/*/scripts packages/*/tsconfig*.json packages/*/*.test.* packages/canvas-engine/dist packages/canvas-engine/dist-render

FROM node:22-slim AS final

ENV NODE_ENV=production \
    SEEDSTUDIO_IMAGE=1 \
    SEEDSTUDIO_DATA_DIR=/data \
    SEEDSTUDIO_FONT_CACHE_DIR=/data/font-cache \
    SEEDSTUDIO_WEB_DIST_DIR=/app/apps/web/dist \
    SEEDSTUDIO_MAX_CONTEXTS=2 \
    PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
    HOME=/home/node

WORKDIR /app

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/packages ./packages
COPY --from=prod-deps /app/apps/mcp-server/node_modules ./apps/mcp-server/node_modules

RUN node ./packages/canvas-engine/node_modules/playwright-core/cli.js install --with-deps chromium \
    && apt-get update \
    && apt-get install -y --no-install-recommends fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*

COPY deploy/fontconfig.conf /etc/fonts/local.conf
COPY package.json pnpm-workspace.yaml ./
COPY apps/cli/package.json ./apps/cli/package.json
COPY apps/mcp-server/package.json ./apps/mcp-server/package.json
COPY --from=builder /app/packages/canvas-engine/dist ./packages/canvas-engine/dist
COPY --from=builder /app/packages/canvas-engine/dist-render ./packages/canvas-engine/dist-render
COPY --from=builder /app/packages/template-dsl/SKILL.md ./packages/template-dsl/SKILL.md
COPY --from=builder /app/apps/cli/dist ./apps/cli/dist
COPY --from=builder /app/apps/mcp-server/dist ./apps/mcp-server/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist
COPY fixtures ./fixtures

RUN chmod +x /app/apps/cli/dist/index.mjs /app/apps/mcp-server/dist/index.mjs \
    && ln -sf /app/apps/cli/dist/index.mjs /usr/local/bin/seedstudio \
    && ln -sf /app/apps/mcp-server/dist/index.mjs /usr/local/bin/seedstudio-mcp \
    && mkdir -p /data/font-cache /home/node/.cache \
    && chown -R node:node /data /home/node

USER node
EXPOSE 3333

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "require('node:net').connect(3333,'127.0.0.1',()=>process.exit(0)).on('error',()=>process.exit(1))"

CMD ["node", "/app/apps/mcp-server/dist/index.mjs", "--http", "--host", "0.0.0.0", "--port", "3333"]
