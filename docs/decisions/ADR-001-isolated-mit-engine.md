# ADR-001：抽取独立 MIT 画布渲染内核而非直接耦合外部参考仓库（2026-12-16）

- **背景**：SeedStudio 需要稳定的 HTML→可编辑 `v44` 活图层引擎与 Playwright 渲染池，早期原型调研自外部 MIT 开源画布参考项目。若直接在参考项目上二次魔改，上游同步、目录耦合与个人卡片/社媒假设会严重拖累跨境电商批量生产架构。
- **决定**：将核心画布模型、HTML 导入器、Playwright 渲染池与单图精修 UI 抽离为独立的 `packages/canvas-engine` 包，通过单向依赖边界（`.dependency-cruiser.cjs`）隔离在独立仓库 `SeedStudio` 中。
- **放弃方案及原因**：
  - *直接 Fork 外部参考项目并叠加电商功能*：耦合过重，卡片社媒模型与电商批量矩阵/SKU/归因模型冲突，后续维护成本高。
  - *从零手写 Canvas/SVG 编辑器与排版引擎*：重复造轮子周期过长，且难以达到同等的 DOM→矢量活图层保真度。
- **影响范围**：`packages/canvas-engine/**`、`.dependency-cruiser.cjs`、`THIRD_PARTY_NOTICES.md`（保留 MIT 协议合规致谢）。
