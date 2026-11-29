# C++ workbench foundation: development slice

**Recorded:** 2026-11-29  
**Revised:** 2026-11-29 — closed synthetic profile removed; real-model loading and conversion rules added.  
**Authorization:** The user explicitly said “proceed” after the C++ backend foundation scope (source pinning, external worker, original/in-memory loading, cancellation and failure handling). The user ruled out a Tauri application and a new Rust host/toolchain.  
**Status:** The CPU development foundation is implemented. Real quantized models load and convert in memory. Production activation, GPU, export and lens qualification remain separate gates. See the [qualification receipt](../../../research/MODELKILN-NATIVE-QUALIFICATION-2026-11-29.json) and [development commands](../../../../native/README.md).

## Implementation selection

Use the existing Electron/React/TypeScript application and core ownership. Implement a standalone C++ worker (candidate A) in a separate development runtime directory. Use ModelLoom's existing `EngineAdapter`, `RuntimeSupervisor`, Windows kill-on-close ownership binding, console-control helper and diagnostic sink. No application screen, renderer bridge, normal runtime installation, signing policy or production catalog changes belong to this slice.

The source base is `ggml-org/llama.cpp` commit `4f31296a907d73f3409f720429bcf31111615d77`. The source archive SHA-256 is `acbc1be00cc17559164f635af6d69df4798b64c2f6504fc90da58cf4f3b80f3b`. Extract a separate copy into ignored ModelKiln build output; the original ModelLoom and PTSS sources remain read-only. Apply only the missing-optional-user-tensor correction to this copy. Use the current pointer-returning `gguf_get_tensor_ne(ctx, tensor_id)` API. Do not apply the old scalar-returning symbol patch or link old DLLs against new headers.

Retain the recovered Logit/Jacobian patch provenance in the source manifest, but do not advertise or enable either capability in this first worker. Their graph changes, assets, numerical reference and retention requirements need later qualification.

## Development operation contract

The first worker prepares one original or immutable recipe-backed model and decodes two fixed token IDs. It retains that prepared context until the existing owner stops it. It is not a second chat store or a replacement API server.

- The trusted core owner writes a private request descriptor, seals its file and source model against mutation, and supplies its absolute path through allowlisted argv. This internal descriptor is not a renderer API and grants no package/path authority.
- Version 1 requests contain an operation identity, original/recipe mode, source path/hash and optional source-bound recipe snapshot. Unsupported fields, types, duplicate tensor assignments and identity mismatches fail explicitly.
- Native results carry actual per-tensor source/requested/effective types and conversion counts, source/recipe hashes, native ABI/profile/source identity and decode outcome. No source/model paths or prompt/response text enter normal diagnostics.
- Output is bounded, operation-correlated structured records. Existing native diagnostics handle engine stderr. Existing private-console control requests graceful cancellation; confirmed owned exit is required before release or replacement.
- The inherited lifecycle deadlines remain 180,000 ms startup, 5,000 ms graceful stop and 2,000 ms forced-exit confirmation. No automatic retry/replay.

## Accepted model scope

**Superseded 2026-11-29.** An earlier revision restricted the worker to a closed synthetic profile: a generated 80 KB Llama fixture, files under 1 MiB, at most 64 tensors, a fixed metadata allowlist, `general.architecture == "llama"` and vocabulary under 1024. Those limits existed only to keep the fixture small and were never a property of the loader. They are removed; the worker now opens ordinary model files.

Current acceptance is:

- Any GGUF v3 whose architecture the pinned engine supports — 232 architectures in `src/llama-arch.cpp`, including `llama`, `qwen35`, `gemma3`, `deepseek2`, `nemotron_h`, `mamba` and `gpt-oss`.
- No cap on file size, tensor count, metadata key count or tensor dimensions. Model size is bounded by available memory; the loader streams tensor data in 64 MiB chunks rather than mapping or buffering the whole file.
- The control protocol is bounded by serialized size alone — 1 MiB for a request descriptor and 1 MiB for a prepared receipt. There is no tensor-count or assignment-count limit; a document that fits within the byte cap is valid.
- A minimum file size of 24 bytes, and structural checks that every source tensor is present, uniquely named, and covered by the recipe with no extras.
- Source tensors may be any type the engine can decode to F32. Requested target types are limited to the twelve in the conversion rules below.

