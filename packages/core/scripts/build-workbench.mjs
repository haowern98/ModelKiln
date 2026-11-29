import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  copyFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('WORKBENCH_BUILD_REQUIRES_WINDOWS_X64');
const root = fileURLToPath(new URL('../../../', import.meta.url));
// Rehash the complete prepared source before every compilation; an old receipt is insufficient.
execFileSync(
  process.execPath,
  [path.join(root, 'packages/core/scripts/prepare-workbench-source.mjs'), '--verify'],
  { windowsHide: true, stdio: 'inherit' },
);
const output = path.join(root, 'out/workbench-foundation');
const source = path.join(
  root,
  'out/workbench-foundation-source/llama.cpp-4f31296a907d73f3409f720429bcf31111615d77',
);
if (!existsSync(path.join(source, 'CMakeLists.txt'))) throw Error('PREPARE_PINNED_SOURCE_FIRST');
const vswhere = path.join(
  process.env['ProgramFiles(x86)'] ?? '',
  'Microsoft Visual Studio/Installer/vswhere.exe',
);
const installation = execFileSync(
  vswhere,
  [
    '-latest',
    '-products',
    '*',
    '-requires',
    'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    '-property',
    'installationPath',
  ],
  { encoding: 'utf8', windowsHide: true },
).trim();
const setup = path.join(installation, 'VC/Auxiliary/Build/vcvars64.bat');
const cmake = path.join(
  installation,
  'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe',
);
const compiler = path.join(installation, 'VC/Tools/MSVC/14.44.35207/bin/Hostx64/x64/cl.exe');
for (const file of [setup, cmake, compiler])
  if (!existsSync(file)) throw Error('MISSING_PINNED_COMPILER_TOOL');
mkdirSync(output, { recursive: true });
const setupScript = path.join(output, 'compiler-environment.cmd');
writeFileSync(
  setupScript,
  `@echo off\r\ncall "${setup}" >nul\r\nif errorlevel 1 exit /b 1\r\nset\r\n`,
);
const text = execFileSync('cmd.exe', ['/d', '/c', setupScript], {
  encoding: 'utf8',
  windowsHide: true,
});
const env = {};
for (const line of text.split(/\r?\n/u)) {
  const equals = line.indexOf('=');
  if (equals > 0) env[line.slice(0, equals)] = line.slice(equals + 1);
}
// An archive has no Git metadata. Do not let upstream version discovery report
// ModelKiln's enclosing checkout commit as the engine's source revision.
env.GIT_CEILING_DIRECTORIES = path.join(root, 'out/workbench-foundation-source');
const run = (args) =>
  execFileSync(cmake, args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
run([
  '-S',
  'native/workbench-runtime',
  '-B',
  output,
  '-G',
  'NMake Makefiles',
  '-DCMAKE_BUILD_TYPE=Release',
  `-DWORKBENCH_LLAMA_SOURCE=${source}`,
  `-DCMAKE_C_COMPILER=${compiler}`,
  `-DCMAKE_CXX_COMPILER=${compiler}`,
]);
run(['--build', output, '--parallel', '2']);
const runtime = path.join(output, 'runtime');
const files = readdirSync(runtime)
  .filter((name) => /\.(?:exe|dll)$/iu.test(name))
  .sort();
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const packageDirectory = path.join(output, 'development-package');
mkdirSync(packageDirectory, { recursive: true });
// Contract-test executables are deliberately excluded from the launchable worker package.
const packaged = files.filter(
  (name) => name.endsWith('.dll') || ['workbench_host.exe', 'workbench_control.exe'].includes(name),
);
for (const name of readdirSync(packageDirectory))
  if (![...packaged, 'build-receipt.json'].includes(name))
    throw Error('UNEXPECTED_DEVELOPMENT_PACKAGE_FILE');
for (const name of packaged)
  copyFileSync(path.join(runtime, name), path.join(packageDirectory, name));
writeFileSync(
  path.join(packageDirectory, 'build-receipt.json'),
  JSON.stringify(
    {
      schemaVersion: 1,
      realm: 'development-only',
      abi: 1,
      profile: 'cpu-foundation-v1',
      upstreamCommit: '4f31296a907d73f3409f720429bcf31111615d77',
      sourceReceiptSha256: digest(
        path.join(root, 'out/workbench-foundation-source/source-receipt.json'),
      ),
      compiler: 'MSVC-14.44.35207',
      compilerSha256: digest(compiler),
      cpuOnly: true,
      buildInputs: [
        'native/workbench-source/source-manifest.json',
        'native/workbench-runtime/CMakeLists.txt',
        'native/workbench-runtime/include/workbench_runtime.h',
        'native/workbench-runtime/src/workbench_runtime.cpp',
        'native/workbench-host/CMakeLists.txt',
        'native/workbench-host/src/main.cpp',
        'packages/core/native/runtime-control.cc',
        'packages/core/scripts/build-workbench.mjs',
      ].map((file) => ({ path: file, sha256: digest(path.join(root, file)) })),
      files: packaged.map((name) => ({
        path: name,
        sha256: digest(path.join(packageDirectory, name)),
      })),
    },
    null,
    2,
  ) + '\n',
);
console.log(
  JSON.stringify({
    runtime,
    developmentPackage: packageDirectory,
    files: packaged.length,
    productionApproved: false,
  }),
);
