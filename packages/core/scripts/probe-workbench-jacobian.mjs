/**
 * Jacobian hidden-state transport acceptance (not full Lens qualification).
 *
 * The analysis is J · r for one recorded residual r at one layer. It needs no
 * output head and no softmax, so a quantized head elsewhere in the model does
 * not affect it: the only inputs are the residual (captured from a real decode)
 * and one MIJLENS1 matrix (read from the external asset).
 *
 * The reference recomputes J · r in Float64 from the same residual and the same
 * asset bytes, so agreement is evidence rather than self-consistency.
 *
 * Case file:
 *   { "modelPath": "...gguf", "assetPath": "...mijlens", "layer": 0,
 *     "residualsFile": "...json" }
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { withinTolerance } from './logit-lens-reference.mjs';

const ATOL = 1e-4;
const RTOL = 1e-4;
/** Displayed hidden-state coordinates, not vocabulary predictions. */
const ADVERTISED = 64;

/** Read one MIJLENS1 matrix in Float64, independent of the native reader. */
export async function readAssetLayer(assetPath, layer) {
  const bytes = await readFile(assetPath);
  if (bytes.toString('ascii', 0, 8) !== 'MIJLENS1') throw Error('JACOBIAN_ASSET_MAGIC');
  const jsonLength = bytes.readUInt32LE(12);
  const manifest = JSON.parse(bytes.toString('utf8', 16, 16 + jsonLength));
  // The payload begins immediately after the manifest; it is not padded.
  const payloadBase = 16 + jsonLength;
  const entry = manifest.matrices.find((matrix) => matrix.layer === layer);
  if (!entry) throw Error('JACOBIAN_LAYER_MISSING');
  const dimension = manifest.dModel;
  const start = payloadBase + entry.payloadOffset;
  const count = dimension * dimension;
  if (start + entry.byteLength > bytes.length) throw Error('JACOBIAN_ASSET_TRUNCATED');
  const values = new Float64Array(count);
  for (let i = 0; i < count; i += 1) values[i] = halfToFloat(bytes.readUInt16LE(start + i * 2));
  return { dimension, values, manifest };
}

function halfToFloat(half) {
  const sign = half & 0x8000 ? -1 : 1;
  const exponent = (half >> 10) & 0x1f;
  const mantissa = half & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 0x1f) return mantissa ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

/** J · r, row-major J of shape [dimension, dimension]. */
export function applyJacobian(matrix, dimension, residual) {
  const out = new Float64Array(dimension);
  for (let row = 0; row < dimension; row += 1) {
    let sum = 0;
    const base = row * dimension;
    for (let column = 0; column < dimension; column += 1)
      sum += matrix[base + column] * residual[column];
    out[row] = sum;
  }
  return out;
}

export async function jacobianAcceptance(casePath) {
  const spec = JSON.parse(await readFile(casePath, 'utf8'));
  const residualCapture = JSON.parse(await readFile(spec.residualsFile, 'utf8'));
  const entry = residualCapture.layers.find((row) => row.layer === spec.layer);
  if (!entry) return { passed: false, reason: 'RESIDUAL_LAYER_MISSING' };

  const modelSha = await digestFile(spec.modelPath);
  if (residualCapture.sourceSha256 !== modelSha)
    return { passed: false, reason: 'RESIDUAL_SOURCE_MISMATCH' };

  const asset = await readAssetLayer(spec.assetPath, spec.layer);
  const residual = Float64Array.from(entry.residual);
  if (residual.length !== asset.dimension) return { passed: false, reason: 'DIMENSION_MISMATCH' };

  // Reference: Float64 J · r computed here, from the same bytes the reader uses.
  const expected = applyJacobian(asset.values, asset.dimension, residual);
  if (!expected.every(Number.isFinite)) return { passed: false, reason: 'NON_FINITE_RESULT' };

  // The worker's answer for the same layer and residual, through the native reader.
  const actual = await readNativeLayer(spec.assetPath, spec.layer, residual);
  if (!actual) return { passed: false, reason: 'NATIVE_READER_UNAVAILABLE' };

  const comparison = compareTransport(actual, expected);
  return {
    ...comparison,
    layer: spec.layer,
    dimension: asset.dimension,
    assetSha256: await digestFile(spec.assetPath),
    modelSha256: modelSha,
    sourceModel: asset.manifest.sourceModel?.huggingFaceModel ?? null,
  };
}

