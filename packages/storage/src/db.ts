import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { StorageError } from './errors';
import { runMigrations, type MigrationRunResult } from './migrations';

/** Options for opening the SeedStudio SQLite WAL database. */
export interface OpenDatabaseOptions {
  readonly dbPath: string;
  readonly busyTimeoutMs?: number | undefined;
  readonly now?: (() => number) | undefined;
}

/** Opened SQLite handle alongside executed migration metadata. */
export interface OpenedDatabase {
  readonly db: Database.Database;
  readonly migrationResult: MigrationRunResult;
}

/** Opens SQLite with WAL, foreign keys, busy timeout, and runs migrations. */
export function openDatabase(options: OpenDatabaseOptions): OpenedDatabase {
  const isMemory = options.dbPath === ':memory:' || options.dbPath.startsWith('file::memory:');
  if (!isMemory) {
    const parentDir = path.dirname(path.resolve(options.dbPath));
    fs.mkdirSync(parentDir, { recursive: true });
  }

  const rawBusyTimeout = options.busyTimeoutMs;
  const busyTimeoutMs =
    rawBusyTimeout !== undefined && Number.isFinite(rawBusyTimeout)
      ? Math.max(0, Math.trunc(rawBusyTimeout))
      : 5000;
  const now = options.now ?? (() => Date.now());

  const db = new Database(options.dbPath);

  try {
    const journalMode = db.pragma('journal_mode = WAL', { simple: true });
    if (!isMemory && String(journalMode).toLowerCase() !== 'wal') {
      throw new StorageError(
        'DATABASE_ERROR',
        `Expected SQLite journal_mode=wal, received "${String(journalMode)}"`,
      );
    }

    db.pragma('foreign_keys = ON');
    const fkEnabled = db.pragma('foreign_keys', { simple: true });
    if (Number(fkEnabled) !== 1) {
      throw new StorageError('DATABASE_ERROR', 'Failed to enable SQLite foreign_keys pragma');
    }

    db.pragma('synchronous = NORMAL');
    db.pragma(`busy_timeout = ${busyTimeoutMs}`);

    const migrationResult = runMigrations(db, now);
    return { db, migrationResult };
  } catch (error) {
    db.close();
    if (error instanceof StorageError) {
      throw error;
    }
    throw new StorageError('DATABASE_ERROR', 'Failed to initialize SQLite database', {
      cause: error,
    });
  }
}
