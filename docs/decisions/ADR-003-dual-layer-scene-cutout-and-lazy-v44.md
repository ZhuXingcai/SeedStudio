# ADR-003：采用 `native-html` 极速直出、懒编译 `v44` 与双层防裁切舞台（2026-12-17）

- **背景**：全量批量渲染时，每张图都先转 `v44` 矢量图会导致毛玻璃（`backdrop-filter`）、渐变与阴影保真度折损且耗时偏长；同时实拍验证暴露出：将整画幅合成后的 `scene + product` 直接用 `object-fit: cover` 塞进宽/矮子容器（如 9:16 详情长图上半屏或 4:5 Bento 宫格）时，会裁切掉瓶盖与瓶底，且全屏 Hero 模板易出现文字压商品标签。
- **决定**：
  1. 批量出图默认采用 `native-html` 极速直出（保留完整现代 CSS 视觉表现，2 张 4:5 约 2 秒），仅当用户在看板点击 **Refine Layers** 时才按需懒编译为 `v44` 文档打开单图画布编辑器。
  2. 商业模板主视觉区采用 **`scene_bg`（满幅场景 `object-fit: cover`）+ `hero_image`（透明抠图 `object-fit: contain` + 方向接触投影）**双层结构；无场景图时编译器自动隐藏 `scene_bg` 回退高质感画廊渐变底；全屏 Hero 采用文图分区网格杜绝文字遮挡主体。
  3. `ensureBuiltinTemplates` 同步比对 `version` 与 `htmlSource`，确保内置模板升级自动刷新既有 SQLite 工作区。
- **放弃方案及原因**：
  - *全批次默认预编译 `v44`*：批量生成慢、复杂 CSS 特效降级，且 80% 淘汰素材根本不需要进编辑器。
  - *单层 `hero_image` 强行 `object-fit: cover`*：跨比例重排（1:1 / 4:5 / 9:16 / 16:9）时不可避免切头切底。
- **影响范围**：`packages/orchestrator/src/queueWorker.ts`、`packages/orchestrator/src/adapters.ts`、`packages/template-dsl/src/frameworks/{matrix,marketplace,dtc}.ts`。
