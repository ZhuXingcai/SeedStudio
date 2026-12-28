# SeedStudio Context & Product Charter

> 本文件是 SeedStudio 的长期产品边界、领域术语与演进宪章单源。任何新功能规划、架构变更或外部 Agent 介入前，必须先核对本文件与 `docs/decisions/`。

## 1. 核心定位与第一性原理

- **产品定位**：面向跨境电商与效果广告投放的 **Agent-First 静态营销视觉制造引擎与素材/模板供应层**（Static Marketing Asset Factory）。
- **核心哲学**：多模态大模型能力每季度都在跃迁，**设计决策、卖点策划与创意探索应交由外部模型持续成长**；MCP 产品的长期护城河不是把输出锁死在过时的表单或一次性产物里，而是持续向模型提供高质量的**原料（商品抠图/光影元数据/BrandKit）+ 灵感骨架（商业母版与仿写协议）+ 确定性渲染引擎 + 29 条硬核视觉/合规质检闸门 + 人机批注反馈闭环**。

## 2. 系统职责边界（五条长期宪章）

1. **第一公民与零内置 LLM**：`apps/mcp-server` 与底层确定性引擎是第一公民。SeedStudio **零内置 LLM 编排、聊天框或文案生成逻辑**；所有“思考”（提炼卖点、多语种翻译、拆解竞品参考图、选模板、读 Contact Sheet 自愈）全部交给外部 MCP Agent（Claude / Cursor / Antigravity / OpenClaw）。
2. **模板供给模式（克制母版 + 无限仿写）**：官方内置模板封顶控制在 **~25 套跨品类旗舰母版**（当前 23 套，覆盖平台主图/SKU/详情页/独立站/投流矩阵与套图），不靠人工堆砌上百套垂直行业模板；真正的无限扩展靠**外部 Agent 参考图仿写协议（`get_guide` + `register_template_from_html` + 配套 Skill）与社区模板契约**。
3. **人机交互范式（吸收 `open-artifacts` 闭环）**：`apps/web` 克制定位为本地实时审图工作台——负责**高密画廊审图、5% 极轻微调（`SingleImageCanvasEditor`）、卡片级批注评论并一键回流给外部 MCP Agent、投放 CSV 归因复盘与归因 ZIP 导出**。现有建单表单与纯图像生成 BYOK 仅作无 Agent 兜底，不再向表单堆砌复杂 AI 策划流程。
4. **运行态与分发边界**：核心引擎坚持**本地优先单守护进程 + MCP / CLI / Agent Plugin（Skill）分发**，零云端后端依赖；公网仅按 Cloudflare-First 原则部署**纯静态零成本的展示与文档站**（用于开源门面与实测对比展示）。
5. **反膨胀与验证左移**：每类高成本、不确定的探索性能力必须走隔离的 `L2-Exp` 实验（先定成功门槛与默认终止日 Kill Date，不达标即清理）；凡靠肉眼发现的布局/美学硬伤，优先左移为 `creative-audit` 或 Golden Eval 自动检查。

## 3. 长期不做清单（Non-Goals）

以下方向明确划出 SeedStudio 主仓库长期边界，禁止顺手引入：

- **不做内置 LLM 编排器与网页端 AI 聊天室**（智能策划交给外部 Agent）。
- **不做视频剪辑、时间轴或 FFmpeg/图生视频渲染引擎**（仅保留复用静态引擎输出 `9:16` 分镜母帧 + 脚本清单给外部视频模型的轻接口）。
- **不做重型多租户云端 SaaS**（账号登录、团队 RBAC、支付计费、云端 GPU 调度集群）。
- **不做 Meta / TikTok / Amazon / Shopify 后台 OAuth 托管与自动发布**（坚持以归因命名 ZIP + CSV 开放文件协议解耦）。
- **不做全功能 Figma / Photoshop 笔刷级编辑器**（`canvas-engine` 只承接批量出图后的最后 5% 微调）。
- **不将官方内置模板库无上限扩充至 50–100+ 套**（避免回归成本与 MCP 上下文预算爆炸）。

## 4. 统一领域术语表

| 术语 | 代码/协议实体 | 唯一定义 |
| --- | --- | --- |
| **BrandKit** | `BrandKitRecord` / `brandId` | 品牌视觉设计系统（色板、字体、禁词、免责声明、默认语种与币种），相当于可复用的 `design-system` |
| **Subject** | `SubjectRecord` / `subjectId` | 已入库商品主体：含原图、本地透明抠图、Alpha 裁剪框及色温/主光源方向元数据 |
| **TemplateBlueprint** | `TemplateRecord` / `templateId` | 声明 `data-slot` 与跨比例重排规则的 HTML 模板蓝图（内置旗舰母版或 Agent 注册的私有模板） |
| **Batch** | `BatchRecord` / `batchId` | 一次排产批次，支持 `matrix`（投流/商业单图矩阵）与 `series`（一致性套图），遵循 `docs/statechart.md` 状态机 |
| **Variant** | `VariantRecord` / `variantId` | 批次下的单个变体（绑定模板 × 画幅 × 语种 × 切入点 × 场景底图），承载渲染 PNG、审计报告与按需 `v44` 文档 |
| **Contact Sheet** | `audit_batch` 输出 | 供外部多模态 Agent 一次检视的编号拼图，用于上下文受控下的视觉自检与自愈 |
| **Review Comment** | M1 规划协议 | 人类在审图看板上对特定 `variantId` 留下的结构化批注，供外部 MCP Agent 读取并定向重改 |

## 5. 长期分阶段路线图（M1 → M3）

- **M1 · `v0.2.0`（治理底座硬化 + 审图批注回流 + 多品类验证左移）**
  - 落盘 `CONTEXT.md`、`AGENTS.md`、首批 ADR、`docs/IMPOSSIBLE.md`。
  - 把新增/重构的 9 套商业旗舰模板与 3 个异构品类（护肤瓶 / 3C 硬件 / 家居）纳入自动化回归与视觉左移检查（拦截主体裁切、文字压主体、过密空白）。
  - 借鉴 `open-artifacts` 实现 **Review Comment 批注回流闭环**（Web 卡片留评 → MCP `list_review_comments` / `resolve_review_comment` 回流 Agent 重改）。
  - 拆分高频膨胀热点文件（`CreateBatchModal.tsx`、`matrix.ts`、`app.css`）。
- **M2 · `v0.3.0`（MCP 插件分发 + 参考图仿写 Skill + 社区共建）**
  - 补齐 `npx` 零门槛启动、内置演示样本、以及配套 **SeedStudio Agent Skill**（含竞品参考图仿写与自愈 SOP）。
  - 制定社区模板贡献契约与自动审计 CI；部署 Cloudflare 纯静态公网互动展厅与视觉化双语 `README.md`；面向开源与电商社区首发，建立真实 Issue 需求漏斗。
- **M3 · `v0.4.0+`（真实反馈驱动 + `L2-Exp` 隔离实验）**
  - 仅按 M2 外部真实需求推进主干（如社区模板包安装、静态 `9:16` 视频分镜母帧导出协议）。
  - 所有不确定探索（如纯视觉坐标版面反编译原型）必须走带 14 天 Kill Date 与量化成功门槛的 `L2-Exp` 实验。
