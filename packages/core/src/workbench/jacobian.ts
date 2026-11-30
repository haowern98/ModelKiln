import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';

/** Asset identity the analysis is bound to; never inferred from the file alone. */
export interface JacobianAssetIdentity {
  readonly path: string;
  readonly sha256: string;
  readonly byteLength: number;
}

export interface AnalysisIdentity {
  readonly generationId: string;
  readonly analysisId: string;
  readonly modelId: string;
  readonly modelSha256: string;
  readonly recipeSha256: string | null;
  readonly tokenizerSha256: string;
  readonly templateId: string;
  readonly inputTokenRecord: readonly number[];
  readonly selectedTokenIndex: number;
  readonly layer: number;
  readonly asset: JacobianAssetIdentity;
  readonly packageId: string;
}

/** A completed result. Partial, cancelled or failed analyses are never this shape. */
export interface JacobianCompanion {
  readonly schemaVersion: 1;
  readonly complete: true;
  readonly identity: AnalysisIdentity;
  readonly dimension: number;
  readonly items: readonly {
    readonly token: number;
    readonly value: number;
    readonly rank: number;
  }[];
  readonly completedAt: string;
  readonly digest: string;
}

export function companionDigest(value: Omit<JacobianCompanion, 'digest'>): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        ...value,
        // Key order in the stored identity must not change the digest.
        identity: Object.fromEntries(
          Object.entries(value.identity).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      }),
    )
    .digest('hex');
}

const FILENAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/u;

/**
 * Immutable companion store.
 *
 * Approved policy: a completed companion is written once and retained until
 * explicitly deleted. There is no age- or size-based eviction, and nothing
 * partial is ever persisted as complete. Writing the same analysis twice is
 * idempotent; writing different content under an existing id is refused.
 */
export function createCompanionStore(root: string) {
  const directory = path.join(root, 'jacobian-companions');
  const file = (analysisId: string) => path.join(directory, `${analysisId}.json`);

  const guard = (analysisId: string) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(analysisId))
      throw Error('INVALID_ANALYSIS_ID');
  };

  return {
    /**
     * Writes a completed companion. Returns `created: false` when an identical
     * result already exists, and throws on a conflicting write rather than
     * overwriting evidence.
     */
    async save(companion: JacobianCompanion): Promise<{ created: boolean; path: string }> {
      guard(companion.identity.analysisId);
      if (companion.complete !== true) throw Error('INCOMPLETE_RESULT');
      // A digest mismatch means the record was altered after completion.
      const expected = companionDigest({ ...companion, digest: undefined } as never);
      if (expected !== companion.digest) throw Error('DIGEST_MISMATCH');
      await mkdir(directory, { recursive: true });
      const target = file(companion.identity.analysisId);
      let existing: string | undefined;
      try {
        existing = await readFile(target, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      const text = `${JSON.stringify(companion, null, 2)}\n`;
      if (existing !== undefined) {
        if (existing === text) return { created: false, path: target };
        throw Error('CONFLICTING_RESULT');
      }
      // Write-then-rename so a torn write can never appear as a complete record.
      const temporary = `${target}.tmp`;
      await writeFile(temporary, text, { flag: 'wx' });
      await rename(temporary, target);
      return { created: true, path: target };
    },

    /**
     * Loads a saved companion. Idempotent and independent of the current model:
     * it re-verifies the stored digest rather than trusting the file.
     */
    async load(analysisId: string): Promise<JacobianCompanion | null> {
      guard(analysisId);
      if (!FILENAME.test(`${analysisId}.json`)) throw Error('INVALID_ANALYSIS_ID');
      let text: string;
      try {
        text = await readFile(file(analysisId), 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
      const parsed = JSON.parse(text) as JacobianCompanion;
      if (parsed.complete !== true) throw Error('INCOMPLETE_RESULT');
      const expected = companionDigest({ ...parsed, digest: undefined } as never);
      if (expected !== parsed.digest) throw Error('DIGEST_MISMATCH');
      return parsed;
    },
  };
}

export type CompanionStore = ReturnType<typeof createCompanionStore>;

/** A recorded generation window the analysis replays; never the live chat context. */
export interface ReplayWindow {
  readonly inputTokenRecord: readonly number[];
  readonly selectedTokenIndex: number;
}

/**
 * Builds the replay token sequence for one analysis.
 *
 * The selected token is excluded from its own prediction context, so the
 * analysis sees exactly what the model saw when it produced that token. The
 * window is never empty and the index must fall inside the recorded record:
 * replaying one lone token, or a token that was not recorded, is a bug rather
 * than a degenerate case to muddle through.
 */
export function buildReplayContext(window: ReplayWindow): number[] {
  const { inputTokenRecord, selectedTokenIndex } = window;
  if (!inputTokenRecord.length) throw Error('EMPTY_TOKEN_RECORD');
  if (
    !Number.isInteger(selectedTokenIndex) ||
    selectedTokenIndex < 0 ||
    selectedTokenIndex >= inputTokenRecord.length
  )
    throw Error('INVALID_SELECTED_INDEX');
  const context = inputTokenRecord.slice(0, selectedTokenIndex);
  // Excluding the selected token must not leave nothing to replay.
  if (context.length === 0) throw Error('EMPTY_REPLAY_CONTEXT');
  if (context.some((token) => !Number.isInteger(token) || token < 0))
    throw Error('INVALID_TOKEN_RECORD');
  return context;
}