/** Checks native FP32 transport and native ranking against an independent FP64 oracle. */
export function compareTransport(actual, expected) {
  if (
    actual.kind !== 'hidden-state-transport' ||
    actual.precision !== 'fp32' ||
    !Array.isArray(actual.result) ||
    actual.result.length !== expected.length ||
    !actual.result.every(Number.isFinite) ||
    !expected.every(Number.isFinite)
  )
    return { passed: false, reason: 'INVALID_NATIVE_TRANSPORT' };
  const count = Math.min(ADVERTISED, expected.length);
  if (
    !Array.isArray(actual.coordinates) ||
    actual.coordinates.length !== count ||
    new Set(actual.coordinates).size !== count ||
    actual.coordinates.some(
      (index) => !Number.isInteger(index) || index < 0 || index >= expected.length,
    )
  )
    return { passed: false, reason: 'INVALID_NATIVE_COORDINATES' };
  let worst = 0;
  for (let i = 0; i < expected.length; i += 1) {
    const error = Math.abs(actual.result[i] - expected[i]);
    worst = Math.max(worst, error);
    if (!withinTolerance(actual.result[i], expected[i], ATOL, RTOL))
      return { passed: false, reason: `ROW_TOLERANCE:${i}`, error };
  }
  const actualOrder = actual.result
    .map((value, index) => ({ value, index }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.index - b.index)
    .slice(0, count);
  if (actual.coordinates.some((index, rank) => index !== actualOrder[rank].index))
    return { passed: false, reason: 'NATIVE_RANK_MISMATCH' };
  // At the boundary, only a numerical tie can exchange membership.
  const expectedOrder = Array.from(expected, (value, index) => ({ value, index })).sort(
    (a, b) => Math.abs(b.value) - Math.abs(a.value) || a.index - b.index,
  );
  const included = new Set(actual.coordinates);
  for (const missing of expectedOrder.slice(0, count)) {
    if (included.has(missing.index)) continue;
    for (const index of actual.coordinates) {
      const budget = 2 * ATOL + RTOL * (Math.abs(missing.value) + Math.abs(expected[index]));
      if (Math.abs(missing.value) - Math.abs(expected[index]) > budget)
        return { passed: false, reason: 'REFERENCE_RANK_MISMATCH' };
    }
  }
  return {
    passed: true,
    kind: 'hidden-state-transport',
    precision: 'fp32',
    rowsCompared: expected.length,
    worstError: worst,
    coordinateItems: count,
    vocabularyReadoutQualified: false,
    topCoordinate: { index: actual.coordinates[0], value: actual.result[actual.coordinates[0]] },
  };
}

async function digestFile(file) {
  const { createHash: hash } = await import('node:crypto');
  const { createReadStream } = await import('node:fs');
  return new Promise((resolve, reject) => {
    const accumulator = hash('sha256');
    createReadStream(file)
      .on('data', (chunk) => accumulator.update(chunk))
      .on('end', () => resolve(accumulator.digest('hex')))
      .on('error', reject);
  });
}

/**
 * Runs the native reader over the same layer. The reader is invoked through the
 * built test binary, which reads one matrix and emits FP32 values and ranks, so a
 * disagreement between the two independent implementations is detectable.
 */
async function readNativeLayer(assetPath, layer, residual) {
  const { execFileSync } = await import('node:child_process');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const binary = path.join(root, 'out/workbench-foundation/runtime/workbench_jacobian_apply.exe');
  const residualFile = path.join(root, 'out/manual/jacobian-residual.json');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(residualFile, JSON.stringify({ residual: Array.from(residual) }));
  let stdout;
  try {
    stdout = execFileSync(
      binary,
      ['--asset', assetPath, '--layer', String(layer), '--residual', residualFile],
      {
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        timeout: 120_000,
      },
    );
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
  const parsed = JSON.parse(stdout);
  return parsed;
}

export { createHash };
