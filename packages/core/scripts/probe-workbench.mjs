import { readFile, writeFile, mkdir, readdir, rm, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createWorkbenchAdapter } from '../out/workbench/backend.js';
import { decodeWorkbenchRequest, recipeDigest } from '../out/workbench/contracts.js';
import { RuntimeSupervisor } from '../out/runtime/supervisor.js';
import { LIFECYCLE_POLICY } from '../out/runtime/contracts.js';
import { ownershipBinding } from '../out/hosts/windows-ownership.js';
import { inspectGGUF } from '../out/runtime/gguf.js';
import { leaseDevelopmentPackage } from './workbench-development-package.mjs';

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('WINDOWS_X64_DEVELOPMENT_PROBE_ONLY');
// Optional `--case <file>` selects a lens case instead of the fixed lifecycle set.
const caseIndex = process.argv.indexOf('--case');
const lensCase = caseIndex >= 0 ? process.argv[caseIndex + 1] : undefined;
if (process.argv.length !== (lensCase ? 4 : 2) || (caseIndex >= 0 && !lensCase))
  throw Error('WINDOWS_X64_DEVELOPMENT_PROBE_ONLY');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = path.join(root, 'out/workbench-foundation');
const directory = path.join(output, 'development-package');
const model = path.join(output, 'fixtures/tiny.gguf');
const digest = async (file) =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex');
const sourceReceiptSha256 = await digest(
  path.join(root, 'out/workbench-foundation-source/source-receipt.json'),
);
const native = ownershipBinding();
const evidence = [];

