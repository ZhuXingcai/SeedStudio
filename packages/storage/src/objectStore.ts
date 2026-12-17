import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { StorageError } from './errors';
import {
  OBJECT_SCOPES,
  type ContentAddressedWriteResult,
  type ObjectScope,
  type ScopedWriteResult,
} from './types';

const ALLOWED_SCOPE_SET = new Set<string>(OBJECT_SCOPES);

function isSubpathInside(baseRealDir: string, candidatePath: string): boolean {
  const rel = path.relative(baseRealDir, candidatePath);
  return rel === '' || (!/^\.\.(?:[\\/]|$)/.test(rel) && !path.isAbsolute(rel));
}

/** Validates and normalizes a POSIX relative path inside `DiskObjectStore`. */
export function validateRelativePath(relPath: string): {
  readonly normalized: string;
  readonly scope: ObjectScope;
  readonly segments: readonly string[];
} {
  if (relPath.length === 0) {
    throw new StorageError('INVALID_PATH', 'Relative path must not be empty');
  }
  if (relPath.includes('\0')) {
    throw new StorageError('PATH_TRAVERSAL', 'Relative path contains null byte');
  }
  if (relPath.includes('\\')) {
    throw new StorageError('PATH_TRAVERSAL', 'Relative path must use POSIX forward slashes');
  }
  if (/^[A-Za-z]:/.test(relPath) || relPath.startsWith('/')) {
    throw new StorageError('PATH_TRAVERSAL', `Absolute path is forbidden: "${relPath}"`);
  }

  const segments = relPath.split('/');
  for (const segment of segments) {
    if (segment.length === 0 || segment === '.' || segment === '..' || segment.includes(':')) {
      throw new StorageError('PATH_TRAVERSAL', `Unsafe path segment in "${relPath}"`);
    }
  }

  const scopeCandidate = segments[0];
  if (scopeCandidate === undefined || !ALLOWED_SCOPE_SET.has(scopeCandidate)) {
    throw new StorageError(
      'INVALID_PATH',
      `Path scope "${scopeCandidate ?? ''}" is not in allowed scopes: ${OBJECT_SCOPES.join(', ')}`,
    );
  }
  if (segments.length < 2) {
    throw new StorageError('INVALID_PATH', `Relative path must target a file inside "${scopeCandidate}"`);
  }

  return {
    normalized: segments.join('/'),
    scope: scopeCandidate as ObjectScope,
    segments,
  };
}

function sanitizeSegment(segment: string): string {
  if (
    segment.length === 0 ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes('\0') ||
    segment.includes(':')
  ) {
    throw new StorageError('PATH_TRAVERSAL', `Unsafe scoped path segment: "${segment}"`);
  }
  return segment;
}

function sanitizeExtension(ext: string): string {
  const cleaned = ext.replace(/^\.+/, '').toLowerCase();
  if (!/^[a-z0-9]+$/.test(cleaned)) {
    throw new StorageError('INVALID_PATH', `Invalid file extension: "${ext}"`);
  }
  return cleaned;
}

