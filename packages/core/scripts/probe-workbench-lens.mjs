/**
 * Logit Lens acceptance: run the worker with lens capture enabled and compare
 * the result against the independent Float64 golden dataset.
 *
 * A case file names the model and the golden dataset:
 *   { "modelPath": "...gguf", "golden": "...golden.json" }
 *
 * The comparison is the acceptance criterion, so this refuses to pass when the
 * golden dataset carries no expected outputs.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { ownershipBinding } from '../out/hosts/windows-ownership.js';
import { withinTolerance } from './logit-lens-reference.mjs';

const ATOL_LOGITS = 1e-4;
const RTOL_LOGITS = 1e-4;
const ATOL_PROBS = 1e-6;
const RTOL_PROBS = 1e-4;

export async function lensAcceptance(casePath) {
  const root = path.resolve(
    path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1')),
    '../../..',
  );
  const directory = path.join(root, 'out/workbench-foundation/development-package');
  const spec = JSON.parse(await readFile(casePath, 'utf8'));
  const golden = JSON.parse(await readFile(spec.golden, 'utf8'));
  if (!golden.residualsCaptured || golden.layers.length === 0)
    return { passed: false, reason: 'GOLDEN_HAS_NO_EXPECTED_OUTPUTS' };
  if (golden.model !== path.basename(spec.modelPath))
    return { passed: false, reason: 'GOLDEN_MODEL_MISMATCH' };

  const modelSha = createHash('sha256')
    .update(await readFile(spec.modelPath))
    .digest('hex');
  if (modelSha !== golden.modelSha256) return { passed: false, reason: 'MODEL_HASH_MISMATCH' };

  const native = ownershipBinding();
  const operationId = randomUUID();
  const scratch = path.join(root, 'out/workbench-foundation/probe', `lens-${operationId}`);
  const { mkdir, writeFile, rm } = await import('node:fs/promises');
  await mkdir(scratch, { recursive: true });
  native.privateDirectory(scratch);
  const descriptor = path.join(scratch, 'request.json');
  await writeFile(
    descriptor,
    JSON.stringify({
      schemaVersion: 1,
      operationId,
      mode: 'ORIGINAL',
      modelPath: spec.modelPath,
      sourceSha256: modelSha,
      recipe: null,
      logitLens: true,
    }),
    { flag: 'wx' },
  );
  const descriptorLease = native.sealFiles([descriptor]);
  // The ownership binding requires Windows-style absolute paths.
  const modelLease = native.sealFiles([path.win32.normalize(spec.modelPath)]);
  const deployment = native.createDeployment();
  const child = native.launchConsole(
    deployment,
    path.join(directory, 'workbench_control.exe'),
    [path.join(directory, 'workbench_host.exe'), '--request', descriptor],
    scratch,
  );

  let buffer = '';
  let prepared;
  try {
    prepared = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('LENS_TIMEOUT')), 300_000);
      const poll = setInterval(() => {
        const state = native.observe(child);
        buffer += state.output;
        // Only complete lines are parseable; a trailing partial line stays buffered.
        const complete = buffer.split('\n');
        buffer = complete.pop() ?? '';
        const line = complete.find((value) => value.includes('"event":"prepared"'));
        if (line) {
          clearInterval(poll);
          clearTimeout(timer);
          resolve(JSON.parse(line.slice(10)));
        } else if (state.activeProcesses === 0 && state.exitCode !== -1) {
          clearInterval(poll);
          clearTimeout(timer);
          reject(Error('LENS_WORKER_EXITED'));
        }
      }, 50);
    });
  } finally {
    try {
      native.requestStop(child);
    } catch {
      /* already gone */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      native.forceStop(child);
    } catch {
      /* already gone */
    }
    try {
      native.release(child);
    } catch {
      /* already released */
    }
    native.releaseFiles(descriptorLease);
    native.releaseFiles(modelLease);
    native.closeDeployment(deployment);
    await rm(scratch, { recursive: true, force: true });
  }

  if (!prepared.lensSupported) return { passed: false, reason: 'LENS_UNSUPPORTED_BY_ENGINE' };
  if (!Array.isArray(prepared.lens) || prepared.lens.length === 0)
    return { passed: false, reason: 'NO_LENS_ROWS' };

  // Compare each golden layer against the worker's matching layer.
  //
  // Order is enforced only where the logit gap exceeds the combined error bound.
  // Where two candidates are numerically tied the engine is free to emit either
  // first, and which tied token lands in the final K slot is arbitrary: a
  // positional comparison would fail on ties the model treats as identical.
  let compared = 0;
  let ties = 0;
  let worstLogit = 0;
  let worstProb = 0;
  for (const expected of golden.layers) {
    const actual = prepared.lens.find((layer) => layer.layer === expected.layer);
    if (!actual) return { passed: false, reason: `LAYER_MISSING:${expected.layer}` };

    const goldByToken = new Map(expected.tokenIds.map((token, i) => [token, i]));
    const actualByToken = new Map(actual.tokenIds.map((token, i) => [token, i]));

    // Values must agree for every token both sides report.
    for (const [token, goldIndex] of goldByToken) {
      const actualIndex = actualByToken.get(token);
      if (actualIndex === undefined) continue;
      const logitError = Math.abs(actual.logits[actualIndex] - expected.logits[goldIndex]);
      const probError = Math.abs(
        actual.probabilities[actualIndex] - expected.probabilities[goldIndex],
      );
      worstLogit = Math.max(worstLogit, logitError);
      worstProb = Math.max(worstProb, probError);
      if (
        !withinTolerance(
          actual.logits[actualIndex],
          expected.logits[goldIndex],
          ATOL_LOGITS,
          RTOL_LOGITS,
        )
      )
        return {
          passed: false,
          reason: `LOGIT_TOLERANCE:${expected.layer}:${token}`,
          error: logitError,
        };
      if (
        !withinTolerance(
          actual.probabilities[actualIndex],
          expected.probabilities[goldIndex],
          ATOL_PROBS,
          RTOL_PROBS,
        )
      )
        return {
          passed: false,
          reason: `PROB_TOLERANCE:${expected.layer}:${token}`,
          error: probError,
        };
      compared += 1;
    }

    // Membership must agree. A token present in one set but not the other is
    // acceptable only when it sits inside the tied band at the K boundary.
    const boundary = expected.logits[expected.logits.length - 1];
    const band = ATOL_LOGITS + RTOL_LOGITS * Math.abs(boundary);
    for (const [token, goldIndex] of goldByToken) {
      if (actualByToken.has(token)) continue;
      // The golden token fell just outside K; it must be tied with the boundary.
      if (Math.abs(expected.logits[goldIndex] - boundary) > band)
        return { passed: false, reason: `TOKEN_MISSING:${expected.layer}:${token}` };
      ties += 1;
    }
    for (const token of actualByToken.keys()) {
      if (goldByToken.has(token)) continue;
      // The engine reported an extra token; it must be tied with the boundary too.
      const engineIndex = actualByToken.get(token);
      if (Math.abs(actual.logits[engineIndex] - boundary) > band)
        return { passed: false, reason: `TOKEN_EXTRA:${expected.layer}:${token}` };
      ties += 1;
    }

    // Where gaps clearly separate candidates, the order must match.
    for (let i = 1; i < expected.logits.length; i += 1) {
      const gap = expected.logits[i - 1] - expected.logits[i];
      if (gap <= band) continue;
      const higher = actualByToken.get(expected.tokenIds[i - 1]);
      const lower = actualByToken.get(expected.tokenIds[i]);
      if (higher === undefined || lower === undefined) continue;
      if (actual.logits[higher] < actual.logits[lower])
        return { passed: false, reason: `ORDER_MISMATCH:${expected.layer}:${i}` };
    }
  }

  return {
    passed: true,
    operationId,
    layers: prepared.lens.length,
    compared,
    ties,
    worstLogitError: worstLogit,
    worstProbabilityError: worstProb,
    modelSha256: modelSha,
    goldenDigest: golden.digest,
  };
}
