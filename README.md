# SeedStudio

**SeedStudio** 是一套面向跨境电商与效果广告投放的 **Agent-First 本地优先静态营销视觉制造引擎与素材/模板供应层**（Static Marketing Asset Factory）：把「商品实拍图本地抠图 + 光影色温识别 → 23 套平台电商/独立站/投流旗舰框架矩阵化排产 → 原生 HTML 极速直出与 `v44` 活图层精修 → 29 条布局与平台合规审计 → 审图看板与投放 CSV 归因赢家裂变」整合为一套可自托管、零内置 LLM 的确定性生产工厂。

## 核心能力

- **本地免 Key 商品抠图与光影对齐**：基于 `@imgly/background-removal-node` 本地抠图并自动裁剪透明边，提取前景主体主色温（Kelvin）、主光源方向与投影倾角，同步注入母底图 Prompt（`assetBriefs`）与 `directional-contact` 双层方向接触阴影。
- **双模式批量排产**：
  - **Ad & Storefront Matrix（商业单图与投流矩阵，17 套）**：涵盖平台电商主图/SKU/详情页（`marketplace-main-hero`、`marketplace-sku-matrix`、`pdp-ingredient-anatomy`、`pdp-long-story`）、独立站视觉（`dtc-hero-banner`、`dtc-editorial-split`、`dtc-bento-grid`）及 10 套效果投流转化框架，支持 `1:1` / `4:5` / `9:16` / `16:9` 跨比例重排与 7 语种（`en/zh/de/fr/es/ja/ko`）。
  - **Product Series（一致性商品套图）**：统一 BrandKit 视觉基因，一键产出 `clean-hero`、`lifestyle-banner`、`spec-table`、`how-to-steps`、`whats-in-box`、`trust-guarantee` 全套电商详情/主图。
- **双渲染通道（`v44` 活图层 / `native-html` 极速直出）**：
  - `Editable v44`：全量编译为可逐层拖拽编辑的 `v44` 文档。
  - `Native HTML Fast (Lazy v44)`：Chromium 原生直出（完整保留毛玻璃 `backdrop-filter`、内阴影与渐变，2 张 4:5 海报约 2s），点击 **Refine Layers** 时按需懒编译为 `v44` 打开画布编辑器。
- **29 条自动化体检（22 布局 + 7 营销/合规）**：含 TikTok / IG Reels / YT Shorts 安全区、币种与语种一致性、品牌禁词、以及 Meta/TikTok 护肤/医疗宣称拒审风险预警（`ad-policy-risk`）。
- **审图看板 + 归因裂变闭环**：支持浏览器端上传商品图/场景图、复用历史 `BrandKit` & `Subject`、调用 BYOK 生图适配器（OpenAI / Gemini / 离线 Studio）自动生成母底图、快捷键审图、导入 Meta/TikTok 广告 CSV 自动计算因子升幅并一键 **Iterate Winner** 生成下一轮子批次。
- **三端统一入口**：Web 审图看板（`apps/web`）、确定性 CLI（`apps/cli`）、以及上下文预算受控的 15 工具 MCP Server（`apps/mcp-server`）。

## 快速开始（本地开发与试用）

环境要求：**Node.js >= 22.13**、`corepack`（`pnpm@12`）、以及系统 Chrome / Edge（或运行 `npx playwright install chromium`）。

```bash
corepack enable
corepack pnpm install
corepack pnpm build

# 启动本地审图看板（默认 http://127.0.0.1:4310/）
corepack pnpm board
```

### 常用验证命令

```bash
# 全仓构建、严格类型检查、ESLint、依赖边界检查与全部单元测试
corepack pnpm check

# 运行 30 项自动化 Golden Eval 基准评测
SEEDSTUDIO_MAX_CONTEXTS=2 corepack pnpm eval

# 启动 MCP Server（HTTP 模式，默认端口 3333）
node apps/mcp-server/dist/index.mjs --http --host 127.0.0.1 --port 3333
```

## Docker 部署

复制 `.env.example` 为 `.env`（按需填入 `OPENAI_API_KEY` 或 `GEMINI_API_KEY` 等 BYOK 配置），然后一键启动：

```bash
cp .env.example .env
docker compose up -d --build
```

默认暴露：
- MCP HTTP 服务：`http://127.0.0.1:3333`
- 持久化数据目录：`./data`（挂载至容器 `/data`，保存 SQLite 数据库与内容寻址素材库）

## 目录结构

| 路径 | 职责 |
| --- | --- |
| `packages/canvas-engine` | 隔离只读的 `v44` 画布内核、Playwright 渲染池与单图画布编辑器 UI |
| `packages/media-assets` | 本地抠图、透明边裁剪、光影色温分析、双层方向阴影合成与 BYOK 生图适配器 |
| `packages/storage` | SQLite WAL 持久化、作业队列租约与内容寻址对象存储 |
| `packages/template-dsl` | 23 套商业模板框架、Zod SSoT Schema、多语种排版缩放与 HTML 编译器 |
| `packages/creative-audit` | 29 条布局/营销/合规体检规则、Contact Sheet 与 30 项 Golden Eval |
| `packages/orchestrator` | 批处理编排、归因 CSV 分析、赢家裂变、导出打包与 Review HTTP 服务 |
| `apps/web` | 审图看板、上游建单向导、归因裂变弹窗与懒加载单图精修画布 |
| `apps/cli` | `seedstudio` 确定性命令行工具（18 条子命令） |
| `apps/mcp-server` | 15 工具上下文预算受控 MCP Server（stdio / HTTP） |

## 工程治理与架构文档

- 产品宪章、边界与长期路线图：[CONTEXT.md](./CONTEXT.md)
- 仓库工程约束与快测/门禁约定：[AGENTS.md](./AGENTS.md)
- 架构决策日志（ADR）：[docs/decisions/](./docs/decisions/)
- 已知能力边界台账：[docs/IMPOSSIBLE.md](./docs/IMPOSSIBLE.md)
- 界面与接口字典 / 状态机：[docs/feature-map.md](./docs/feature-map.md) · [docs/statechart.md](./docs/statechart.md)

## 开源协议与致谢

本项目采用 **MIT License** 开源（详见 [LICENSE](./LICENSE)）。`packages/canvas-engine` 基于 MIT 协议的 [DingCard](https://github.com/lottshin/DingCard) 核心画布与渲染引擎抽取隔离构建。
