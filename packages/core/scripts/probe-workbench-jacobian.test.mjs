import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareTransport } from './probe-workbench-jacobian.mjs';
const native = () => ({
  kind: 'hidden-state-transport',
  precision: 'fp32',
  result: [1, -3, 2],
  coordinates: [1, 2, 0],
});
test('checks the FP32 transport and native coordinate ranking', () => {
  const result = compareTransport(native(), Float64Array.from([1, -3, 2]));
  assert.equal(result.passed, true);
  assert.equal(result.coordinateItems, 3);
  assert.equal(result.vocabularyReadoutQualified, false);
});
test('rejects wrong native ranks, precision, dimensions and non-finite values', () => {
  for (const change of [
    { coordinates: [0, 1, 2] },
    { precision: 'fp64' },
    { result: [1] },
    { result: [1, NaN, 2] },
  ]) {
    assert.equal(
      compareTransport({ ...native(), ...change }, Float64Array.from([1, -3, 2])).passed,
      false,
    );
  }
});
test('rejects transport errors outside the approved numerical tolerance', () => {
  assert.equal(
    compareTransport({ ...native(), result: [1.01, -3, 2] }, Float64Array.from([1, -3, 2])).passed,
    false,
  );
});
