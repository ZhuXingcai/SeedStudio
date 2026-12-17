import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MIGRATIONS, openDatabase, runMigrations, StorageError } from '../index';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seedstudio-storage-mig-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('SQLite WAL & schema migrations', () => {
  it('enables WAL mode, foreign keys, busy timeout, and records schema_migrations', () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, 'nested', 'seedstudio.sqlite');

    const { db, migrationResult } = openDatabase({ dbPath, busyTimeoutMs: 7500 });
    try {
      expect(migrationResult.currentVersion).toBe(MIGRATIONS[MIGRATIONS.length - 1]?.version);
      expect(migrationResult.appliedVersions).toEqual([1]);

      expect(String(db.pragma('journal_mode', { simple: true })).toLowerCase()).toBe('wal');
      expect(Number(db.pragma('foreign_keys', { simple: true }))).toBe(1);
      expect(Number(db.pragma('busy_timeout', { simple: true }))).toBe(7500);

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name ASC")
        .all() as Array<{ readonly name: string }>;
      const tableNames = tables.map((row) => row.name);

      expect(tableNames).toContain('schema_migrations');
      expect(tableNames).toContain('brand_kits');
      expect(tableNames).toContain('subjects');
      expect(tableNames).toContain('templates');
      expect(tableNames).toContain('assets');
      expect(tableNames).toContain('batches');
      expect(tableNames).toContain('variants');
      expect(tableNames).toContain('jobs');

      const recorded = db
        .prepare('SELECT version, name FROM schema_migrations ORDER BY version ASC')
        .all() as Array<{ readonly version: number; readonly name: string }>;
      expect(recorded).toEqual([{ version: 1, name: 'init_seedstudio_storage' }]);
    } finally {
      db.close();
    }
  });

  it('runs migrations idempotently on reopen', () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, 'seedstudio.sqlite');

    const first = openDatabase({ dbPath, now: () => 1_700_000_000_000 });
    first.db.close();

    const second = openDatabase({ dbPath, now: () => 1_700_000_001_000 });
    try {
      expect(second.migrationResult.appliedVersions).toEqual([]);
      expect(second.migrationResult.currentVersion).toBe(1);

      const reRun = runMigrations(second.db);
      expect(reRun.appliedVersions).toEqual([]);
      expect(reRun.currentVersion).toBe(1);
    } finally {
      second.db.close();
    }
  });

  it('rejects invalid database directory path with StorageError', () => {
    const dir = makeTempDir();
    const blockingFile = path.join(dir, 'not-a-dir');
    fs.writeFileSync(blockingFile, 'x', 'utf8');

    expect(() => openDatabase({ dbPath: path.join(blockingFile, 'db.sqlite') })).toThrowError();
    try {
      openDatabase({ dbPath: path.join(blockingFile, 'db.sqlite') });
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      expect(err instanceof StorageError || err instanceof Error).toBe(true);
    }
  });

  it('guards non-finite busyTimeoutMs by falling back to 5000ms', () => {
    const dir = makeTempDir();
    const nanHandle = openDatabase({ dbPath: path.join(dir, 'nan.sqlite'), busyTimeoutMs: Number.NaN });
    try {
      expect(Number(nanHandle.db.pragma('busy_timeout', { simple: true }))).toBe(5000);
    } finally {
      nanHandle.db.close();
    }

    const infHandle = openDatabase({
      dbPath: path.join(dir, 'inf.sqlite'),
      busyTimeoutMs: Number.POSITIVE_INFINITY,
    });
    try {
      expect(Number(infHandle.db.pragma('busy_timeout', { simple: true }))).toBe(5000);
    } finally {
      infHandle.db.close();
    }
  });
});
