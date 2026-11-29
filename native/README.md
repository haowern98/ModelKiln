# Native CPU development foundation

This directory contains a bounded, CPU-only development worker for exercising the native inference path through the existing core owner. Its generated source copy, executables, packages, and qualification evidence stay under the ignored `out/` directory; they are not included in the application or `app.asar`.

## Prerequisites

- Windows x64 with Visual Studio C++ tools and MSVC 14.44.35207. The build uses CMake and CTest shipped with that Visual Studio installation.
- Node.js `>=24.21.0 <25` and pnpm `11.19.0`.
- A local llama.cpp archive matching the commit and archive SHA-256 in [`workbench-source/source-manifest.json`](workbench-source/source-manifest.json). Source preparation checks the digest before extraction.

## Prepare and build

From the repository root, prepare from the already available archive and build the standalone worker:

```powershell
node packages/core/scripts/prepare-workbench-source.mjs --archive <path-to-local-archive>
node packages/core/scripts/build-workbench.mjs
```

Preparation extracts a separate copy under `out/workbench-foundation-source`, applies the recorded optional-user-tensor correction, and records a source receipt. The build verifies that receipt and places runtime binaries and the development package under `out/workbench-foundation`.

The existing core native module and host TypeScript build commands remain available:

```powershell
pnpm --filter @modelloom/core build:native
pnpm --filter @modelloom/core build:hosts
```

Run the CTest contract test with the CTest binary from the same Visual Studio installation:

```powershell
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$ctest = Join-Path $vs 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/ctest.exe'
& $ctest --test-dir out/workbench-foundation --output-on-failure
```

## Probe and scope

Run the development qualification probe without arguments:

```powershell
node packages/core/scripts/probe-workbench.mjs
```

The probe uses a deterministic synthetic GGUF v3 Llama fixture with 11 F32 tensors, one block, embedding size 32, vocabulary size 259, and training context limit 128. It requests context 128 and decodes two fixed token IDs; the pinned engine aligns actual context/KV allocation to 256 cells, as recorded in the inference logs.

The synthetic fixture exists for fast CPU-only coverage of lifecycle, cancellation and the verification guards. It is not a model-size limit. The worker now opens ordinary GGUF files: any architecture the pinned engine supports, with no cap on file size, tensor count, metadata keys or tensor dimensions. Tensor data is streamed in 64 MiB chunks rather than buffered whole, so model size is bounded by available memory rather than by a hard limit. A file must still be GGUF v3, at least 24 bytes, and every source tensor must be present, uniquely named and covered by the recipe.

The control protocol has no tensor-count limit either. A request descriptor or prepared receipt is bounded only by its serialized size — 1 MiB on both sides — so a document that fits is valid however many tensors it names. Nothing in the protocol infers a model property from a count.

Verified against `Qwen3.5-2B-Q4_K_M.gguf` — 1.27 GB, 320 tensors, `qwen35` architecture — which opens, decodes, and converts Q4_K → Q3_K on request.

## Conversion rules

Conversions follow the rules ported from model-quant/PTSS: a supported target type, equal or smaller bits per weight, the same quant family (full precision converts anywhere, Q8_0 steps down, legacy stays legacy, K stays K, and other families are never targets), an eligible tensor name (`bias`, `norm`, `rope` and `scale` keep their original type), and a source type that can be decoded to F32. Rows are decoded to F32, re-quantized with `ggml_quantize_chunk` absent an importance matrix, and uploaded.

The receipt records the source, requested and effective type per tensor, the conversion count, and that the source file stayed unchanged. Conversion is in memory; no intermediate GGUF is written.

**This is not a quality qualification.** A verified receipt means the requested bytes landed and the engine holds the requested type. Conversions are lossy by design and no accuracy or perplexity measurement has been run.

## Verification and performance

Two guards run during load and throw rather than continue: the type the engine allocated must equal the requested type and match the source shape, and bytes read back from the backend must equal the source bytes. Both are covered by tests that assert the rejection, including an injected corrupted byte; the injection hook is compiled out of the production library.

On `Qwen3.5-2B-Q4_K_M.gguf` with a warm cache: hashing ~2.3 s (standard sequential SHA-256), loading ~5.4 s for 320 tensors, decoding ~0.2 s. Decoding is deferred to `decode()` so opening stays responsive, and progress is reported per percent while hashing and per tensor while loading.

Graceful stop depends on the host's console control handler being reachable. Windows makes a process ignore Ctrl+C if any ancestor called `SetConsoleCtrlHandler(NULL, TRUE)`, and that inherited flag survives `CREATE_NEW_CONSOLE`. The host therefore clears the inherited state before installing its own handler; without that, the owning private console's stop request is delivered to nobody and every stop degrades to the 5,000 ms forced kill. The probe covers this: `original`, `q8` and `f16` must exit 0 through the graceful path, and only the `ignore-stop` fixture — which deliberately swallows Ctrl+C — is allowed to be force-killed.

The crash and ignored-stop fixtures exercise lifecycle handling only; they do not run inference. The current evidence is CPU-only and does not establish actual Electron acceptance. Lenses, GGUF export, GPU backends, multimodal input and production activation remain unqualified. The development receipt and package do not grant production catalog or installation capability.