async function run(kind) {
  const operationId = randomUUID();
  const scratch = path.join(output, 'probe', operationId);
  await mkdir(scratch, { recursive: true });
  native.privateDirectory(scratch);
  const packageLease = await leaseDevelopmentPackage(native, directory, sourceReceiptSha256);
  let sourceLease,
    descriptorLease,
    fixtureLease,
    host,
    supervisor,
    primary,
    released = false;
  const logs = [];
  const release = async () => {
    if (released) return;
    if (descriptorLease) {
      native.releaseFiles(descriptorLease);
      descriptorLease = undefined;
    }
    if (sourceLease) {
      native.releaseFiles(sourceLease);
      sourceLease = undefined;
    }
    if (fixtureLease) {
      native.releaseFiles(fixtureLease);
      fixtureLease = undefined;
    }
    packageLease.release();
    await rm(path.join(scratch, 'request.json'), { force: true });
    released = true;
  };
  try {
    if ((await lstat(model)).size > 1024 * 1024) throw Error('SYNTHETIC_FIXTURE_ONLY');
    sourceLease = native.sealFiles([model]);
    const info = await inspectGGUF(model);
    if (
      info.architecture !== 'llama' ||
      info.tensors !== 11 ||
      info.blockCount !== 1 ||
      info.embeddingLength !== 32 ||
      info.contextLimit !== 128
    )
      throw Error('SYNTHETIC_FIXTURE_ONLY');
    const mode = kind === 'q8' || kind === 'f16' ? 'IN_MEMORY_RECIPE' : 'ORIGINAL';
    const assignments = [{ name: 'blk.0.attn_q.weight', type: kind === 'f16' ? 'F16' : 'Q8_0' }];
    const request = decodeWorkbenchRequest({
      schemaVersion: 1,
      operationId,
      mode,
      modelPath: model,
      sourceSha256: info.sha256,
      recipe:
        mode === 'ORIGINAL'
          ? null
          : { sha256: recipeDigest(info.sha256, assignments), assignments },
    });
    const fault = kind === 'crash' || kind === 'ignore-stop';
    const executable = fault
      ? path.join(output, 'runtime/workbench_lifecycle_fixture.exe')
      : path.join(directory, 'workbench_host.exe');
    if (fault) fixtureLease = native.sealFiles([executable]);
    const descriptor = path.join(scratch, 'request.json');
    await writeFile(
      descriptor,
      JSON.stringify(fault ? { operationId, fixtureScenario: kind } : request),
      { flag: 'wx' },
    );
    descriptorLease = native.sealFiles([descriptor]);
    const selection = {
      deploymentId: randomUUID(),
      sessionId: randomUUID(),
      operationId,
      packageId: 'development-workbench',
      modelId: 'synthetic-tiny',
    };
    let stop;
    host = createWorkbenchAdapter({
      native,
      acquire: async (selected) => {
        assert.deepEqual(selected, selection);
        return {
          request,
          expectedTensorCount: info.tensors,
          executable,
          helper: path.join(directory, 'workbench_control.exe'),
          descriptor,
          temporaryDirectory: scratch,
          release,
        };
      },
      log: (_source, message) => {
        logs.push(message);
        if (kind === 'ignore-stop' && message.includes('workbench.progress') && !stop)
          stop = supervisor.stop();
      },
    });
    supervisor = new RuntimeSupervisor(selection.deploymentId, host.adapter, LIFECYCLE_POLICY);
    const started = await supervisor.load(selection);
    let receipt;
    if (!fault) {
      assert.equal(started.phase, 'ready');
      receipt = host.prepared(selection);
      assert.equal(receipt.tensors.length, 11);
      assert.equal(receipt.convertedTensors, mode === 'ORIGINAL' ? 0 : 1);
      assert.ok(receipt.tensors.every((row) => row.sourceType === 'F32'));
      if (mode !== 'ORIGINAL')
        assert.equal(
          receipt.tensors.find((row) => row.name === assignments[0].name).effectiveType,
          assignments[0].type,
        );
      assert.equal((await supervisor.stop()).phase, 'stopped');
    } else if (kind === 'ignore-stop') {
      assert.ok(stop);
      assert.equal((await stop).phase, 'stopped');
    } else assert.equal(started.phase, 'failed');
    await host.close();
    host = undefined;
    assert.equal(released, true);
    assert.equal(await digest(model), info.sha256);
    assert.ok(!(await readdir(scratch)).some((file) => file.toLowerCase().endsWith('.gguf')));
    assert.ok(logs.some((line) => line.includes('native.exit')));
    if (kind === 'crash')
      assert.ok(
        logs.some((line) => line.includes('hex=0xc0000005') && line.includes('stopping=false')),
      );
    if (!fault) assert.ok(logs.some((line) => line.includes('native.exit code=0')));
    if (kind === 'ignore-stop')
      assert.ok(
        logs.some((line) => line.includes('native.exit code=1') && line.includes('stopping=true')),
      );
    assert.ok(logs.every((line) => !line.includes(model) && !line.includes(descriptor)));
    evidence.push({
      case: kind,
      fixtureClass: fault ? 'native-lifecycle-only' : 'native-inference',
      sourceSha256: info.sha256,
      executableSha256: await digest(executable),
      phase: supervisor.snapshot().phase,
      receipt,
      logs,
      sourceUnchanged: true,
      temporaryGgufObserved: false,
      sealedHandlesReleasedAfterJobExit: released,
    });
  } catch (error) {
    primary = error;
    try {
      await writeFile(
        path.join(scratch, 'failure.json'),
        JSON.stringify({ case: kind, error: String(error), logs }, null, 2),
      );
    } catch {
      /* Evidence writes cannot bypass owned cleanup. */
    }
  }
  // An unconfirmed owned job deliberately retains its file leases and fails this probe.
  try {
    if (host) await host.close();
    else await release();
  } catch (cleanup) {
    throw new AggregateError(primary ? [primary, cleanup] : [cleanup], 'PROBE_AND_CLEANUP_FAILED', {
      cause: cleanup,
    });
  }
  if (primary) throw primary;
}
if (lensCase) {
  // Lens qualification runs against the supplied case file and compares the
  // worker's readout to the independent Float64 reference in the golden dataset.
  const spec = JSON.parse(await readFile(lensCase, 'utf8'));
  const isJacobian = typeof spec.assetPath === 'string';
  const module = isJacobian
    ? await import('./probe-workbench-jacobian.mjs')
    : await import('./probe-workbench-lens.mjs');
  const result = isJacobian
    ? await module.jacobianAcceptance(lensCase)
    : await module.lensAcceptance(lensCase);
  console.log(JSON.stringify(result));
  process.exit(result.passed ? 0 : 1);
}
for (const kind of ['original', 'q8', 'f16', 'crash', 'ignore-stop']) await run(kind);
await writeFile(
  path.join(output, 'qualification.json'),
  JSON.stringify(
    {
      schemaVersion: 1,
      realm: 'development-only',
      platform: process.platform,
      architecture: process.arch,
      node: process.version,
      sourceReceiptSha256,
      cpuOnly: true,
      actualElectronAcceptance: false,
      productionApproved: false,
      evidence,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  JSON.stringify({
    passed: evidence.map((row) => row.case),
    evidence: path.join(output, 'qualification.json'),
    actualElectronAcceptance: false,
    productionApproved: false,
  }),
);
