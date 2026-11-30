import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../../../', import.meta.url));
async function fixture(run) {
  const temporary = await mkdtemp(path.join(tmpdir(), 'modelkiln-source-test-'));
  try {
    await mkdir(path.join(temporary, 'packages/core/scripts'), { recursive: true });
    await mkdir(path.join(temporary, 'native/workbench-source'), { recursive: true });
    await copyFile(
      fileURLToPath(import.meta.url).replace(/\.test\.mjs$/u, '.mjs'),
      path.join(temporary, 'packages/core/scripts/prepare-workbench-source.mjs'),
    );
    await copyFile(
      path.join(root, 'native/workbench-source/source-manifest.json'),
      path.join(temporary, 'native/workbench-source/source-manifest.json'),
    );
    const source = path.join(
      temporary,
      'out/workbench-foundation-source/llama.cpp-4f31296a907d73f3409f720429bcf31111615d77',
    );
    await run({
      temporary,
      source,
      invoke: () =>
        spawnSync(
          process.execPath,
          [path.join(temporary, 'packages/core/scripts/prepare-workbench-source.mjs'), '--verify'],
          { encoding: 'utf8', windowsHide: true },
        ),
    });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
test('refuses to bless a pre-existing tree without an extraction receipt', () =>
  fixture(async (f) => {
    await mkdir(f.source, { recursive: true });
    await writeFile(path.join(f.source, 'CMakeLists.txt'), 'unrelated source');
    const result = f.invoke();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /UNRECEIPTED_SOURCE_TREE/u);
  }));
test(
  'rejects a source-root junction before reading or modifying its contents',
  { skip: process.platform !== 'win32' },
  () =>
    fixture(async (f) => {
      const external = path.join(f.temporary, 'other-source');
      await mkdir(external);
      await mkdir(path.dirname(f.source), { recursive: true });
      await symlink(external, f.source, 'junction');
      const result = f.invoke();
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /SOURCE_LINK_UNSUPPORTED/u);
    }),
);
