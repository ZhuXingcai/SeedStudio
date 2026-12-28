# SeedStudio Repository Instructions

> 本文件是 SeedStudio 仓库的工程约束单源。产品边界与长期不做清单见 [CONTEXT.md](./CONTEXT.md)，架构决策见 [docs/decisions/](./docs/decisions/)，能力边界台账见 [docs/IMPOSSIBLE.md](./docs/IMPOSSIBLE.md)。

## 开发约定（dev-flow）

- 快测：`corepack pnpm --filter {target} test`
- 重测：`SEEDSTUDIO_MAX_CONTEXTS=2 corepack pnpm eval`
- 门禁：`SEEDSTUDIO_MAX_CONTEXTS=2 corepack pnpm build && corepack pnpm check && npx tsc -p e2e/tsconfig.json --noEmit && npx vitest run e2e/fixtures.test.ts e2e/guard.test.ts`
- 高风险：`packages/canvas-engine/**`、`packages/storage/**`、`packages/orchestrator/src/queueWorker.ts`、`packages/orchestrator/src/reviewServer.ts`、`apps/mcp-server/**`
- 禁改：`packages/canvas-engine/dist/**`、`packages/canvas-engine/dist-render/**`

## 工作站与验证纪律

1. **严控并发 Chromium 上下文**：本地运行任何渲染、评测或 E2E 测试必须设置 `SEEDSTUDIO_MAX_CONTEXTS=2`（绝不绕过 `scripts/e2e-guard.mjs` 在工作站跑无界全量浏览器套测）。
2. **分层控频**：修改单个包时先跑秒级快测（如 `corepack pnpm --filter @seedstudio/template-dsl test`），整轮开发完再跑合并门禁；仅当改动模板、渲染池或审计规则时补跑 30 项 Golden Eval。
3. **防错左移铁律**：
   - 凡是肉眼/人工发现的排版、抠图、对比度或契约缺陷，修复后必须补充可复现的单测、审计规则或 Eval 样本，并确认去掉修复时测试变红。
   - 禁止用静默 `try/catch`、盲加 `sleep`、针对单条样本写特判、或放宽失败断言来掩盖问题。

## 架构与代码护栏

- **严格只读依赖边界**：保持 `.dependency-cruiser.cjs` 定义的单向依赖，不允许跨层反向引用；`packages/canvas-engine` 保持独立隔离，不反向依赖业务包。
- **零内置 LLM 红线**：遵循 `CONTEXT.md`，不在本仓库内引入 LLM 策划/聊天编排器；纯图像生成仅保留现有可选 BYOK 适配器接口。
- **模板硬约束**：模板 HTML 禁止使用 `<table>` 与 `<span data-slot>`；所有 `SlotRole` 必须严格匹配 Zod 枚举；MCP 模板摘要总预算严格控制在 15,000 字符以内。
- **UI 变更同步契约**：任何 `apps/web` 新增或变更交互控件（`data-testid`）必须同步更新 `docs/feature-map.md`；任何状态机流转变更必须同步更新 `docs/statechart.md`。
- **热点文件棘轮（只拆不增）**：`apps/web/src/components/CreateBatchModal.tsx`（628 行）、`apps/web/src/styles/app.css`（1605 行）、`packages/template-dsl/src/frameworks/matrix.ts`（1335 行）已进入热点监控名单，后续新增能力优先拆出独立子模块，禁止继续无节制堆叠。
- **代码洁癖**：保持 ESLint 0 报错（无无用行内注释、`apps/web` 组件内不写裸 `useEffect` 拉数）与严格 TypeScript（`exactOptionalPropertyTypes` + `noUncheckedIndexedAccess`）。
