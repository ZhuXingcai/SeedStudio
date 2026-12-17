import type Database from 'better-sqlite3';
import { StorageError } from './errors';

/** Versioned SQL migration descriptor. */
export interface SchemaMigration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

/** Result returned after executing schema migrations. */
export interface MigrationRunResult {
  readonly currentVersion: number;
  readonly appliedVersions: readonly number[];
}

/** Ordered list of SeedStudio SQLite schema migrations. */
export const MIGRATIONS: readonly SchemaMigration[] = [
  {
    version: 1,
    name: 'init_seedstudio_storage',
    sql: `
CREATE TABLE IF NOT EXISTS brand_kits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  logo_asset_id TEXT,
  palette_json TEXT NOT NULL,
  fonts_json TEXT NOT NULL,
  tone TEXT NOT NULL DEFAULT '',
  forbidden_words_json TEXT NOT NULL,
  default_disclaimers_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS subjects (
  id TEXT PRIMARY KEY,
  brand_id TEXT REFERENCES brand_kits(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  sku TEXT,
  source_url TEXT,
  locale TEXT,
  price_info_json TEXT,
  claims_json TEXT NOT NULL,
  raw_asset_ids_json TEXT NOT NULL,
  cutout_asset_ids_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('builtin', 'custom')),
  mode TEXT NOT NULL CHECK (mode IN ('matrix', 'series', 'both')),
  category TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  html_source TEXT NOT NULL,
  supported_ratios_json TEXT NOT NULL,
  slot_schema_json TEXT NOT NULL,
  preview_asset_ids_json TEXT NOT NULL,
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_templates_active
  ON templates(archived_at, mode, category);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN (
    'raw_subject',
    'cutout',
    'scene_bg',
    'brand_logo',
    'composited_scene',
    'template_preview',
    'variant_render',
    'contact_sheet',
    'export_zip'
  )),
  batch_id TEXT,
  subject_id TEXT,
  rel_path TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  width INTEGER,
  height INTEGER,
  alpha_bounds_json TEXT,
  provider_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_assets_sha256 ON assets(sha256);
CREATE INDEX IF NOT EXISTS idx_assets_batch ON assets(batch_id);
CREATE INDEX IF NOT EXISTS idx_assets_subject ON assets(subject_id);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  parent_batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  brand_id TEXT REFERENCES brand_kits(id) ON DELETE SET NULL,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  mode TEXT NOT NULL CHECK (mode IN ('matrix', 'series')),
  status TEXT NOT NULL CHECK (status IN (
    'Planned',
    'AssetsReady',
    'Running',
    'Auditing',
    'Ready',
    'PartialFailed',
    'Reviewing',
    'Exported'
  )),
  config_json TEXT NOT NULL,
  asset_briefs_json TEXT NOT NULL DEFAULT '[]',
  cost_estimate_json TEXT NOT NULL DEFAULT '{}',
  summary_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_batches_status_created
  ON batches(status, created_at DESC);

CREATE TABLE IF NOT EXISTS variants (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE RESTRICT,
  ratio TEXT NOT NULL CHECK (ratio IN ('1:1', '4:5', '9:16', '16:9')),
  locale TEXT NOT NULL CHECK (locale IN ('en', 'de', 'fr', 'es', 'ja', 'ko', 'zh')),
  role TEXT,
  sequence_index INTEGER NOT NULL DEFAULT 0,
  factor_tags_json TEXT NOT NULL DEFAULT '{}',
  slot_values_json TEXT NOT NULL DEFAULT '{}',
  asset_refs_json TEXT NOT NULL DEFAULT '{}',
  document_v44_rel_path TEXT,
  render_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  thumbnail_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  audit_report_json TEXT,
  p0_count INTEGER NOT NULL DEFAULT 0,
  p1_count INTEGER NOT NULL DEFAULT 0,
  p2_count INTEGER NOT NULL DEFAULT 0,
  fonts_fallback INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'ready', 'failed', 'kept', 'rejected')),
  error_message TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_variants_batch_status
  ON variants(batch_id, status, sequence_index);
CREATE INDEX IF NOT EXISTS idx_variants_batch_dims
  ON variants(batch_id, template_id, ratio, locale);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'render_variant' CHECK (kind IN ('render_variant', 'mutate_variant', 'audit_variant')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  priority INTEGER NOT NULL DEFAULT 0,
  attempt INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  worker_id TEXT,
  lease_expires_at INTEGER,
  payload_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_claim
  ON jobs(status, priority DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_jobs_batch_variant
  ON jobs(batch_id, variant_id);
CREATE INDEX IF NOT EXISTS idx_jobs_lease
  ON jobs(status, lease_expires_at);
`,
  },
];

interface MigrationRow {
  readonly version: number;
}

/** Applies all pending migrations inside immediate SQLite transactions. */
export function runMigrations(
  db: Database.Database,
  now: () => number = () => Date.now(),
): MigrationRunResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as MigrationRow[];

  const appliedSet = new Set<number>(appliedRows.map((row) => row.version));
  const appliedVersions: number[] = [];
  let previousVersion = 0;

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of MIGRATIONS) {
    if (migration.version <= previousVersion) {
      throw new StorageError(
        'MIGRATION_ERROR',
        `Migration version ${migration.version} is out of order after ${previousVersion}`,
      );
    }
    previousVersion = migration.version;

    if (appliedSet.has(migration.version)) {
      continue;
    }

    const applyOne = db.transaction(() => {
      db.exec(migration.sql);
      insertMigration.run(migration.version, migration.name, now());
    });

    try {
      applyOne.immediate();
    } catch (error) {
      throw new StorageError(
        'MIGRATION_ERROR',
        `Failed to apply migration v${migration.version} (${migration.name})`,
        { cause: error },
      );
    }

    appliedVersions.push(migration.version);
    appliedSet.add(migration.version);
  }

  let currentVersion = 0;
  for (const version of appliedSet) {
    if (version > currentVersion) {
      currentVersion = version;
    }
  }

  return { currentVersion, appliedVersions };
}
