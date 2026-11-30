import { describe, expect, it } from 'vitest';
import {
  rmsNorm,
  applySoftcap,
  softmax,
  withinTolerance,
} from '../../scripts/logit-lens-reference.mjs';

/**
 * Logit Lens acceptance is against an independent Float64 reference, not against
 * the implementation's own output. These tests exercise the reference itself and
 * the tolerance rule; the engine comparison runs in the probe, where a real
 * decode can be captured.
 */

describe('logit lens reference', () => {
  it('rms-normalises and rescales with the output norm weight', () => {
    const value = Float64Array.from([3, 4]);
    const weight = Float64Array.from([2, 2]);
    const out = rmsNorm(value, weight, 0);
    // rms(3,4) = sqrt(12.5); 3/that*2 and 4/that*2
    const rms = Math.sqrt((9 + 16) / 2);
    expect(out[0]).toBeCloseTo((3 / rms) * 2, 12);
    expect(out[1]).toBeCloseTo((4 / rms) * 2, 12);
  });

  it('applies softcap as tanh(x / c) * c and is identity when disabled', () => {
    const logits = Float64Array.from([2, -2]);
    expect(Array.from(applySoftcap(logits, 0))).toEqual([2, -2]);
    const capped = applySoftcap(logits, 4);
    expect(capped[0]).toBeCloseTo(Math.tanh(0.5) * 4, 12);
    expect(capped[1]).toBeCloseTo(-Math.tanh(0.5) * 4, 12);
  });

  it('softmax is monotonic, normalised and order-preserving', () => {
    const probabilities = softmax(Float64Array.from([1, 2, 3]));
    expect(probabilities.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(probabilities[2]!).toBeGreaterThan(probabilities[1]!);
    expect(probabilities[1]!).toBeGreaterThan(probabilities[0]!);
  });

  it('accepts within atol + rtol * |reference| and rejects outside it', () => {
    expect(withinTolerance(1.0, 1.0)).toBe(true);
    // 1e-4 + 1e-4*1 = 2e-4 of slack at reference 1.
    expect(withinTolerance(1.0 + 1.9e-4, 1.0)).toBe(true);
    expect(withinTolerance(1.0 + 2.1e-4, 1.0)).toBe(false);
    expect(withinTolerance(Number.NaN, 1.0)).toBe(false);
    expect(withinTolerance(Number.POSITIVE_INFINITY, 1.0)).toBe(false);
  });

  it('scales tolerance with the reference magnitude', () => {
    // At reference 1000 the relative term dominates: 0.09 is inside 1e-4 + 0.1.
    expect(withinTolerance(1000.09, 1000)).toBe(true);
    expect(withinTolerance(1000.11, 1000)).toBe(false);
  });

  it('keeps full-vocabulary probabilities unnormalised over the top-K subset', () => {
    // The engine reports softmax over the whole vocabulary and then selects K
    // rows; the stored probabilities must therefore not sum to 1.
    const vocab = 1000;
    const logits = new Float64Array(vocab);
    logits.fill(-10);
    logits[0] = 10;
    const probabilities = softmax(logits);
    const stored = Array.from(probabilities.slice(0, 64)).reduce((a, b) => a + b, 0);
    expect(stored).toBeLessThan(1);
    expect(probabilities[0]!).toBeGreaterThan(0.99);
  });
});

import { createWorkbenchLens } from './lenses.js';

const selection = {
  deploymentId: 'd',
  sessionId: 's',
  operationId: 'op-1',
  packageId: 'p',
  modelId: 'm',
};

describe('workbench lens port', () => {
  const row = (layer: number, logits: number[]) => ({
    layer,
    tokenIds: logits.map((_value: number, i: number) => i),
    logits,
    probabilities: logits.map(() => 0.1),
  });

  it('returns a validated captured trace', async () => {
    const lens = createWorkbenchLens({
      read: () => Promise.resolve({ supported: true, layers: [row(0, [3, 2, 1])] }),
    });
    const trace = await lens.readCapturedTrace(
      { selection, positions: [0] },
      new AbortController().signal,
    );
    expect(trace.layers).toHaveLength(1);
    expect(trace.supported).toBe(true);
  });

  it('surfaces unsupported as a value, never an empty success', async () => {
    const lens = createWorkbenchLens({
      read: () => Promise.resolve({ supported: false, layers: [] }),
    });
    const trace = await lens.readCapturedTrace(
      { selection, positions: [0] },
      new AbortController().signal,
    );
    expect(trace.supported).toBe(false);
    expect(trace.layers).toHaveLength(0);
  });

  it.each([
    ['ascending logits', { supported: true, layers: [row(0, [1, 2, 3])] }],
    ['duplicate layer', { supported: true, layers: [row(0, [3, 2]), row(0, [3, 2])] }],
    [
      'mismatched lengths',
      {
        supported: true,
        layers: [{ layer: 0, tokenIds: [0, 1], logits: [3], probabilities: [0.1, 0.1] }],
      },
    ],
    ['non-finite value', { supported: true, layers: [row(0, [Number.NaN, 2])] }],
    [
      'duplicate token id',
      {
        supported: true,
        layers: [{ layer: 0, tokenIds: [1, 1], logits: [3, 2], probabilities: [0.1, 0.1] }],
      },
    ],
  ])('rejects an inconsistent trace: %s', async (_label, result) => {
    const lens = createWorkbenchLens({ read: () => Promise.resolve(result) });
    await expect(
      lens.readCapturedTrace({ selection, positions: [0] }, new AbortController().signal),
    ).rejects.toThrow('INVALID_LENS_TRACE');
  });

  it('rejects an empty or negative position set', async () => {
    const lens = createWorkbenchLens({
      read: () => Promise.resolve({ supported: true, layers: [row(0, [3])] }),
    });
    await expect(
      lens.readCapturedTrace({ selection, positions: [] }, new AbortController().signal),
    ).rejects.toThrow('INVALID_LENS_REQUEST');
    await expect(
      lens.readCapturedTrace({ selection, positions: [-1] }, new AbortController().signal),
    ).rejects.toThrow('INVALID_LENS_REQUEST');
  });
});
