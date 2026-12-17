import { Buffer } from 'node:buffer';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { getRepoRoot } from './liveGate.js';

export type JsonRecord = Readonly<Record<string, unknown>>;

/** Narrows an unknown JSON value to a plain object record or throws. */
export function expectRecord(value: unknown, label: string): JsonRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Expected object for ${label}, got ${typeof value}`);
  }
  return value as JsonRecord;
}

/** Reads a non-empty string field from a JSON record or throws. */
export function expectStringField(record: JsonRecord, key: string, label: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Expected non-empty string "${key}" on ${label}`);
  }
  return value;
}

/** Reads a numeric field from a JSON record or throws. */
export function expectNumberField(record: JsonRecord, key: string, label: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Expected finite number "${key}" on ${label}`);
  }
  return value;
}

/** Reads an array field from a JSON record or throws. */
export function expectArrayField(record: JsonRecord, key: string, label: string): readonly unknown[] {
  const value = record[key];
  if (!Array.isArray(value)) {
    throw new Error(`Expected array "${key}" on ${label}`);
  }
  return value;
}

/** Creates an isolated temporary working directory and returns a cleanup callback. */
export function createTempWorkDir(prefix: string): {
  readonly dir: string;
  readonly cleanup: () => void;
} {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  return {
    dir,
    cleanup: () => {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

/** Writes a JSON config file inside a temporary directory and returns its path. */
export function writeTempJson(dir: string, fileName: string, payload: unknown): string {
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, fileName);
  writeFileSync(target, JSON.stringify(payload, null, 2), 'utf8');
  return target;
}

/** Resolves a repo-relative fixture path to an absolute filesystem path. */
export function resolveRepoPath(relPath: string): string {
  return path.resolve(getRepoRoot(), relPath);
}

/** Reads a file as UTF-8 and asserts it exists and is non-empty. */
export function readNonEmptyText(filePath: string): string {
  const content = readFileSync(filePath, 'utf8');
  if (content.trim().length === 0) {
    throw new Error(`Expected non-empty file at ${filePath}`);
  }
  return content;
}

/** Checks that a file begins with the standard ZIP local-file magic bytes (`PK\x03\x04`). */
export function hasZipMagic(filePath: string): boolean {
  const buf = readFileSync(filePath);
  return buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
}

/** Checks that a byte buffer begins with the standard 8-byte PNG signature (`89504e470d0a1a0a`). */
export function hasPngMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    Buffer.from(bytes.subarray(0, 8)).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  );
}

/** Parses Central Directory entries from a ZIP file and inflates stored or deflated payloads. */
export function readZipEntries(filePath: string): ReadonlyMap<string, Buffer> {
  const buf = readFileSync(filePath);
  if (buf.length < 22) {
    throw new Error(`ZIP archive too small (${buf.length} bytes): ${filePath}`);
  }
  const minOffset = Math.max(0, buf.length - 65_557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error(`Missing ZIP end-of-central-directory record: ${filePath}`);
  }
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Corrupt ZIP central directory header at offset ${cursor}: ${filePath}`);
    }
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Corrupt ZIP local header for "${name}" at offset ${localHeaderOffset}`);
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedSlice = buf.subarray(dataStart, dataStart + compressedSize);
    let payload: Buffer;
    if (method === 0) {
      payload = Buffer.from(compressedSlice);
    } else if (method === 8) {
      payload = inflateRawSync(compressedSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for "${name}"`);
    }
    if (payload.length !== uncompressedSize) {
      throw new Error(
        `Uncompressed size mismatch for "${name}": expected ${uncompressedSize}, got ${payload.length}`,
      );
    }
    entries.set(name, payload);
  }
  return entries;
}
