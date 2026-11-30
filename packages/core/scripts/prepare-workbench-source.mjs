import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile, access, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const manifestFile = path.join(root, 'native/workbench-source/source-manifest.json');
const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
const args = process.argv.slice(2);
const verify = args.length === 1 && args[0] === '--verify';
if (!verify && (args.length !== 2 || args[0] !== '--archive'))
  throw Error('Usage: prepare-workbench-source.mjs --archive <pinned local archive> | --verify');
let archive;
if (!verify) {
  archive = path.resolve(args[1]);
  const sha = createHash('sha256');
  for await (const chunk of createReadStream(archive)) sha.update(chunk);
  if (sha.digest('hex') !== manifest.upstream.archiveSha256) throw Error('SOURCE_ARCHIVE_MISMATCH');
}
const destination = path.join(root, 'out/workbench-foundation-source');
const source = path.join(destination, manifest.upstream.archiveRoot);
const receiptPath = path.join(destination, 'source-receipt.json');
await mkdir(destination, { recursive: true });
let existing = false;
try {
  const stat = await lstat(source);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('SOURCE_LINK_UNSUPPORTED');
  existing = true;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (existing) {
  // Never bless an arbitrary pre-existing tree as the first pinned extraction.
  try {
    await access(receiptPath);
  } catch {
    throw Error('UNRECEIPTED_SOURCE_TREE');
  }
} else {
  if (verify) throw Error('PREPARE_PINNED_SOURCE_FIRST');
  // The complete archive digest is pinned before invoking the system extractor.
  execFileSync('tar', ['-xzf', archive, '-C', destination], { windowsHide: true, stdio: 'pipe' });
}
const loader = path.join(source, 'src/llama-model-loader.cpp');
const before =
  '        const int64_t tid = gguf_find_tensor(metadata, tn.str().c_str());\n        if (tid != -1) {';
const after =
  '        const int64_t tid = gguf_find_tensor(metadata, tn.str().c_str());\n        if (tid == -1 && (flags & TENSOR_NOT_REQUIRED)) {\n            return nullptr;\n        }\n        if (tid != -1) {';
const original = await readFile(loader, 'utf8');
if (original.split(before).length === 2 && !verify)
  await writeFile(loader, original.replace(before, after));
else if (original.split(after).length !== 2) throw Error('SOURCE_PATCH_CONTEXT_MISMATCH');
const entries = [];
async function record(relative = '') {
  for (const entry of await readdir(path.join(source, relative), { withFileTypes: true })) {
    const name = path.posix.join(relative, entry.name);
    const absolute = path.join(source, name);
    const stat = await lstat(absolute);
    if (stat.isSymbolicLink()) throw Error('SOURCE_LINK_UNSUPPORTED');
    if (stat.isDirectory()) await record(name);
    else if (stat.isFile())
      entries.push({
        path: name,
        sha256: createHash('sha256')
          .update(await readFile(absolute))
          .digest('hex'),
      });
  }
}
await record();
entries.sort((a, b) => a.path.localeCompare(b.path, 'en'));
const receipt = {
  schemaVersion: 1,
  upstream: manifest.upstream,
  patches: await Promise.all(
    manifest.patches.map(async (p) => ({
      path: p,
      sha256: createHash('sha256')
        .update(await readFile(path.join(root, 'native/workbench-source', p)))
        .digest('hex'),
    })),
  ),
  files: entries,
};
try {
  const previous = JSON.parse(await readFile(receiptPath, 'utf8'));
  if (JSON.stringify(previous) !== JSON.stringify(receipt)) throw Error('PREPARED_SOURCE_CHANGED');
} catch (error) {
  if (error.code !== 'ENOENT' || verify) throw error;
  await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify({ source, receipt: receiptPath, files: entries.length }));
