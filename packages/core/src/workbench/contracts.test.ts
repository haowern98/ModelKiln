import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { decodeWorkbenchRequest, decodePreparedReceipt, recipeDigest } from './contracts.js';
import type { TargetType } from './contracts.js';

const source = 'a'.repeat(64);
const assignment: { name: string; type: TargetType } = {
  name: 'blk.0.attn_q.weight',
  type: 'Q8_0',
};
const request = () => ({
  schemaVersion: 1,
  operationId: 'prepare-1',
  mode: 'IN_MEMORY_RECIPE',
  modelPath: 'E:/fixtures/tiny.gguf',
  sourceSha256: source,
  recipe: { sha256: recipeDigest(source, [assignment]), assignments: [{ ...assignment }] },
});
const receipt = () => ({
  schemaVersion: 1,
  event: 'prepared',
  operationId: 'prepare-1',
  mode: 'IN_MEMORY_RECIPE',
  sourceSha256: source,
  recipeSha256: recipeDigest(source, [assignment]),
  backend: {
    abi: 1,
    profile: 'cpu-foundation-v1',
    upstreamCommit: '4f31296a907d73f3409f720429bcf31111615d77',
  },
  tensors: [
    {
      name: assignment.name,
      sourceType: 'F32',
      requestedType: 'Q8_0',
      effectiveType: 'Q8_0',
      verified: true,
    },
  ],
  convertedTensors: 1,
  decodedTokens: 2,
  finiteLogits: true,
  sourceUnchanged: true,
  temporaryGgufWritten: false,
  lensSupported: false,
  lens: [],
});

describe('workbench preparation contracts', () => {
  it('binds an immutable, canonical recipe to its source hash', () => {
    expect(recipeDigest(source, [assignment])).toBe(
      createHash('sha256')
        .update(JSON.stringify({ assignments: [assignment], sourceSha256: source }))
        .digest('hex'),
    );
    const input = request();
    const value = decodeWorkbenchRequest(input);
    input.recipe.assignments[0]!.type = 'F16';
    expect(value.recipe?.assignments[0]?.type).toBe('Q8_0');
    expect(Object.isFrozen(value.recipe?.assignments)).toBe(true);
  });

  it.each([
    (r: ReturnType<typeof request>) => ({ ...r, recipe: { ...r.recipe, sha256: 'b'.repeat(64) } }),
    (r: ReturnType<typeof request>) => ({ ...r, sourceSha256: 'c'.repeat(64) }),
    (r: ReturnType<typeof request>) => ({
      ...r,
      recipe: { ...r.recipe, assignments: [assignment, assignment] },
    }),
    (r: ReturnType<typeof request>) => ({
      ...r,
      recipe: { ...r.recipe, assignments: [{ ...assignment, type: 'UNKNOWN' }] },
    }),
    (r: ReturnType<typeof request>) => ({ ...r, modelPath: '../escape.gguf' }),
    (r: ReturnType<typeof request>) => ({ ...r, operationId: '__proto__' }),
    (r: ReturnType<typeof request>) => ({ ...r, mode: 'ORIGINAL' }),
    (r: ReturnType<typeof request>) => ({ ...r, extra: true }),
  ])('rejects malformed, unbound or unsupported requests', (change) => {
    expect(() => decodeWorkbenchRequest(change(request()))).toThrow('INVALID_WORKBENCH_CONTROL');
  });

  it('keeps original artifact preparation distinct from a recipe', () => {
    const input = { ...request(), mode: 'ORIGINAL', recipe: null };
    expect(decodeWorkbenchRequest(input).recipe).toBeNull();
  });

  it('accepts actual tensor receipts correlated with the captured request', () => {
    expect(
      decodePreparedReceipt(receipt(), decodeWorkbenchRequest(request()), 1).convertedTensors,
    ).toBe(1);
  });

  it.each([
    () => ({ ...receipt(), operationId: 'stale-operation' }),
    () => ({ ...receipt(), sourceSha256: 'b'.repeat(64) }),
    () => ({ ...receipt(), recipeSha256: null }),
    () => ({ ...receipt(), temporaryGgufWritten: true }),
    () => ({ ...receipt(), convertedTensors: 0 }),
    () => ({ ...receipt(), finiteLogits: false }),
    () => ({ ...receipt(), tensors: [{ ...receipt().tensors[0], effectiveType: 'F32' }] }),
    () => ({ ...receipt(), tensors: [] }),
    () => ({ ...receipt(), backend: { ...receipt().backend, abi: 2 } }),
  ])('rejects stale, mismatched, incomplete or fabricated success', (change) => {
    expect(() => decodePreparedReceipt(change(), decodeWorkbenchRequest(request()), 1)).toThrow(
      'INVALID_WORKBENCH_RECEIPT',
    );
  });

  it('requires coverage of the independently inspected source tensor count', () => {
    expect(() => decodePreparedReceipt(receipt(), decodeWorkbenchRequest(request()), 11)).toThrow(
      'INVALID_WORKBENCH_RECEIPT',
    );
  });

  // A model's tensor count is a property of the model, not of this protocol.
  // Bounding it by count rejected valid models well before the serialized size
  // limit; the byte cap is the only bound.
  it.each([4_097, 9_000])('accepts a receipt with %i tensors, bounded by size alone', (count) => {
    const tensors = Array.from({ length: count }, (_, index) => ({
      name: `blk.${index}.ffn_gate_exps`,
      sourceType: 'F32',
      requestedType: 'F32',
      effectiveType: 'F32',
      verified: true,
    }));
    const value = decodePreparedReceipt(
      { ...receipt(), mode: 'ORIGINAL', recipeSha256: null, tensors, convertedTensors: 0 },
      decodeWorkbenchRequest({ ...request(), mode: 'ORIGINAL', recipe: null }),
      count,
    );
    expect(value.tensors).toHaveLength(count);
  });

  it('still rejects a receipt that exceeds the serialized byte cap', () => {
    const tensors = Array.from({ length: 40_000 }, (_, index) => ({
      name: `blk.${index}.ffn_gate_up_exps.weight`,
      sourceType: 'F32',
      requestedType: 'F32',
      effectiveType: 'F32',
      verified: true,
    }));
    expect(() =>
      decodePreparedReceipt(
        { ...receipt(), mode: 'ORIGINAL', recipeSha256: null, tensors, convertedTensors: 0 },
        decodeWorkbenchRequest({ ...request(), mode: 'ORIGINAL', recipe: null }),
        tensors.length,
      ),
    ).toThrow('INVALID_WORKBENCH_RECEIPT');
  });
});
