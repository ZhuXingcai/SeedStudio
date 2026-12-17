import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openStorage, StorageError } from '../index';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seedstudio-queue-'));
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

describe('Crash-safe SQLite job queue & retryFailedOnly', () => {
  it('claims variants atomically, supports retryFailedOnly without touching ready/kept/rejected, and reclaims stale leases', () => {
    const dir = makeTempDir();
    let clock = 1_700_000_000_000;
    const ctx = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
      now: () => clock,
    });

    try {
      const { repository, objectStore } = ctx;

      repository.upsertTemplate({
        id: 'tpl_1',
        name: 'Starter',
        sourceKind: 'builtin',
        mode: 'matrix',
        category: 'ad',
        htmlSource: '<div data-slot="headline">Hi</div>',
        supportedRatios: ['1:1'],
      });

      repository.createBatch({
        id: 'batch_q',
        mode: 'matrix',
        config: {},
      });

      repository.createVariants([
        { id: 'v1', batchId: 'batch_q', templateId: 'tpl_1', ratio: '1:1', locale: 'en', sequenceIndex: 0 },
        { id: 'v2', batchId: 'batch_q', templateId: 'tpl_1', ratio: '1:1', locale: 'en', sequenceIndex: 1 },
        { id: 'v3', batchId: 'batch_q', templateId: 'tpl_1', ratio: '1:1', locale: 'en', sequenceIndex: 2 },
        { id: 'v4', batchId: 'batch_q', templateId: 'tpl_1', ratio: '1:1', locale: 'en', sequenceIndex: 3 },
        { id: 'v5', batchId: 'batch_q', templateId: 'tpl_1', ratio: '1:1', locale: 'en', sequenceIndex: 4 },
      ]);

      const enq = repository.enqueueBatchVariants({
        batchId: 'batch_q',
        nextBatchStatus: 'Running',
      });
      expect(enq.enqueuedCount).toBe(5);
      expect(repository.getBatch('batch_q')?.status).toBe('Running');

      const duplicateEnq = repository.enqueueBatchVariants({ batchId: 'batch_q' });
      expect(duplicateEnq.enqueuedCount).toBe(0);

      const c1 = repository.claimNextVariant({ batchId: 'batch_q', workerId: 'w1', leaseMs: 10_000 });
      const c2 = repository.claimNextVariant({ batchId: 'batch_q', workerId: 'w2', leaseMs: 10_000 });
      const c3 = repository.claimNextVariant({ batchId: 'batch_q', workerId: 'w1', leaseMs: 10_000 });
      const c4 = repository.claimNextVariant({ batchId: 'batch_q', workerId: 'w2', leaseMs: 10_000 });
      const c5 = repository.claimNextVariant({ batchId: 'batch_q', workerId: 'w1', leaseMs: 10_000 });

      expect([c1?.variant.id, c2?.variant.id, c3?.variant.id, c4?.variant.id, c5?.variant.id]).toEqual([
        'v1',
        'v2',
        'v3',
        'v4',
        'v5',
      ]);
      expect(repository.claimNextVariant({ batchId: 'batch_q', workerId: 'w1' })).toBeNull();

      const v44Write = objectStore.putJson('v44', ['batch_q', 'v1.json'], { version: 44 });
      repository.markVariantReady({
        jobId: c1!.job.id,
        variantId: 'v1',
        documentV44RelPath: v44Write.relPath,
        p0Count: 0,
        p1Count: 1,
        p2Count: 0,
        fontsFallback: false,
      });

      repository.markVariantReady({
        jobId: c3!.job.id,
        variantId: 'v3',
        documentV44RelPath: null,
      });
      repository.updateVariantDecision('v3', 'kept');

      repository.markVariantReady({
        jobId: c4!.job.id,
        variantId: 'v4',
        documentV44RelPath: null,
      });
      repository.updateVariantDecision('v4', 'rejected');

      repository.markVariantFailed({
        jobId: c2!.job.id,
        variantId: 'v2',
        errorMessage: 'Simulated missing image',
      });

      clock += 20_000;
      const reclaimed = repository.reclaimStaleRunning('batch_q');
      expect(reclaimed).toEqual({
        requeuedCount: 1,
        failedCount: 0,
        variantIds: ['v5'],
      });
      expect(repository.getVariant('v5')?.status).toBe('queued');

      const reset = repository.resetFailedVariants('batch_q');
      expect(reset).toEqual({
        resetCount: 1,
        variantIds: ['v2'],
      });

      expect(repository.getVariant('v1')?.status).toBe('ready');
      expect(repository.getVariant('v2')?.status).toBe('queued');
      expect(repository.getVariant('v2')?.errorMessage).toBeNull();
      expect(repository.getVariant('v3')?.status).toBe('kept');
      expect(repository.getVariant('v4')?.status).toBe('rejected');
      expect(repository.getVariant('v5')?.status).toBe('queued');

      const retryClaimA = repository.claimNextVariant({ batchId: 'batch_q', workerId: 'w3' });
      const retryClaimB = repository.claimNextVariant({ batchId: 'batch_q', workerId: 'w3' });
      const reclaimedIds = [retryClaimA?.variant.id, retryClaimB?.variant.id].sort();
      expect(reclaimedIds).toEqual(['v2', 'v5']);

      repository.markVariantReady({
        jobId: retryClaimA!.job.id,
        variantId: retryClaimA!.variant.id,
        documentV44RelPath: null,
      });
      repository.markVariantReady({
        jobId: retryClaimB!.job.id,
        variantId: retryClaimB!.variant.id,
        documentV44RelPath: null,
      });

      expect(repository.getBatchProgressCounts('batch_q')).toEqual({
        total: 5,
        queued: 0,
        running: 0,
        ready: 3,
        failed: 0,
        kept: 1,
        rejected: 1,
      });
    } finally {
      ctx.close();
    }
  });

  it('marks stale jobs failed permanently once maxAttempts is exhausted', () => {
    const dir = makeTempDir();
    let clock = 1_700_000_000_000;
    const ctx = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
      now: () => clock,
    });

    try {
      const { repository } = ctx;
      repository.upsertTemplate({
        id: 'tpl_max',
        name: 'Max',
        sourceKind: 'builtin',
        mode: 'matrix',
        category: 'ad',
        htmlSource: '<div>Hi</div>',
        supportedRatios: ['1:1'],
      });
      repository.createBatch({ id: 'b_max', mode: 'matrix', config: {} });
      repository.createVariants([
        { id: 'v_max', batchId: 'b_max', templateId: 'tpl_max', ratio: '1:1', locale: 'en' },
      ]);
      repository.enqueueBatchVariants({ batchId: 'b_max', maxAttempts: 1 });

      const claimed = repository.claimNextVariant({ batchId: 'b_max', workerId: 'w1', leaseMs: 1_000 });
      expect(claimed?.job.attempt).toBe(1);

      clock += 5_000;
      const reclaimed = repository.reclaimStaleRunning('b_max');
      expect(reclaimed).toEqual({
        requeuedCount: 0,
        failedCount: 1,
        variantIds: ['v_max'],
      });
      expect(repository.getVariant('v_max')?.status).toBe('failed');
    } finally {
      ctx.close();
    }
  });

  it('fences zombie workers via job.id rotation, status checks, and workerId/expectedAttempt validation', () => {
    const dir = makeTempDir();
    let clock = 1_700_000_000_000;
    const ctx = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
      now: () => clock,
    });

    try {
      const { repository } = ctx;
      repository.upsertTemplate({
        id: 'tpl_fence',
        name: 'Fence',
        sourceKind: 'builtin',
        mode: 'matrix',
        category: 'ad',
        htmlSource: '<div>Hi</div>',
        supportedRatios: ['1:1'],
      });
      repository.createBatch({ id: 'b_fence', mode: 'matrix', config: {} });
      repository.createVariants([
        { id: 'v_z', batchId: 'b_fence', templateId: 'tpl_fence', ratio: '1:1', locale: 'en', sequenceIndex: 0 },
        { id: 'v_ready', batchId: 'b_fence', templateId: 'tpl_fence', ratio: '1:1', locale: 'en', sequenceIndex: 1 },
      ]);
      repository.enqueueBatchVariants({ batchId: 'b_fence', maxAttempts: 3 });

      const claimA = repository.claimNextVariant({ batchId: 'b_fence', workerId: 'worker-a', leaseMs: 5_000 });
      expect(claimA?.variant.id).toBe('v_z');
      expect(claimA?.job.attempt).toBe(1);
      const oldJobId = claimA!.job.id;

      const claimReady = repository.claimNextVariant({ batchId: 'b_fence', workerId: 'worker-a', leaseMs: 5_000 });
      repository.markVariantReady({
        jobId: claimReady!.job.id,
        variantId: 'v_ready',
        workerId: 'worker-a',
        expectedAttempt: 1,
        documentV44RelPath: null,
      });

      expect(() =>
        repository.prepareVariantMutation('v_z', { slotValues: { headline: 'Mid-flight' } }),
      ).toThrowError(StorageError);

      try {
        repository.markVariantReady({
          jobId: oldJobId,
          variantId: 'v_z',
          workerId: 'wrong-worker',
          documentV44RelPath: null,
        });
        expect.unreachable('Expected CONFLICT for mismatched workerId');
      } catch (err) {
        expect(err).toBeInstanceOf(StorageError);
        expect((err as StorageError).code).toBe('CONFLICT');
      }

      try {
        repository.markVariantFailed({
          jobId: oldJobId,
          variantId: 'v_z',
          expectedAttempt: 99,
          errorMessage: 'mismatch',
        });
        expect.unreachable('Expected CONFLICT for mismatched expectedAttempt');
      } catch (err) {
        expect(err).toBeInstanceOf(StorageError);
        expect((err as StorageError).code).toBe('CONFLICT');
      }

      clock += 10_000;
      const reclaimed = repository.reclaimStaleRunning('b_fence');
      expect(reclaimed).toEqual({
        requeuedCount: 1,
        failedCount: 0,
        variantIds: ['v_z'],
      });

      const jobsAfterReclaim = repository.listJobs('b_fence').filter((j) => j.variantId === 'v_z');
      expect(jobsAfterReclaim).toHaveLength(2);
      const expiredJob = jobsAfterReclaim.find((j) => j.id === oldJobId);
      const rotatedQueuedJob = jobsAfterReclaim.find((j) => j.id !== oldJobId);
      expect(expiredJob?.status).toBe('failed');
      expect(expiredJob?.errorMessage).toBe('Lease expired; reclaimed');
      expect(rotatedQueuedJob?.status).toBe('queued');
      expect(rotatedQueuedJob?.attempt).toBe(1);
      expect(rotatedQueuedJob?.maxAttempts).toBe(3);

      expect(() =>
        repository.markVariantReady({
          jobId: rotatedQueuedJob!.id,
          variantId: 'v_z',
          documentV44RelPath: null,
        }),
      ).toThrowError(StorageError);

      const claimB = repository.claimNextVariant({ batchId: 'b_fence', workerId: 'worker-b', leaseMs: 10_000 });
      expect(claimB?.variant.id).toBe('v_z');
      expect(claimB?.job.id).toBe(rotatedQueuedJob!.id);
      expect(claimB?.job.attempt).toBe(2);
      expect(claimB?.job.workerId).toBe('worker-b');

      expect(() =>
        repository.markVariantFailed({
          jobId: oldJobId,
          variantId: 'v_z',
          errorMessage: 'Zombie failure',
        }),
      ).toThrowError(StorageError);

      expect(() =>
        repository.markVariantReady({
          jobId: oldJobId,
          variantId: 'v_z',
          documentV44RelPath: null,
        }),
      ).toThrowError(StorageError);

      expect(repository.getVariant('v_z')?.status).toBe('running');
      const activeJob = repository.listJobs('b_fence').find((j) => j.id === claimB!.job.id);
      expect(activeJob?.status).toBe('running');
      expect(activeJob?.workerId).toBe('worker-b');

      const completed = repository.markVariantReady({
        jobId: claimB!.job.id,
        variantId: 'v_z',
        workerId: 'worker-b',
        expectedAttempt: 2,
        documentV44RelPath: null,
      });
      expect(completed.status).toBe('ready');

      const resetAfterSuccess = repository.resetFailedVariants('b_fence');
      expect(resetAfterSuccess).toEqual({ resetCount: 0, variantIds: [] });
      expect(repository.getVariant('v_z')?.status).toBe('ready');
      expect(repository.getVariant('v_ready')?.status).toBe('ready');
    } finally {
      ctx.close();
    }
  });

  it('applies nextBatchStatus consistently when enqueueBatchVariants receives empty variantIds', () => {
    const dir = makeTempDir();
    const ctx = openStorage({
      dbPath: path.join(dir, 'db.sqlite'),
      objectRootDir: path.join(dir, 'objects'),
    });

    try {
      const { repository } = ctx;
      repository.createBatch({ id: 'b_empty', mode: 'matrix', config: {} });
      const res = repository.enqueueBatchVariants({
        batchId: 'b_empty',
        variantIds: [],
        nextBatchStatus: 'Running',
      });
      expect(res).toEqual({ enqueuedCount: 0, jobIds: [] });
      expect(repository.getBatch('b_empty')?.status).toBe('Running');
    } finally {
      ctx.close();
    }
  });
});
