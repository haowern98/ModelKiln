import type { Selection } from '../runtime/contracts.js';

/** One layer's lens readout, as the worker reported it. */
export interface LensLayerResult {
  readonly layer: number;
  readonly tokenIds: readonly number[];
  readonly logits: readonly number[];
  readonly probabilities: readonly number[];
}

export interface CapturedTrace {
  readonly operationId: string;
  readonly layers: readonly LensLayerResult[];
  /** False when the engine answered "not supported" for this graph or architecture. */
  readonly supported: boolean;
}

export interface ReadCapturedTraceRequest {
  readonly selection: Selection;
  /** Token positions the trace must be bound to; never inferred. */
  readonly positions: readonly number[];
}

export interface WorkbenchLensPort {
  readCapturedTrace(
    request: ReadCapturedTraceRequest,
    signal: AbortSignal,
  ): Promise<CapturedTrace>;
}

export interface LensDeps {
  /** Supplies the worker's decoded lens rows for one operation. */
  readonly read: (
    request: ReadCapturedTraceRequest,
    signal: AbortSignal,
  ) => Promise<{ supported: boolean; layers: readonly LensLayerResult[] }>;
}

const candidates = 64;

/** Rejects a trace that is not self-consistent before any caller sees it. */
function validate(trace: CapturedTrace): CapturedTrace {
  if (trace.supported && trace.layers.length === 0)
    throw Error('INVALID_LENS_TRACE');
  const seen = new Set<number>();
  for (const layer of trace.layers) {
    if (!Number.isInteger(layer.layer) || layer.layer < 0) throw Error('INVALID_LENS_TRACE');
    if (seen.has(layer.layer)) throw Error('INVALID_LENS_TRACE');
    seen.add(layer.layer);
    const { tokenIds, logits, probabilities } = layer;
    if (
      tokenIds.length === 0 ||
      tokenIds.length > candidates ||
      logits.length !== tokenIds.length ||
      probabilities.length !== tokenIds.length
    )
      throw Error('INVALID_LENS_TRACE');
    if (new Set(tokenIds).size !== tokenIds.length) throw Error('INVALID_LENS_TRACE');
    for (let i = 0; i < logits.length; i += 1) {
      if (!Number.isFinite(logits[i]!) || !Number.isFinite(probabilities[i]!))
        throw Error('INVALID_LENS_TRACE');
      if (!Number.isInteger(tokenIds[i]!) || tokenIds[i]! < 0) throw Error('INVALID_LENS_TRACE');
      // Candidates are reported in descending order; a disordered row is a bug.
      if (i > 0 && logits[i - 1]! < logits[i]!) throw Error('INVALID_LENS_TRACE');
    }
  }
  return trace;
}

/**
 * Read-only lens access over a completed decode. It never mutates the trace,
 * the chat state or the model, and it surfaces "unsupported" as a value rather
 * than an empty success.
 */
export function createWorkbenchLens(deps: LensDeps): WorkbenchLensPort {
  return {
    async readCapturedTrace(request, signal) {
      if (signal.aborted) throw Error('CANCELLED');
      if (!request.positions.length || request.positions.some((p) => !Number.isInteger(p) || p < 0))
        throw Error('INVALID_LENS_REQUEST');
      const result = await deps.read(request, signal);
      if (signal.aborted) throw Error('CANCELLED');
      return validate({
        operationId: request.selection.operationId,
        layers: result.layers,
        supported: result.supported,
      });
    },
  };
}
