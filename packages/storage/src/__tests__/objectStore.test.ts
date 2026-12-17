import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DiskObjectStore, StorageError, validateRelativePath } from '../index';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seedstudio-objstore-'));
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

describe('DiskObjectStore', () => {
  it('writes and deduplicates content-addressed binaries', () => {
    const rootDir = makeTempDir();
    const store = new DiskObjectStore(rootDir);
    const payload = Buffer.from('seedstudio-binary-cutout-bytes', 'utf8');

    const first = store.putContentAddressed('cutouts', '.PNG', payload);
    expect(first.deduplicated).toBe(false);
    expect(first.bytes).toBe(payload.byteLength);
    expect(first.relPath).toBe(`cutouts/${first.sha256.slice(0, 2)}/${first.sha256}.png`);
    expect(store.exists(first.relPath)).toBe(true);
    expect(store.readBuffer(first.relPath)).toEqual(payload);

    const second = store.putContentAddressed('cutouts', 'png', payload);
    expect(second.deduplicated).toBe(true);
    expect(second.relPath).toBe(first.relPath);
    expect(second.sha256).toBe(first.sha256);
  });

  it('writes and reads scoped buffers and JSON atomically without leftover .part files', () => {
    const rootDir = makeTempDir();
    const store = new DiskObjectStore(rootDir);

    const jsonRes = store.putJson('v44', ['batch_1', 'var_1.json'], {
      version: 44,
      slides: [{ id: 's1' }],
    });
    expect(jsonRes.relPath).toBe('v44/batch_1/var_1.json');

    const loaded = store.readJson<{ readonly version: number }>('v44/batch_1/var_1.json');
    expect(loaded.version).toBe(44);

    const batchDir = path.dirname(store.resolveSafePath(jsonRes.relPath));
    const entries = fs.readdirSync(batchDir);
    expect(entries).toEqual(['var_1.json']);

    expect(store.deleteObject(jsonRes.relPath)).toBe(true);
    expect(store.deleteObject(jsonRes.relPath)).toBe(false);
    expect(() => store.readBuffer(jsonRes.relPath)).toThrowError(StorageError);
  });

  it('blocks path traversal, Windows/absolute paths, unknown scopes, and null bytes', () => {
    const rootDir = makeTempDir();
    const store = new DiskObjectStore(rootDir);

    const invalidPaths = [
      '',
      '../etc/passwd',
      'cutouts/../secrets.txt',
      'cutouts/./file.png',
      'cutouts\\sub\\file.png',
      '/cutouts/file.png',
      'C:/cutouts/file.png',
      'unknown_scope/file.png',
      'cutouts',
      'cutouts/bad\0name.png',
    ];

    for (const candidate of invalidPaths) {
      expect(() => validateRelativePath(candidate)).toThrowError(StorageError);
      expect(() => store.resolveSafePath(candidate)).toThrowError(StorageError);
    }

    expect(() => store.putScoped('renders', ['..', 'escape.png'], Buffer.from('x'))).toThrowError(
      StorageError,
    );
  });

  it('blocks symlink escapes if a symlink points outside objectRootDir', () => {
    const rootDir = makeTempDir();
    const outsideDir = makeTempDir();
    const store = new DiskObjectStore(rootDir);
    const linkPath = path.join(store.rootDir, 'scenes', 'escape_link');

    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }

    if (symlinkCreated) {
      expect(() => store.resolveSafePath('scenes/escape_link/secret.png')).toThrowError(StorageError);
    }
  });

  it('blocks dangling junctions/symlinks, per-segment colons/ADS, and allows double-dot filenames', () => {
    const rootDir = makeTempDir();
    const outsideBase = makeTempDir();
    const nonexistentOutside = path.join(outsideBase, 'does-not-exist');
    const store = new DiskObjectStore(rootDir);

    const writtenDotDot = store.putScoped('cutouts', ['..foo.png'], Buffer.from('dotdot-ok'));
    expect(writtenDotDot.relPath).toBe('cutouts/..foo.png');
    expect(store.exists('cutouts/..foo.png')).toBe(true);
    expect(store.readBuffer('cutouts/..foo.png').toString('utf8')).toBe('dotdot-ok');
    expect(store.deleteObject('cutouts/..foo.png')).toBe(true);

    const colonPaths = [
      'cutouts/c:weird.png',
      'cutouts/file.png:ads',
      'renders/sub/drive:name.png',
    ];
    for (const candidate of colonPaths) {
      try {
        validateRelativePath(candidate);
        expect.unreachable(`Expected PATH_TRAVERSAL for "${candidate}"`);
      } catch (err) {
        expect(err).toBeInstanceOf(StorageError);
        expect((err as StorageError).code).toBe('PATH_TRAVERSAL');
      }
      expect(() => store.resolveSafePath(candidate)).toThrowError(StorageError);
    }

    expect(() => store.putScoped('cutouts', ['c:weird.png'], Buffer.from('x'))).toThrowError(StorageError);
    expect(() => store.putScoped('cutouts', ['file.png:ads'], Buffer.from('x'))).toThrowError(StorageError);

    const danglingPath = path.join(store.rootDir, 'cutouts', 'junc_dangling');
    let danglingCreated = false;
    try {
      fs.symlinkSync(
        nonexistentOutside,
        danglingPath,
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      danglingCreated = true;
    } catch {
      danglingCreated = false;
    }

    if (danglingCreated) {
      for (const op of [
        () => store.resolveSafePath('cutouts/junc_dangling/evil.txt'),
        () => store.exists('cutouts/junc_dangling/evil.txt'),
        () => store.deleteObject('cutouts/junc_dangling/evil.txt'),
        () => store.readBuffer('cutouts/junc_dangling/evil.txt'),
        () => store.putScoped('cutouts', ['junc_dangling', 'evil.txt'], Buffer.from('x')),
      ]) {
        try {
          op();
          expect.unreachable('Expected PATH_TRAVERSAL on dangling symlink/junction');
        } catch (err) {
          expect(err).toBeInstanceOf(StorageError);
          expect((err as StorageError).code).toBe('PATH_TRAVERSAL');
        }
      }
    }
  });

  it('rejects deleteObject and readBuffer targeting a directory with typed StorageError(INVALID_PATH)', () => {
    const rootDir = makeTempDir();
    const store = new DiskObjectStore(rootDir);
    store.putJson('v44', ['batch_dir', 'item.json'], { ok: true });

    try {
      store.deleteObject('v44/batch_dir');
      expect.unreachable('Expected INVALID_PATH when deleting a directory');
    } catch (err) {
      expect(err).toBeInstanceOf(StorageError);
      expect((err as StorageError).code).toBe('INVALID_PATH');
    }

    try {
      store.readBuffer('v44/batch_dir');
      expect.unreachable('Expected INVALID_PATH when reading a directory');
    } catch (err) {
      expect(err).toBeInstanceOf(StorageError);
      expect((err as StorageError).code).toBe('INVALID_PATH');
    }
  });
});
