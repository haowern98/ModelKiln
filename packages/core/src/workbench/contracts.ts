import { createHash } from 'node:crypto';
import path from 'node:path';
import { MAX_CONTROL_BYTES } from '../runtime/contracts.js';

/** Development CPU profile only; decoding data is not authority to launch a package. */
export const WORKBENCH_PROFILE = 'cpu-foundation-v1';
export const WORKBENCH_UPSTREAM = '4f31296a907d73f3409f720429bcf31111615d77';
/** The serialized byte cap is the only bound on a request or receipt: a
 *  document that fits is valid regardless of how many tensors it names. There
 *  is deliberately no tensor-count limit, because a model's tensor count is a
 *  property of the model, not of this protocol. */
export const WORKBENCH_LIMITS = Object.freeze({ controlBytes: MAX_CONTROL_BYTES });
/** Types a request or receipt may name. `F32` is included because unchanged
 *  tensors report it; it is not a conversion *target* in the worker, which
 *  rejects F32 as a recipe assignment. */
export const TARGET_TYPES = Object.freeze([
  'F32',
  'BF16',
  'F16',
  'Q8_0',
  'Q6_K',
  'Q5_K',
  'Q5_1',
  'Q5_0',
  'Q4_K',
  'Q4_1',
  'Q4_0',
  'Q3_K',
  'Q2_K',
] as const);
export type TargetType = (typeof TARGET_TYPES)[number];
export type ArtifactMode = 'ORIGINAL' | 'EXPORTED' | 'IN_MEMORY_RECIPE';
export interface TensorAssignment {
  readonly name: string;
  readonly type: TargetType;
}
export interface WorkbenchRequest {
  readonly schemaVersion: 1;
  readonly operationId: string;
  readonly mode: 'ORIGINAL' | 'IN_MEMORY_RECIPE';
  readonly modelPath: string;
  readonly sourceSha256: string;
  readonly recipe: Readonly<{ sha256: string; assignments: readonly TensorAssignment[] }> | null;
}
export interface TensorReceipt {
  readonly name: string;
  readonly sourceType: TargetType;
  readonly requestedType: TargetType;
  readonly effectiveType: TargetType;
  readonly verified: true;
}
export interface PreparedReceipt {
  readonly schemaVersion: 1;
  readonly event: 'prepared';
  readonly operationId: string;
  readonly mode: WorkbenchRequest['mode'];
  readonly sourceSha256: string;
  readonly recipeSha256: string | null;
  readonly backend: Readonly<{
    abi: 1;
    profile: typeof WORKBENCH_PROFILE;
    upstreamCommit: typeof WORKBENCH_UPSTREAM;
  }>;
  readonly tensors: readonly TensorReceipt[];
  readonly convertedTensors: number;
  readonly decodedTokens: 2;
  readonly finiteLogits: true;
  readonly sourceUnchanged: true;
  readonly temporaryGgufWritten: false;
  /** True only when the engine reported the Logit Lens graph path as supported. */
  readonly lensSupported: boolean;
  readonly lens: readonly LensReceiptLayer[];
}
/** Raw lens row from the worker; the typed lens port validates it further. */
export interface LensReceiptLayer {
  readonly layer: number;
  readonly tokenIds: readonly number[];
  readonly logits: readonly number[];
  readonly probabilities: readonly number[];
}
function fail(): never {
  throw new Error('INVALID_WORKBENCH_CONTROL');
}
function object(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(input, key))
  )
    fail();
  return input as Record<string, unknown>;
}
function digest(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) fail();
  return value;
}
function identifier(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value) ||
    ['__proto__', 'prototype', 'constructor'].includes(value)
  )
    fail();
  return value;
}
function name(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.-]{1,128}$/u.test(value)) fail();
  return value;
}
function quant(value: unknown): TargetType {
  if (typeof value !== 'string' || !(TARGET_TYPES as readonly string[]).includes(value)) fail();
  return value as TargetType;
}
function assignments(input: unknown): readonly TensorAssignment[] {
  if (!Array.isArray(input) || !input.length) fail();
  const seen = new Set<string>();
  const result = input.map((entry) => {
    const row = object(entry, ['name', 'type']);
    const n = name(row.name);
    if (seen.has(n)) fail();
    seen.add(n);
    return Object.freeze({ name: n, type: quant(row.type) });
  });
  return Object.freeze(result.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)));
}
export function recipeDigest(sourceSha256: string, targets: readonly TensorAssignment[]): string {
  return createHash('sha256')
    .update(
      JSON.stringify({ assignments: assignments(targets), sourceSha256: digest(sourceSha256) }),
    )
    .digest('hex');
}
export function decodeWorkbenchRequest(input: unknown): WorkbenchRequest {
  try {
    if (Buffer.byteLength(JSON.stringify(input)) > WORKBENCH_LIMITS.controlBytes) fail();
    const v = object(input, [
      'schemaVersion',
      'operationId',
      'mode',
      'modelPath',
      'sourceSha256',
      'recipe',
    ]);
    if (v.schemaVersion !== 1 || (v.mode !== 'ORIGINAL' && v.mode !== 'IN_MEMORY_RECIPE')) fail();
    if (
      typeof v.modelPath !== 'string' ||
      v.modelPath.length > 1024 ||
      !path.win32.isAbsolute(v.modelPath) ||
      !/^[A-Za-z]:[\\/].*\.gguf$/iu.test(v.modelPath) ||
      Array.from(v.modelPath).some((character) => character.charCodeAt(0) < 32) ||
      v.modelPath.slice(2).includes(':') ||
      v.modelPath.split(/[\\/]/u).some((part) => part === '.' || part === '..')
    )
      fail();
    const sourceSha256 = digest(v.sourceSha256);
    let recipe: WorkbenchRequest['recipe'] = null;
    if (v.mode === 'ORIGINAL') {
      if (v.recipe !== null) fail();
    } else {
      const r = object(v.recipe, ['sha256', 'assignments']);
      const targets = assignments(r.assignments);
      const sha256 = digest(r.sha256);
      if (sha256 !== recipeDigest(sourceSha256, targets)) fail();
      recipe = Object.freeze({ sha256, assignments: targets });
    }
    return Object.freeze({
      schemaVersion: 1,
      operationId: identifier(v.operationId),
      mode: v.mode,
      modelPath: v.modelPath,
      sourceSha256,
      recipe,
    });
  } catch {
    return fail();
  }
}
export function decodePreparedReceipt(
  input: unknown,
  request: WorkbenchRequest,
  expectedTensorCount: number,
): PreparedReceipt {
  try {
    if (Buffer.byteLength(JSON.stringify(input)) > WORKBENCH_LIMITS.controlBytes) fail();
    const v = object(input, [
      'schemaVersion',
      'event',
      'operationId',
      'mode',
      'sourceSha256',
      'recipeSha256',
      'backend',
      'tensors',
      'convertedTensors',
      'decodedTokens',
      'finiteLogits',
      'lensSupported',
      'lens',
      'sourceUnchanged',
      'temporaryGgufWritten',
    ]);
    if (
      v.schemaVersion !== 1 ||
      v.event !== 'prepared' ||
      v.operationId !== request.operationId ||
      v.mode !== request.mode ||
      v.sourceSha256 !== request.sourceSha256 ||
      v.recipeSha256 !== (request.recipe?.sha256 ?? null) ||
      v.decodedTokens !== 2 ||
      v.finiteLogits !== true ||
      v.sourceUnchanged !== true ||
      v.temporaryGgufWritten !== false ||
      typeof v.lensSupported !== 'boolean' ||
      !Array.isArray(v.lens) ||
      // A lens row is only meaningful when the engine says the path is supported.
      (v.lens.length > 0 && v.lensSupported !== true)
    )
      fail();
    // Lens rows are opaque payloads; the typed lens port validates their shape.
    for (const row of v.lens) {
      const layer = object(row, ['layer', 'tokenIds', 'logits', 'probabilities']);
      if (
        !Number.isInteger(layer.layer) ||
        !Array.isArray(layer.tokenIds) ||
        !Array.isArray(layer.logits) ||
        !Array.isArray(layer.probabilities)
      )
        fail();
    }
    const b = object(v.backend, ['abi', 'profile', 'upstreamCommit']);
    if (b.abi !== 1 || b.profile !== WORKBENCH_PROFILE || b.upstreamCommit !== WORKBENCH_UPSTREAM)
      fail();
    if (
      !Number.isSafeInteger(expectedTensorCount) ||
      expectedTensorCount < 1 ||
      !Array.isArray(v.tensors) ||
      v.tensors.length !== expectedTensorCount
    )
      fail();
    const seen = new Set<string>();
    const requested = new Map(request.recipe?.assignments.map((row) => [row.name, row.type]));
    let changed = 0;
    const tensors = v.tensors.map((inputRow) => {
      const r = object(inputRow, [
        'name',
        'sourceType',
        'requestedType',
        'effectiveType',
        'verified',
      ]);
      const n = name(r.name),
        sourceType = quant(r.sourceType),
        requestedType = quant(r.requestedType),
        effectiveType = quant(r.effectiveType);
      if (
        seen.has(n) ||
        r.verified !== true ||
        effectiveType !== requestedType ||
        requestedType !== (requested.get(n) ?? sourceType)
      )
        fail();
      seen.add(n);
      if (sourceType !== effectiveType) changed++;
      return Object.freeze({
        name: n,
        sourceType,
        requestedType,
        effectiveType,
        verified: true as const,
      });
    });
    if ([...requested.keys()].some((n) => !seen.has(n)) || v.convertedTensors !== changed) fail();
    return Object.freeze({
      schemaVersion: 1,
      event: 'prepared',
      operationId: request.operationId,
      mode: request.mode,
      sourceSha256: request.sourceSha256,
      recipeSha256: request.recipe?.sha256 ?? null,
      backend: Object.freeze({
        abi: 1,
        profile: WORKBENCH_PROFILE,
        upstreamCommit: WORKBENCH_UPSTREAM,
      }),
      tensors: Object.freeze(tensors),
      convertedTensors: changed,
      decodedTokens: 2,
      finiteLogits: true,
      sourceUnchanged: true,
      temporaryGgufWritten: false,
      lensSupported: v.lensSupported === true,
      lens: Object.freeze(
        (v.lens as readonly Record<string, unknown>[]).map((row) =>
          Object.freeze({
            layer: Number(row.layer),
            tokenIds: Object.freeze([...(row.tokenIds as number[])]),
            logits: Object.freeze([...(row.logits as number[])]),
            probabilities: Object.freeze([...(row.probabilities as number[])]),
          }),
        ),
      ),
    });
  } catch {
    throw new Error('INVALID_WORKBENCH_RECEIPT');
  }
}
