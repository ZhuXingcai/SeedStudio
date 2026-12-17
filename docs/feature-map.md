# SeedStudio Feature Map (`data-testid` & Driver Dictionary)

> Machine- and human-readable dictionary for UI regions, safe-area overlays, batch controls, CLI commands, and MCP tools. Any UI change must update this table alongside its `data-testid`.

## 1. Batch Review Dashboard (`apps/web`)

### URL Deep-Links & REST Contract
- `?batchId=<id>`: Selects a specific batch on load (defaults to `GET /api/batches/current`).
- `?variantId=<id>`: Focuses the matching variant card and auto-opens the on-demand `SingleImageCanvasEditor` modal on load.
- Review HTTP API (`packages/orchestrator/src/reviewServer.ts`): `GET /api/templates`, `GET|POST /api/brand-kits`, `GET /api/subjects`, `POST /api/subjects/upload`, `POST /api/batches/create`, `POST /api/batches/:id/generate-scenes`, `POST /api/batches/:id/attribution`, `POST /api/batches/:id/iterate`, `GET /api/batches`, `GET /api/batches/:id`, `POST /api/batches/:id/triage`, `POST /api/batches/:id/mutate`, `POST /api/variants/:id/decision`, `GET|PUT /api/variants/:id/v44`, `GET /api/variants/:id/(thumbnail|render)`, `GET /api/assets/:id`, `GET /api/batches/:id/export.zip`.

| Region / Control | `data-testid` | Interaction / Contract |
|---|---|---|
| Header & Batch Status | `review-board-header` | Displays `batchId`, batch switcher `<select>`, `data-mode` (`matrix` \| `series`), status pill (`batch-status-badge`), bilingual switch (`lang-toggle` / `lang-btn-zh` / `lang-btn-en`), `+ New Batch` trigger (`new-batch-btn`), `Attribution` trigger (`attribution-btn`), side-by-side compare toggle, and counts (`batch-progress-counts`) |
| Full-Screen Lightbox Preview | `lightbox-modal`, `lightbox-close-btn` | Opened by clicking any creative card artwork for full-resolution inspection with Prev/Next navigation, safe-area overlay, quick Keep/Reject, and direct jump into layer refinement |
| Upstream New Batch Wizard | `create-batch-modal` | Modal opened by `new-batch-btn` for reusing saved subjects (`create-subject-select`) or uploading product photo (`create-subject-file-input`, displays cutout preview `create-subject-preview` & detected lighting `create-subject-lighting`), optional scene (`create-scene-file-input`) or auto-scene generation (`create-auto-scenes-toggle`), reusing/saving BrandKits (`create-brand-select`, `create-save-brand-btn`), mode (`create-mode-matrix` / `create-mode-series`), render mode (`create-render-mode-v44` / `create-render-mode-native`), framework chips (`create-template-chips` / `create-template-<id>`), copy (`create-headline-input`, `create-cta-input`), and launching a rendered + audited batch (`create-batch-submit-btn` / `create-batch-cancel-btn`) |
| Attribution & Winner Iteration Modal | `attribution-modal` | Modal opened by `attribution-btn` for uploading (`attribution-csv-file-input`), pasting (`attribution-csv-textarea`), or loading demo Meta/TikTok CSV (`attribution-load-sample-btn`), running factor-lift analysis (`attribution-analyze-btn` -> `attribution-results`), and iterating the winner into a rendered child batch (`attribution-iterate-btn` / `attribution-close-btn`) |
| Export ZIP Button | `export-zip-btn` | Downloads `/api/batches/:id/export.zip` with `kept` (or passing `ready`) attribution-named PNGs + `manifest.csv` + `manifest.json` |
| Multi-Dimension Filter Panel | `filter-panel` | Combines native `<select>` filters across `filter-template`, `filter-scene`, `filter-angle`, `filter-locale`, `filter-ratio`, `filter-audit-status`, `filter-decision`, plus `filter-reset-btn` (always includes standard locales `en/de/fr/es/ja/ko/zh` and decisions `all/kept/rejected/pending/failed`) |
| Safe-Area Overlay Selector | `safe-area-toggle-none`, `safe-area-toggle-tiktok`, `safe-area-toggle-ig-reels`, `safe-area-toggle-yt-shorts` | Toggles semi-transparent platform UI occlusion overlays across all variant cards (`9:16` and `4:5` render occlusion bands from `safeAreaInsets`; `1:1` and `16:9` render a non-occluding frame badge) |
| Bulk Selection & Rewrite Bar | `bulk-selection-bar` | Controls `bulk-select-all`, `bulk-keep-btn`, `bulk-reject-btn`, and slot rewrite drawer (`bulk-slot-rewrite-open`) |
| Bulk Slot Rewrite Form | `bulk-slot-name-select`, `bulk-slot-value-input`, `bulk-brand-color-input`, `bulk-slot-apply-btn` | Rewrites slot text and/or hex brand color on selected variants (or visible variants if none selected) via `POST /api/batches/:id/mutate` and refreshes board |
| Variant Grid & Card | `variant-grid`, `variant-card`, `variant-card-<variantId>` | `variant-card-<variantId>` wraps `<article data-testid="variant-card" data-variant-id="<id>">` displaying thumbnail (`variant-thumbnail`), safe-area overlay (`variant-safe-area-overlay`), `factorTags` (`variant-factor-tags`), audit tier badges + expandable issues (`variant-audit-badges`), `Keep` (`variant-decision-keep`), `Reject` (`variant-decision-reject`), and `Refine Layers` (`variant-open-canvas-btn`) |
| On-Demand Single-Image Canvas Modal | `canvas-modal`, `canvas-editor-root` | Lazily mounts `@seedstudio/canvas-engine/ui` `SingleImageCanvasEditor` inside a bounded flex-column (`min-height: 0`) viewport for one `variantId`; `canvas-save-btn` persists updated `v44` via `PUT /api/variants/:id/v44`, refreshes board, and closes; `canvas-cancel-btn` discards |

