import { readFile, lstat, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

// Explicitly a local development receipt, never an InstalledPackage capability.
export const DEVELOPMENT_FILES = Object.freeze([
  'ggml-base.dll',
  'ggml-cpu.dll',
  'ggml.dll',
  'llama.dll',
  'workbench_control.exe',
  'workbench_host.exe',
]);
export async function leaseDevelopmentPackage(native, directory, sourceReceiptSha256) {
  let sealed;
  try {
    const names = [...DEVELOPMENT_FILES, 'build-receipt.json'].sort();
    const actual = (await readdir(directory)).sort();
    if (JSON.stringify(actual) !== JSON.stringify(names)) throw Error();
    const files = names.map((name) => path.join(directory, name));
    for (const file of files) {
      const stat = await lstat(file);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.nlink !== 1 ||
        stat.size > 256 * 1024 * 1024
      )
        throw Error();
    }
    sealed = native.sealFiles(files);
    if ((await lstat(path.join(directory, 'build-receipt.json'))).size > 65536) throw Error();
    const receipt = JSON.parse(await readFile(path.join(directory, 'build-receipt.json'), 'utf8'));
    if (
      receipt.schemaVersion !== 1 ||
      receipt.realm !== 'development-only' ||
      receipt.abi !== 1 ||
      receipt.profile !== 'cpu-foundation-v1' ||
      receipt.upstreamCommit !== '4f31296a907d73f3409f720429bcf31111615d77' ||
      receipt.cpuOnly !== true ||
      receipt.sourceReceiptSha256 !== sourceReceiptSha256 ||
      !Array.isArray(receipt.files) ||
      receipt.files.length !== DEVELOPMENT_FILES.length
    )
      throw Error();
    const seen = new Set();
    for (const row of receipt.files) {
      if (
        !row ||
        typeof row !== 'object' ||
        Object.keys(row).length !== 2 ||
        !DEVELOPMENT_FILES.includes(row.path) ||
        seen.has(row.path) ||
        typeof row.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(row.sha256)
      )
        throw Error();
      seen.add(row.path);
      const bytes = await readFile(path.join(directory, row.path));
      if (createHash('sha256').update(bytes).digest('hex') !== row.sha256) throw Error();
    }
    let released = false;
    return {
      receipt,
      release() {
        if (!released) {
          native.releaseFiles(sealed);
          released = true;
        }
      },
    };
  } catch {
    if (sealed) native.releaseFiles(sealed);
    throw Error('INVALID_DEVELOPMENT_PACKAGE');
  }
}
