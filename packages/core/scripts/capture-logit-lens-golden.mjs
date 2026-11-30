/**
 * Build the `logit-lens-cpu-f32-v1` golden dataset.
 *
 * Residual inputs are read directly out of an ordinary F32 GGUF, so this step
 * depends on neither the Logit Lens patch nor the worker under test. The
 * expected outputs come from the Float64 reference in logit-lens-reference.mjs.
 *
 * Usage:
 *   node capture-logit-lens-golden.mjs --model <path.gguf> --out <file.json>
 *
 * Without an F32 model with a known-good residual capture, this records the
 * inputs it can derive (norm weight, output head identity, dimensions) and
 * refuses to fabricate residuals. A synthetic fixture may supply residuals
 * explicitly with --residuals <file.json>.
 */
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { GgufReader, lensReadout, goldenDigest, withinTolerance } from './logit-lens-reference.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const model = option('--model');
const output = option('--out');
const residualsFile = option('--residuals');
if (!model || !output) throw Error('Usage: --model <path.gguf> --out <file.json>');

const reader = await GgufReader.open(model);
try {
  const metadata = reader.metadata;
  const lengthKey = [...metadata.keys()].find((key) => key.endsWith('.embedding_length'));
  if (!lengthKey) throw Error('MISSING_EMBEDDING_LENGTH');
  const width = Number(metadata.get(lengthKey));
  const epsilonKey = [...metadata.keys()].find((key) =>
    key.endsWith('.attention.layer_norm_rms_epsilon'),
  );
  const epsilon = epsilonKey ? Number(metadata.get(epsilonKey)) : 1e-5;

  const norm = await reader.float32('output_norm.weight');
  const numbered = [...reader.tensors().keys()].filter((name) => /^blk\.\d+\./.test(name));
  const layers = new Set(numbered.map((name) => Number(/^blk\.(\d+)\./.exec(name)[1]))).size;

  // The output head may be tied to the token embedding.
  const headName = reader.tensors().has('output.weight') ? 'output.weight' : 'token_embd.weight';
  const head = await reader.float32(headName);

  if (norm.values.length !== width) throw Error('NORM_DIMENSION_MISMATCH');
  if (head.shape[0] !== width) throw Error('HEAD_DIMENSION_MISMATCH');

  // Corresponding residuals are required to produce expected outputs. They are
  // read from an explicit capture file; this tool never invents them.
  let residuals = null;
  if (residualsFile) {
    const capture = JSON.parse(await readFile(residualsFile, 'utf8'));
    if (
      capture.sourceSha256 !==
      createHash('sha256')
        .update(await readFile(model))
        .digest('hex')
    )
      throw Error('RESIDUAL_SOURCE_MISMATCH');
    residuals = capture;
  }

  const layersOut = [];
  if (residuals) {
    for (const entry of residuals.layers) {
      const residual = Float64Array.from(entry.residual);
      const readout = lensReadout({
        residual,
        normWeight: norm.values,
        outputWeight: head,
        epsilon,
        softcap: entry.softcap ?? 0,
      });
      layersOut.push({
        layer: entry.layer,
        token: entry.token,
        tokenIds: readout.tokenIds,
        logits: Array.from(readout.logits),
        probabilities: Array.from(readout.probabilities),
      });
    }
  }

  const dataset = {
    schemaVersion: 1,
    name: 'logit-lens-cpu-f32-v1',
    profile: 'cpu-f32',
    model: path.basename(model),
    modelSha256: createHash('sha256')
      .update(await readFile(model))
      .digest('hex'),
    dimensions: { embedding: width, vocabulary: head.shape[1], layers },
    epsilon,
    outputHead: headName,
    softcap: residuals?.softcap ?? 0,
    residualsCaptured: residuals !== null,
    layers: layersOut,
    note: residuals
      ? 'Expected outputs computed in Float64 from captured residuals.'
      : 'Residual capture absent: dimensions and head identity recorded only, no expected outputs derived.',
  };
  dataset.digest = goldenDigest({ ...dataset, digest: undefined });

  await writeFile(output, `${JSON.stringify(dataset, null, 2)}\n`, { flag: 'wx' });
  console.log(
    JSON.stringify({
      out: output,
      digest: dataset.digest,
      layers: layersOut.length,
      residualsCaptured: dataset.residualsCaptured,
    }),
  );
} finally {
  await reader.close();
}

export { withinTolerance };
