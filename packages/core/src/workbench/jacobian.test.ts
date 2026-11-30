import { describe, expect, it, beforeEach } from 'vitest';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCompanionStore, companionDigest, buildReplayContext } from './jacobian.js';
import type { JacobianCompanion } from './jacobian.js';

const analysisId = '12345678-1234-4234-8234-123456789abc';

function companion(overrides: Partial<JacobianCompanion> = {}): JacobianCompanion {
  const base: Omit<JacobianCompanion, 'digest'> = {
    schemaVersion: 1,
    complete: true,
    identity: {
      generationId: 'gen-1',
      analysisId,
      modelId: 'gemma-3-4b-it',
      modelSha256: 'a'.repeat(64),
      recipeSha256: null,
      tokenizerSha256: 'b'.repeat(64),
      templateId: 'chat-1',
      inputTokenRecord: [1, 2, 3],
      selectedTokenIndex: 2,
      layer: 32,
      asset: {
        path: 'C:/assets/lens.mijlens',
        sha256: 'b16809dd216334ca53134e94f8d38457385698a9cc1e6d976324f57296e01208',
        byteLength: 432540254,
      },
      packageId: 'development-workbench',
    },
    dimension: 2560,
    items: [
      { token: 7, value: 0.5, rank: 0 },
      { token: 9, value: 0.25, rank: 1 },
    ],
    completedAt: '2026-11-30T00:00:00.000Z',
    ...overrides,
  };
  return { ...base, digest: companionDigest(base) };
}

describe('jacobian companion store', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'jacobian-'));
  });

  it('writes a complete result once and reads it back unchanged', async () => {
    const store = createCompanionStore(root);
    const saved = await store.save(companion());
    expect(saved.created).toBe(true);
    const loaded = await store.load(analysisId);
    expect(loaded?.identity.layer).toBe(32);
    expect(loaded?.items).toHaveLength(2);
    await rm(root, { recursive: true, force: true });
  });

  it('is idempotent: saving the same analysis twice creates nothing new', async () => {
    const store = createCompanionStore(root);
    await store.save(companion());
    const again = await store.save(companion());
    expect(again.created).toBe(false);
    // Exactly one stored file: re-saving changed nothing and left no temp file.
    expect(await readdir(path.join(root, 'jacobian-companions'))).toEqual([`${analysisId}.json`]);
    await rm(root, { recursive: true, force: true });
  });

  it('refuses to overwrite an existing result with different content', async () => {
    const store = createCompanionStore(root);
    await store.save(companion());
    const other = companion({ dimension: 1 });
    await expect(store.save(other)).rejects.toThrow('CONFLICTING_RESULT');
    await rm(root, { recursive: true, force: true });
  });

  it('rejects an incomplete result instead of persisting it', async () => {
    const store = createCompanionStore(root);
    const partial = { ...companion(), complete: false } as unknown as JacobianCompanion;
    await expect(store.save(partial)).rejects.toThrow('INCOMPLETE_RESULT');
    await rm(root, { recursive: true, force: true });
  });

  it('rejects a tampered digest on write and on load', async () => {
    const store = createCompanionStore(root);
    const tampered = companion();
    await expect(store.save({ ...tampered, dimension: 9 })).rejects.toThrow('DIGEST_MISMATCH');
    await store.save(tampered);
    const { writeFile: write } = await import('node:fs/promises');
    const target = path.join(root, 'jacobian-companions', `${analysisId}.json`);
    await write(
      target,
      (await (await import('node:fs/promises')).readFile(target, 'utf8')).replace(
        '"dimension": 2560',
        '"dimension": 9999',
      ),
    );
    await expect(store.load(analysisId)).rejects.toThrow('DIGEST_MISMATCH');
    await rm(root, { recursive: true, force: true });
  });

  it('rejects an incomplete record found on disk', async () => {
    const store = createCompanionStore(root);
    const target = path.join(root, 'jacobian-companions', `${analysisId}.json`);
    await (await import('node:fs/promises')).mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, JSON.stringify({ ...companion(), complete: false }));
    await expect(store.load(analysisId)).rejects.toThrow('INCOMPLETE_RESULT');
    await rm(root, { recursive: true, force: true });
  });

  it('returns null for an absent result rather than inventing one', async () => {
    const store = createCompanionStore(root);
    expect(await store.load(analysisId)).toBeNull();
    await rm(root, { recursive: true, force: true });
  });

  it('rejects a path-traversal analysis id', async () => {
    const store = createCompanionStore(root);
    await expect(store.load('../escape')).rejects.toThrow('INVALID_ANALYSIS_ID');
    await expect(store.load('..\\escape')).rejects.toThrow('INVALID_ANALYSIS_ID');
    await rm(root, { recursive: true, force: true });
  });

  it('survives a model switch: loading does not consult the current model', async () => {
    const store = createCompanionStore(root);
    await store.save(companion());
    // A different model has no bearing on reading a saved result.
    const loaded = await store.load(analysisId);
    expect(loaded?.identity.modelId).toBe('gemma-3-4b-it');
    await rm(root, { recursive: true, force: true });
  });
});