function lstatOrNull(targetPath: string): fs.Stats | null {
  try {
    return fs.lstatSync(targetPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

/** Atomic, path-traversal-guarded local disk store for SeedStudio artifacts. */
export class DiskObjectStore {
  readonly rootDir: string;
  private readonly realRootDir: string;

  constructor(rootDir: string) {
    const absRoot = path.resolve(rootDir);
    fs.mkdirSync(absRoot, { recursive: true });
    this.realRootDir = fs.realpathSync(absRoot);
    this.rootDir = this.realRootDir;

    for (const scope of OBJECT_SCOPES) {
      const scopeDir = path.join(this.realRootDir, scope);
      const stat = lstatOrNull(scopeDir);
      if (stat !== null) {
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
          throw new StorageError(
            'PATH_TRAVERSAL',
            `Scope directory "${scope}" must be a real directory, not a symlink`,
          );
        }
      } else {
        fs.mkdirSync(scopeDir, { recursive: true });
      }
    }
  }

  /** Resolves a validated relative path into a safe absolute path inside `rootDir`. */
  resolveSafePath(relPath: string): string {
    const { segments } = validateRelativePath(relPath);
    const resolved = path.resolve(this.realRootDir, ...segments);

    if (!isSubpathInside(this.realRootDir, resolved)) {
      throw new StorageError('PATH_TRAVERSAL', `Path escapes object store root: "${relPath}"`);
    }

    let current = this.realRootDir;
    for (const segment of segments) {
      current = path.join(current, segment);
      const stat = lstatOrNull(current);
      if (stat === null) {
        break;
      }
      if (stat.isSymbolicLink()) {
        throw new StorageError('PATH_TRAVERSAL', `Symlink detected along object path: "${relPath}"`);
      }
      const realCurrent = fs.realpathSync(current);
      if (!isSubpathInside(this.realRootDir, realCurrent)) {
        throw new StorageError('PATH_TRAVERSAL', `Realpath escapes object store root: "${relPath}"`);
      }
    }

    return resolved;
  }

  /** Writes bytes content-addressed under `<scope>/<sha256[0..1]>/<sha256>.<ext>`. */
  putContentAddressed(
    scope: ObjectScope,
    ext: string,
    data: Buffer | Uint8Array,
  ): ContentAddressedWriteResult {
    const cleanExt = sanitizeExtension(ext);
    const sha256 = createHash('sha256').update(data).digest('hex');
    const relPath = `${scope}/${sha256.slice(0, 2)}/${sha256}.${cleanExt}`;
    const targetPath = this.resolveSafePath(relPath);

    if (fs.existsSync(targetPath)) {
      const stat = fs.lstatSync(targetPath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new StorageError('PATH_TRAVERSAL', `Existing target "${relPath}" is not a regular file`);
      }
      return {
        relPath,
        sha256,
        bytes: data.byteLength,
        deduplicated: true,
      };
    }

    this.writeFileAtomic(targetPath, data);
    return {
      relPath,
      sha256,
      bytes: data.byteLength,
      deduplicated: false,
    };
  }

  /** Writes bytes atomically to `<scope>/<...segments>`. */
  putScoped(
    scope: ObjectScope,
    segments: readonly string[],
    data: Buffer | Uint8Array,
  ): ScopedWriteResult {
    if (segments.length === 0) {
      throw new StorageError('INVALID_PATH', 'Scoped write requires at least one path segment');
    }
    const safeSegments = segments.map(sanitizeSegment);
    const relPath = [scope, ...safeSegments].join('/');
    const targetPath = this.resolveSafePath(relPath);
    const sha256 = createHash('sha256').update(data).digest('hex');
    this.writeFileAtomic(targetPath, data);
    return {
      relPath,
      sha256,
      bytes: data.byteLength,
    };
  }

  /** Serializes a JSON value and writes it atomically to `<scope>/<...segments>`. */
  putJson(
    scope: ObjectScope,
    segments: readonly string[],
    value: unknown,
  ): ScopedWriteResult {
    const payload = Buffer.from(JSON.stringify(value, null, 2), 'utf8');
    return this.putScoped(scope, segments, payload);
  }

  /** Reads a stored binary object by relative path. */
  readBuffer(relPath: string): Buffer {
    const targetPath = this.resolveSafePath(relPath);
    const stat = lstatOrNull(targetPath);
    if (stat === null) {
      throw new StorageError('NOT_FOUND', `Object not found at "${relPath}"`);
    }
    if (!stat.isFile()) {
      throw new StorageError('INVALID_PATH', `Target "${relPath}" is not a regular file`);
    }
    return fs.readFileSync(targetPath);
  }

  /** Reads and parses a stored JSON object by relative path. */
  readJson<T = unknown>(relPath: string, parse?: (raw: unknown) => T): T {
    const rawText = this.readBuffer(relPath).toString('utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (error) {
      throw new StorageError('VALIDATION_ERROR', `Invalid JSON at "${relPath}"`, { cause: error });
    }
    return parse ? parse(parsed) : (parsed as T);
  }

  /** Checks whether an object exists inside the store without throwing. */
  exists(relPath: string): boolean {
    const targetPath = this.resolveSafePath(relPath);
    return fs.existsSync(targetPath);
  }

  /** Deletes an object by relative path if it exists. */
  deleteObject(relPath: string): boolean {
    const targetPath = this.resolveSafePath(relPath);
    const stat = lstatOrNull(targetPath);
    if (stat === null) {
      return false;
    }
    if (!stat.isFile()) {
      throw new StorageError('INVALID_PATH', `Target "${relPath}" is not a regular file`);
    }
    fs.unlinkSync(targetPath);
    return true;
  }

  private writeFileAtomic(targetPath: string, data: Buffer | Uint8Array): void {
    const parentDir = path.dirname(targetPath);
    fs.mkdirSync(parentDir, { recursive: true });
    const realParent = fs.realpathSync(parentDir);
    if (!isSubpathInside(this.realRootDir, realParent)) {
      throw new StorageError('PATH_TRAVERSAL', 'Resolved parent directory escapes object store root');
    }

    // INVARIANT(SEED-007): Temp file in the same directory guarantees same-filesystem atomic rename.
    const tmpPath = path.join(realParent, `.tmp.${process.pid}.${randomUUID()}.part`);
    try {
      fs.writeFileSync(tmpPath, data);
      fs.renameSync(tmpPath, targetPath);
    } catch (error) {
      fs.rmSync(tmpPath, { force: true });
      throw error;
    }
  }
}