Verified against `Qwen3.5-2B-Q4_K_M.gguf` (1.27 GB, 320 tensors, `qwen35`): opens, decodes, and converts Q4_K → Q3_K on request. Synthetic-fixture cases remain in the test suite as fast CPU-only coverage of lifecycle, cancellation and the verification guards.

## Conversion rules

Ported unchanged from model-quant/PTSS and applied before any tensor is read:

1. **Supported targets** — BF16, F16, Q8_0, Q6_K, Q5_K, Q5_1, Q5_0, Q4_K, Q4_1, Q4_0, Q3_K, Q2_K.
2. **Equal or smaller** — a conversion may never increase bits per weight.
3. **Quant family** — full precision converts to anything; Q8_0 steps down to Q8/legacy/K; legacy converts only within legacy; K converts only within K; every other type (IQ*, TQ*, MXFP4, NVFP4) is never a target.
4. **Tensor eligibility** — names containing `bias`, `norm`, `rope` or `scale` keep their original type.
5. **Decodable source** — the source type must expose a `to_float` decoder.

Each row is decoded to F32, re-quantized with `ggml_quantize_chunk` without an importance matrix, and uploaded. This matches PTSS byte for byte. Absence of an imatrix means conversions will generally lose more quality than a tuned `llama-quantize` run.

Conversion is lossy by design. A verified receipt means the requested bytes landed and the engine holds the requested type; it is **not** a claim that the model is numerically equivalent to its source. No quality measurement has been run.

## Verification

Two guards run during load and both throw rather than continue:

- **Loaded type and shape** — the type the engine allocated must equal the requested type, and its dimensions must match the source. This is the "only the selected tensors changed" check.
- **Uploaded bytes** — data read back from the backend must equal the source bytes (or the quantized rows, for conversions).

Both guards are proven to reject bad input, not merely to pass: the test suite feeds a wrong type, a wrong shape and a corrupted byte, and asserts the throw. Fault injection is compiled out of the production library (`MODELKILN_TESTING` only).

## Performance

Measured on `Qwen3.5-2B-Q4_K_M.gguf`, warm cache:

- Hashing ~2.3 s. A standard, sequential whole-file SHA-256, chosen because source identity is compared against the hash the core derives from the same file. Any other construction — chunked, salted, per-thread — produces a different digest and causes valid models to be rejected as `SOURCE_CHANGED`. SHA-256 cannot be parallelised across a file, so the ~1.5 s that concurrent chunking saved is not recoverable without breaking compatibility.
- Loading ~5.4 s for 320 tensors. llama.cpp invokes the upload callback from its own serial loop, so this cannot be parallelised without forking the engine.
- Decoding ~0.2 s, deferred to `PreparedModel::decode()` so opening a model stays responsive.
- Progress is reported per percent while hashing and per tensor while loading, so a caller can render determinate progress.

Graceful stop measures ~30–180 ms end to end. It depends on the host's console control handler being reachable: Windows makes a process ignore Ctrl+C if any ancestor called `SetConsoleCtrlHandler(NULL, TRUE)`, and that inherited flag survives `CREATE_NEW_CONSOLE`. The host clears the inherited state before installing its own handler. Without that step the owning private console's stop request reaches nobody and every stop silently degrades to the 5,000 ms forced kill — which still reports a stopped phase, so only the exit code distinguishes the two. The probe now asserts exit 0 for the graceful cases and permits exit 1 only for the fixture that deliberately swallows Ctrl+C.

The build disables CUDA, Vulkan, RPC, backend discovery and OpenMP. The proof neither touches mining nor uses existing real models or GPU sessions. Tests distinguish ordinary native failure, expected stop/cancellation, forced cleanup, stale output and uncertain ownership. A headless core test does not prove that the actual Electron application has passed desktop crash acceptance.

## Package and remaining gates

Generated executables/DLLs and development evidence stay in ignored build output, outside the app installation and `app.asar`. A local build receipt binds exact source/patch inputs and file hashes for explicit development tests only. It never becomes a production verifier capability. Existing signed-package/catalog verification must approve any future production installation; do not add a wildcard allowlist or reinterpret a fixture as an installed trusted runtime.

The final managed ModelKiln profile path, production package publication, production process/IPC exposure, supported device matrix, live Chat/API integration, lens resource/retention defaults and distributed-quality protocol are not settled by this work. No publication is authorized.

Still unqualified: GPU backends, multimodal/projector input, GGUF export, numerical quality of any conversion, Logit Lens and Jacobian Lens.
