# SeedStudio Lifecycle Statecharts

> Canonical state transitions for `Batch`, `Variant`, `BrowserPool`, and the `apps/web` Review Dashboard / Canvas Modal. Any feature changing lifecycle states must update this document alongside behavioural evidence.

## 1. Batch Lifecycle (`Batch.status`)

```mermaid
stateDiagram-v2
    [*] --> Planned: plan_batch
    Planned --> AssetsReady: attach_assets (all required scene slots bound)
    Planned --> Running: submit_batch (all assets already present / vector-only)
    AssetsReady --> Running: submit_batch
    Running --> Auditing: all queued/running variants finish
    Auditing --> Ready: 0 P0/fatal failures after autoFix
    Auditing --> PartialFailed: >=1 variant in failed state
    PartialFailed --> Running: submit_batch(retryFailedOnly=true)
    Ready --> Reviewing: open_review_board
    PartialFailed --> Reviewing: open_review_board
    Reviewing --> Running: mutate_variants / saveVariantDocument (targeted re-render)
    Reviewing --> Exported: export_batch / GET /api/batches/:id/export.zip
    PartialFailed --> Exported: export_batch / GET /api/batches/:id/export.zip (when >=1 kept or passing ready)
    Ready --> Exported: GET /api/batches/:id/export.zip (includeReadyIfNoneKept)
    Exported --> Planned: iterate_winner (creates child batchId; parent stays Exported)
```

### Batch Transition Invariants
1. `plan_batch` never triggers Chromium rendering; it persists `Batch(Planned)` and `Variant(queued)` rows in SQLite WAL.
2. `submit_batch({ retryFailedOnly: true })` resets ONLY `Variant(status = 'failed')` back to `'queued'`, leaving `ready`, `kept`, and `rejected` variants untouched.
3. `export_batch` writes `manifest.csv`, `manifest.json`, and attribution-named PNGs into a deterministic ZIP without mutating `v44` documents, and transitions eligible batches (including `PartialFailed` when >=1 variant is `kept` or passing `ready`) to `Exported`.
4. `iterate_winner` operates on any batch status and creates a new child `batchId` in `Planned` without mutating the parent batch status. `open_review_board` transitions `Ready` or `PartialFailed` to `Reviewing` while leaving `Exported` unchanged.

## 2. Variant Lifecycle (`Variant.status`)

```mermaid
stateDiagram-v2
    [*] --> queued: plan_batch
    queued --> running: claimNextVariant()
    running --> ready: render + checkDocument(fix=true) + creative-audit pass (0 fatal errors)
    running --> failed: missing asset / render error / unrecoverable P0 (writes .audit.json sidecar)
    failed --> queued: resetFailedVariants(batchId)
    ready --> kept: Review Board Keep / bulk keep / shortcut 1|A
    ready --> rejected: Review Board Reject / bulk reject / shortcut 2|X
    failed --> kept: Review Board Keep / bulk keep
    failed --> rejected: Review Board Reject / bulk reject
    kept --> rejected: Review Board Reject / shortcut 2|X
    rejected --> kept: Review Board Keep / shortcut 1|A
    ready --> running: mutate_variants / canvas save
    kept --> running: mutate_variants / canvas save
    rejected --> running: mutate_variants / canvas save
    failed --> running: mutate_variants / canvas save
    kept --> ready: markVariantReady() on re-render
    rejected --> ready: markVariantReady() on re-render
    failed --> ready: markVariantReady() on re-render
```

### Failed-Variant Sidecar Invariant
- When `creative-audit` emits `p0Count > 0`, `queueWorker` preserves the compiled `v44`, rendered PNG/thumbnail, and `AuditReport` in `v44/<batchId>/<variantId>.audit.json` while leaving the `variants` row `status = 'failed'`.
- `reviewServer.ts` falls back to this `.audit.json` sidecar for `buildVariantCard`, `GET /api/variants/:id/(thumbnail|render)`, and `GET /api/variants/:id/v44`, enabling full inspection and Canvas Modal repair of P0-failed variants.

## 3. Guarded `BrowserPool` Lifecycle (`packages/canvas-engine/render-node`)

- **States**: `cold` → `launching` → `warm` (`inUse` 0..`maxContexts`, default 2–4) → `idle-timer (60_000 ms)` → `closed`.
- **Guards**: Launch refuses new work or caps concurrency if OS load exceeds configured threshold; fresh `BrowserContext` per job ensures cookie/font/DOM isolation; `pool.close()` drains active `inUse` handles before terminating Chromium.

## 4. Web Review Board & Canvas Modal (`apps/web`)

```mermaid
stateDiagram-v2
    [*] --> Loading: initial mount (?batchId / ?variantId)
    Loading --> BoardReady: GET /api/batches & /api/batches/:id (or current)
    Loading --> BoardError: network / 404 failure
    BoardReady --> BoardReady: filter change / safe-area toggle (S) / card focus (J/K) / Keep|Reject (1/2)
    BoardReady --> Mutating: bulk slot rewrite or bulk triage
    Mutating --> BoardReady: POST /api/batches/:id/mutate|triage returns updated payload
    BoardReady --> CanvasLoading: click Refine Layers / shortcut E / ?variantId deep-link
    CanvasLoading --> CanvasOpen: GET /api/variants/:id/v44 -> lazy mount SingleImageCanvasEditor
    CanvasOpen --> CanvasSaving: click canvas-save-btn (PUT /api/variants/:id/v44)
    CanvasSaving --> BoardReady: re-render + audit complete -> refresh batch payload & close modal
    CanvasOpen --> BoardReady: click canvas-cancel-btn (discard local edits)
```

### Web UI Transition Notes
1. Keyboard triage (`J`/`K`/`ArrowLeft`/`ArrowRight`/`1`/`A`/`2`/`X`/`S`/`E`) is suspended whenever `CanvasOpen` (`canvas-modal` mounted) or when focus resides inside an `<input>`, `<select>`, `<textarea>`, or `contentEditable` element.
2. Saving inside `CanvasModal` refreshes the full `ReviewBoardBatchPayload` from `GET /api/batches/:id` so card thumbnails (cache-busted via `?v=<version>`), audit badges, and batch progress counts reflect the server-side re-render immediately.
