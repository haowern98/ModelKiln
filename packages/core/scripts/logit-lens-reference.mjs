/**
 * Independent Float64 reference for Logit Lens.
 *
 * This deliberately shares no code with the native lens implementation. It reads
 * residuals, the final norm weight and the output projection straight out of a
 * GGUF file and recomputes, in Float64, what a correct lens readout must be:
 *
 *   residual(il, token) -> final norm -> output head -> [softcap] -> softmax
 *
 * The point is that a disagreement is meaningful. If this file and the worker
 * each derive their own answer, a matching comparison is evidence; if the
 * worker generated its own expected values, it would only be evidence that the
 * arithmetic is self-consistent.
 *
 * Scope: CPU / F32 profile only. Quantized output heads and GPU execution need
 * separate qualification.
 */
import { open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';

/** Minimal GGUF v3 reader: enough for metadata, tensor index and raw bytes. */
export class GgufReader {
  #handle;
  #tensors;
  #dataOffset;

  /** @param {string} file absolute path to a GGUF v3 file */
  static async open(file) {
    const reader = new GgufReader();
    reader.#handle = await open(file, 'r');
    await reader.#parse();
    return reader;
  }

  async #read(offset, length) {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await this.#handle.read(buffer, 0, length, offset);
    if (bytesRead !== length) throw Error('TRUNCATED_GGUF');
    return buffer;
  }

  async #parse() {
    const header = await this.#read(0, 24);
    const magic = header.toString('ascii', 0, 4);
    if (magic !== 'GGUF') throw Error('NOT_GGUF');
    const version = header.readUInt32LE(4);
    if (version !== 3) throw Error(`UNSUPPORTED_GGUF_VERSION:${version}`);
    const tensorCount = Number(header.readBigUInt64LE(8));
    const kvCount = Number(header.readBigUInt64LE(16));

    let offset = 24;
    const metadata = new Map();
    const readString = async () => {
      const length = Number((await this.#read(offset, 8)).readBigUInt64LE(0));
      offset += 8;
      const value = (await this.#read(offset, length)).toString('utf8');
      offset += length;
      return value;
    };
    const scalar = async (type) => {
      const sizes = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
      const readers = {
        0: (b) => b.readUInt8(0),
        1: (b) => b.readInt8(0),
        2: (b) => b.readUInt16LE(0),
        3: (b) => b.readInt16LE(0),
        4: (b) => b.readUInt32LE(0),
        5: (b) => b.readInt32LE(0),
        6: (b) => b.readFloatLE(0),
        7: (b) => b.readUInt8(0) !== 0,
        10: (b) => Number(b.readBigUInt64LE(0)),
        11: (b) => Number(b.readBigInt64LE(0)),
        12: (b) => b.readDoubleLE(0),
      };
      const size = sizes[type];
      if (!size || !readers[type]) throw Error(`UNSUPPORTED_GGUF_TYPE:${type}`);
      const value = readers[type](await this.#read(offset, size));
      offset += size;
      return value;
    };

    for (let index = 0; index < kvCount; index += 1) {
      const key = await readString();
      const type = (await this.#read(offset, 4)).readUInt32LE(0);
      offset += 4;
      if (type === 8) {
        metadata.set(key, await readString());
      } else if (type === 9) {
        const elementType = (await this.#read(offset, 4)).readUInt32LE(0);
        offset += 4;
        const count = Number((await this.#read(offset, 8)).readBigUInt64LE(0));
        offset += 8;
        const values = [];
        for (let i = 0; i < count; i += 1) {
          values.push(elementType === 8 ? await readString() : await scalar(elementType));
        }
        metadata.set(key, values);
      } else {
        metadata.set(key, await scalar(type));
      }
    }

    const tensors = new Map();
    for (let index = 0; index < tensorCount; index += 1) {
      const name = await readString();
      const dimensions = (await this.#read(offset, 4)).readUInt32LE(0);
      offset += 4;
      const shape = [];
      for (let d = 0; d < dimensions; d += 1) {
        shape.push(Number((await this.#read(offset, 8)).readBigUInt64LE(0)));
        offset += 8;
      }
      const type = (await this.#read(offset, 4)).readUInt32LE(0);
      offset += 4;
      const dataOffset = Number((await this.#read(offset, 8)).readBigUInt64LE(0));
      offset += 8;
      tensors.set(name, { name, shape, type, dataOffset });
    }

    const alignment = Number(metadata.get('general.alignment') ?? 32);
    this.#dataOffset = Math.ceil(offset / alignment) * alignment;
    this.#tensors = tensors;
    this.metadata = metadata;
  }

  tensors() {
    return this.#tensors;
  }

  /** Raw bytes for one tensor. Only F32 is supported by this reference. */
  async float32(name) {
    const tensor = this.#tensors.get(name);
    if (!tensor) throw Error(`MISSING_TENSOR:${name}`);
    if (tensor.type !== 0) throw Error(`UNSUPPORTED_DTYPE:${name}:${tensor.type}`);
    const count = tensor.shape.reduce((product, value) => product * value, 1);
    const buffer = await this.#read(this.#dataOffset + tensor.dataOffset, count * 4);
    const values = new Float64Array(count);
    for (let i = 0; i < count; i += 1) values[i] = buffer.readFloatLE(i * 4);
    return { shape: tensor.shape, values };
  }

  async close() {
    await this.#handle.close();
  }
}

/** RMS norm in Float64, matching the engine's final-norm path. */
export function rmsNorm(vector, weight, epsilon) {
  let sum = 0;
  for (let i = 0; i < vector.length; i += 1) sum += vector[i] * vector[i];
  const scale = 1 / Math.sqrt(sum / vector.length + epsilon);
  const out = new Float64Array(vector.length);
  for (let i = 0; i < vector.length; i += 1) out[i] = vector[i] * scale * (weight ? weight[i] : 1);
  return out;
}

/** Apply an optional logit soft-cap, as the engine does around the output head. */
export function applySoftcap(logits, softcap) {
  if (!softcap) return logits;
  const out = new Float64Array(logits.length);
  for (let i = 0; i < logits.length; i += 1) out[i] = Math.tanh(logits[i] / softcap) * softcap;
  return out;
}

/** Full-vocabulary softmax in Float64. */
export function softmax(logits) {
  let max = -Infinity;
  for (const value of logits) if (value > max) max = value;
  const exponents = new Float64Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i += 1) {
    const value = Math.exp(logits[i] - max);
    exponents[i] = value;
    sum += value;
  }
  for (let i = 0; i < logits.length; i += 1) exponents[i] /= sum;
  return exponents;
}

/**
 * Recompute one layer's lens readout from a captured residual.
 *
 * @param {{residual: Float64Array, normWeight: Float64Array, outputWeight: {shape:number[],values:Float64Array}, epsilon: number, softcap?: number, topK?: number}} input
 */
export function lensReadout({
  residual,
  normWeight,
  outputWeight,
  epsilon,
  softcap = 0,
  topK = 64,
}) {
  const normalized = rmsNorm(residual, normWeight, epsilon);
  const [width, vocab] = outputWeight.shape;
  if (width !== normalized.length) throw Error('DIMENSION_MISMATCH');
  const logits = new Float64Array(vocab);
  for (let token = 0; token < vocab; token += 1) {
    let sum = 0;
    const base = token * width;
    for (let i = 0; i < width; i += 1) sum += normalized[i] * outputWeight.values[base + i];
    logits[token] = sum;
  }
  const capped = applySoftcap(logits, softcap);
  const probabilities = softmax(capped);
  const order = Array.from({ length: vocab }, (_, i) => i)
    .sort((a, b) => capped[b] - capped[a] || a - b)
    .slice(0, topK);
  return {
    tokenIds: order,
    logits: Float64Array.from(order, (token) => capped[token]),
    probabilities: Float64Array.from(order, (token) => probabilities[token]),
  };
}

/** Matches |actual - reference| <= atol + rtol * |reference|. */
export function withinTolerance(actual, reference, atol = 1e-4, rtol = 1e-4) {
  if (!Number.isFinite(actual) || !Number.isFinite(reference)) return false;
  return Math.abs(actual - reference) <= atol + rtol * Math.abs(reference);
}

/** Stable digest of a golden dataset, so a stored reference cannot drift. */
export function goldenDigest(dataset) {
  return createHash('sha256').update(JSON.stringify(dataset)).digest('hex');
}
