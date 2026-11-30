import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { leaseDevelopmentPackage, DEVELOPMENT_FILES } from './workbench-development-package.mjs';

const hash = (text) => createHash('sha256').update(text).digest('hex');
async function fixture(run) {
  const directory = await mkdtemp(path.join(tmpdir(), 'modelkiln-package-test-'));
  try {
    for (const name of DEVELOPMENT_FILES) await writeFile(path.join(directory, name), name);
    const receipt = {
      schemaVersion: 1,
      realm: 'development-only',
      abi: 1,
      profile: 'cpu-foundation-v1',
      upstreamCommit: '4f31296a907d73f3409f720429bcf31111615d77',
      cpuOnly: true,
      sourceReceiptSha256: 'a'.repeat(64),
      files: DEVELOPMENT_FILES.map((name) => ({ path: name, sha256: hash(name) })),
    };
    let sealed = false,
      releases = 0;
    const native = {
      sealFiles() {
        sealed = true;
        return {};
      },
      releaseFiles() {
        releases++;
      },
    };
    const save = () =>
      writeFile(path.join(directory, 'build-receipt.json'), JSON.stringify(receipt));
    await save();
    await run({ directory, native, receipt, save, sealed: () => sealed, releases: () => releases });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
test('seals the complete development package and retains the lease until explicit release', () =>
  fixture(async (f) => {
    const lease = await leaseDevelopmentPackage(f.native, f.directory, 'a'.repeat(64));
    assert.equal(f.sealed(), true);
    assert.equal(f.releases(), 0);
    lease.release();
    lease.release();
    assert.equal(f.releases(), 1);
  }));
test('rejects tampered DLL bytes and releases verification handles', () =>
  fixture(async (f) => {
    await writeFile(path.join(f.directory, 'llama.dll'), 'different ABI');
    await assert.rejects(
      leaseDevelopmentPackage(f.native, f.directory, 'a'.repeat(64)),
      /INVALID_DEVELOPMENT_PACKAGE/u,
    );
    assert.equal(f.releases(), 1);
  }));
test('rejects wrong profile, source closure and incomplete file inventories', () =>
  fixture(async (f) => {
    for (const change of [
      () => {
        f.receipt.profile = 'production';
      },
      () => {
        f.receipt.profile = 'cpu-foundation-v1';
        f.receipt.sourceReceiptSha256 = 'b'.repeat(64);
      },
      () => {
        f.receipt.sourceReceiptSha256 = 'a'.repeat(64);
        f.receipt.files.pop();
      },
    ]) {
      change();
      await f.save();
      await assert.rejects(
        leaseDevelopmentPackage(f.native, f.directory, 'a'.repeat(64)),
        /INVALID_DEVELOPMENT_PACKAGE/u,
      );
    }
  }));
test('rejects undeclared files rather than allowing adjacent DLL substitution', () =>
  fixture(async (f) => {
    await writeFile(path.join(f.directory, 'other.dll'), 'surprise');
    await assert.rejects(
      leaseDevelopmentPackage(f.native, f.directory, 'a'.repeat(64)),
      /INVALID_DEVELOPMENT_PACKAGE/u,
    );
  }));