### Keyboard Shortcuts (Review Board)
*(Active whenever `canvas-modal` is closed and focus is not inside `INPUT`, `TEXTAREA`, `SELECT`, or `contentEditable`.)*
- `ArrowLeft` / `ArrowRight` (or `K` / `J`): Previous / next variant focus
- `1` or `A`: Mark focused variant `kept`
- `2` or `X`: Mark focused variant `rejected`
- `S`: Cycle safe-area overlay (`none` → `tiktok` → `ig-reels` → `yt-shorts` → `none`)
- `E`: Open focused variant in `SingleImageCanvasEditor`

## 2. Deterministic CLI (`apps/cli`)

| Command | Purpose | Key Flags |
|---|---|---|
| `seedstudio brand upsert` | Create or update a BrandKit (palette, typography, forbidden words, disclaimers) | `--name <name>`, `--primary`, `--accent`, `--font`, `--json` |
| `seedstudio subject register` | Register a product/subject image with optional local `@imgly` cutout | `--name <name>`, `--image <path>`, `--no-cutout`, `--brand`, `--json` |
| `seedstudio template register` | Register `data-slot` HTML into `TemplateBlueprint` across `1:1/4:5/9:16/16:9` | `--html <path>`, `--ratios`, `--json` |
| `seedstudio template list` | List built-in (23 frameworks across marketplace, PDP, DTC storefront, ads & series) and private templates | `--mode`, `--ratio`, `--json` |
| `seedstudio template archive` | Archive or unarchive a template by ID | `--id <templateId>`, `--unarchive`, `--json` |
| `seedstudio template delete` | Delete a custom template by ID | `--id <templateId>`, `--json` |
| `seedstudio batch plan` | Plan `matrix` or `series` combinations + `assetBriefs` without rendering | `--mode`, `--config <path>`, `--json` |
| `seedstudio batch attach` | Validate & bind generated base scene assets to a planned batch | `--batch <id>`, `--assets <paths...>`, `--json` |
| `seedstudio batch generate-scenes` | Generate scene backgrounds from `assetBriefs` via BYOK OpenAI/Gemini or offline studio provider and attach to batch | `--batch <id>`, `--provider`, `--count`, `--model`, `--json` |
| `seedstudio batch attribution` | Import Meta/TikTok/SeedStudio CSV metrics, compute factor lift, and optionally iterate the winning variant | `--batch <id>`, `--csv <path>`, `--iterate`, `--json` |
| `seedstudio batch run` | Execute persistent SQLite queue (2–4 Chromium contexts) | `--batch <id>`, `--retry-failed-only`, `--json` |
| `seedstudio batch status` | Inspect batch status, counts, and compact variant handles | `--batch <id>`, `--status`, `--ratio`, `--locale`, `--json` |
| `seedstudio batch mutate` | Rewrite slot copy/brandColor or replay `FreeformAction[]` on selected variants | `--batch <id>`, `--variants`, `--slot`, `--brand-color`, `--json` |
| `seedstudio batch audit` | Run 22+7 P0/P1/P2 audit and emit numbered Contact Sheets | `--batch <id>`, `--json` |
| `seedstudio batch export` | Export attribution-named ZIP + `manifest.csv` / `manifest.json` | `--batch <id>`, `--out <dir>`, `--json` |
| `seedstudio batch iterate` | Lock winning attribution factors from a variant into a child `Planned` batch | `--variant <id>`, `--lock`, `--json` |
| `seedstudio eval run` | Run 30-item Golden Eval suite (`report.json` + `sheet.html`) | `--out <dir>`, `--json` |
| `seedstudio check` | Run offline document/template verification | `--file <path>`, `--json` |

## 3. Context-Budgeted MCP Tools (`apps/mcp-server`, 15 Tools)

- **Guide**: `get_guide` (`slot-html`, `matrix`, `series`, `audit`, `actions`, `naming`)
- **Brand & Subject**: `upsert_brand_kit`, `register_subject` (with local `@imgly` cutout)
- **Templates**: `list_templates`, `register_template_from_html`, `manage_template` (archive/delete)
- **Orchestration**: `plan_batch`, `attach_assets`, `submit_batch` (`retryFailedOnly`), `get_batch_status`
- **Mutation, Audit & Delivery**: `mutate_variants`, `audit_batch` (<=2 Contact Sheets), `open_review_board`, `export_batch`, `iterate_winner`