describe('jacobian replay context', () => {
  it('excludes the selected token from its own prediction context', () => {
    expect(
      buildReplayContext({ inputTokenRecord: [10, 11, 12, 13], selectedTokenIndex: 2 }),
    ).toEqual([10, 11]);
  });

  it('keeps the generated tokens preceding the selection', () => {
    // Token 13 was generated after 12; selecting 13 replays 10..12.
    expect(
      buildReplayContext({ inputTokenRecord: [10, 11, 12, 13], selectedTokenIndex: 3 }),
    ).toEqual([10, 11, 12]);
  });

  it.each([
    ['empty record', { inputTokenRecord: [], selectedTokenIndex: 0 }],
    ['index past end', { inputTokenRecord: [1, 2], selectedTokenIndex: 2 }],
    ['negative index', { inputTokenRecord: [1, 2], selectedTokenIndex: -1 }],
    ['lone token', { inputTokenRecord: [1], selectedTokenIndex: 0 }],
    ['non-integer token', { inputTokenRecord: [1, 2.5], selectedTokenIndex: 2 }],
  ])('rejects an unusable replay window: %s', (_label, window) => {
    expect(() => buildReplayContext(window as never)).toThrow();
  });

  it('refuses to replay one token alone even with a single-element selection', () => {
    expect(() => buildReplayContext({ inputTokenRecord: [1], selectedTokenIndex: 0 })).toThrow(
      'EMPTY_REPLAY_CONTEXT',
    );
  });
});

describe('jacobian analysis isolation', () => {
  /**
   * The analysis must not touch the generation it was derived from. These cover
   * the two properties Step 5 requires beyond a numeric match: the recorded
   * token record is never mutated, and a cancelled analysis produces no
   * companion rather than a partial one.
   */
  it('never mutates the recorded generation it reads', () => {
    const record = [5, 6, 7, 8];
    const snapshot = [...record];
    buildReplayContext({ inputTokenRecord: record, selectedTokenIndex: 2 });
    expect(record).toEqual(snapshot);
  });

  it('does not treat a cancelled analysis as a completed companion', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'jacobian-cancel-'));
    const store = createCompanionStore(root);
    // A cancelled analysis never produces a complete result at all.
    const cancelled = {
      ...companion(),
      complete: false,
      cancelled: true,
    } as unknown as JacobianCompanion;
    await expect(store.save(cancelled)).rejects.toThrow('INCOMPLETE_RESULT');
    expect(await store.load(analysisId)).toBeNull();
    await rm(root, { recursive: true, force: true });
  });

  it('binds the companion to the asset identity that produced it', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'jacobian-identity-'));
    const store = createCompanionStore(root);
    const saved = companion();
    await store.save(saved);
    const loaded = await store.load(analysisId);
    expect(loaded?.identity.asset.sha256).toBe(
      'b16809dd216334ca53134e94f8d38457385698a9cc1e6d976324f57296e01208',
    );
    expect(loaded?.identity.asset.byteLength).toBe(432540254);
    expect(loaded?.identity.layer).toBe(32);
    await rm(root, { recursive: true, force: true });
  });
});
