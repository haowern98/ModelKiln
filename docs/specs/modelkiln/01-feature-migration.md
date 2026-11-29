# Feature migration and source accounting

**Status:** Approved specification v1.1  
**Approved:** 2026-11-28  
**Updated:** 2026-11-28 — account for in-memory recipe loading and isolated external runtime packages.  
**Implementation:** Not started.

**Prepared addendum:** 2026-11-29 — native-source recovery and proposed Jacobian Lens/backend preparation; approved base preserved.

## Preservation and scope

The [governing rules](00-product-and-spec-index.md#governing-preservation-rules) apply throughout the migration. Keep existing ModelLoom screens, layouts, colours, headers, typography, sizing, services, and workflows. Apply the new layout/header to new screens and side-tab surfaces only; existing screens receive minimal integration actions.

Port all source capabilities into ModelLoom's foundation. Preserve functional coverage without replacing its host or duplicating its authoritative services.

## Source baselines

| Source | Initial reference |
| --- | --- |
| ModelLoom | `main`, local baseline `c1f859b00a050b6ace14c8ac60011b779d479614` |
| model-quant | `feat/mech-interpretability`, `e855b00d0a228db0ec3623852afa58a718f55337` |

The approved `model-quant` baseline and its scope remain `e855b00d0a228db0ec3623852afa58a718f55337`. The later source recovery and experimental Jacobian Lens findings below do not replace or expand that baseline.

Record the final pinned source commits for implementation and any later upstream integrations. Source inspection does not establish that the full native workflow has run successfully.

## Initial migration map

| Source capability | ModelKiln owner |
| --- | --- |
| Import and model library | Existing Models; reused by new features |
| Runtime load/unload, model configuration, GPU placement | Existing Cluster and runtime services; contextual links elsewhere |
| Layer browser, tensor search, metadata, value previews | New Model Editor; optional contextual side documents |
| Per-tensor and bulk quantization, presets, reset, preflight | New Model Editor |
| Load-time in-memory recipe conversion, effective tensor-type verification, and supported recipe-backed execution without intermediate GGUF export | Model Editor and the managed external workbench backend; supported Chat/tests use the same captured recipe context |
| Recipe save/load and management | Model Editor -> Recipes |
| Recipe tests, perplexity, standard evaluation subsets, baseline comparison | Benchmarks; launchable from Model Editor |
| GGUF export | Model Editor |
| Projector/mmproj inspection | Model Editor where supported by the selected adapter |
| Benchmark catalog, configuration, dataset preparation and preview | Benchmarks |
| Evaluation progress and output logs | Benchmarks -> Runs; Logs side tab |
| Evaluation results, task/sample audits, save/discard workflow | Benchmarks -> Results |
| Chat generation, load controls, conversation history | Existing Chat and existing runtime/history owners |
| Trace capture/loading and Logit Lens; experimental Jacobian Lens learned-artifact discovery, offline conversion/import, fixed-token replay, and separate companion output | New contextual interpretation side tabs through the managed external backend; see [08](08-chat-and-interpretability.md) and [13](13-native-backend-readiness.md) |
| Hardware monitoring and VRAM profiling | Existing Cluster integration and new Profiling side tab |
| Source server/model-inspector API functionality | Existing API owner through explicit adapters |
| Source status, preferences, diagnostics, and settings affordances | Relevant existing area or contextual side tool |

The Jacobian Lens mapping uses the same contextual interpretation surface and supervised external backend. Reuse of the source application's current app/session is not an approved target. The prototype remains experimental and unqualified; its presence here records coverage, not support.

Layer/tensor document tabs inside Model Editor are feature content. The app-wide auxiliary side-tab workspace is a separate surface; do not confuse their identities or navigation history.

## Required inventory record

Before implementation of a capability, record:

- Source commit, files, commands, dependencies, visible controls, and complete workflow.
- Existing tests and whether they use native execution, mocks, or stubs.
- Target screen and authoritative service/adapter.
- Supported platform, model format, modality, runtime, backend, and execution mode.
- Whether the capability needs a normal compatible runtime, an external tool, or a workbench backend; record package/build identity, required API/ABI, and process ownership.
- Whether recipe execution uses original weights, an exported GGUF, or in-memory conversion. Record source and effective tensor types, not just requested assignments.
- Current limitations, source placeholders, and any missing implementation.
- Target acceptance evidence, status, and unresolved decisions.

Keep these verification dimensions separate:

1. UI exists.
2. Command/adapter exists.
3. Native implementation exists.
4. Relevant functional tests pass.
5. Real end-to-end execution succeeds.
6. A mock or stub alone has been exercised.

A source registration or test filename does not satisfy dimensions it has not demonstrated.

## Coverage rules

- Do not drop a source feature because integration is difficult. Record and resolve its status.
- Merge duplicate capabilities into existing owners instead of building parallel libraries, chat stores, load controllers, or API servers.
- A source placeholder remains identified until implemented; do not display mock success as functional support.
- Show unsupported combinations with reasons. Do not silently substitute a different runtime, model, quantization type, or benchmark.
- CUDA/VRAM stubs must report unsupported telemetry; they cannot satisfy actual profiling acceptance.
- Catalog entries require separate dataset, harness, environment, scorer, and real-run evidence before being labelled runnable.
- Moving controls to a new destination must not remove existing working workflows without an explicit, reviewed replacement.
- In-memory quantization cannot be replaced silently with export-to-disk or a temporary GGUF. Unsupported combinations remain explicitly unavailable.
- Preserve external runtime installation, supervisor, diagnostic, and compatibility behaviour. Do not bundle feature-specific native engines/DLLs into the app or load them into Electron main/renderer.

## Native integration boundary

**User stack clarification: 2026-11-29.** The source Tauri/Rust/native implementation is historical evidence. The migration target is ModelLoom's existing Electron application with a React renderer and TypeScript/Node core ownership; no Tauri application or new Rust host/toolchain is required. Port required behavior into core TypeScript and separately packaged, supervised native C++ code. See [architecture](10-architecture-and-persistence.md).

The native integration strategy remains subject to capability-by-capability evaluation: a standalone owned C++ worker or a compatible existing C++ runtime extension are candidates, and neither is approved. The storage and isolation boundary is settled: feature-specific native executables/libraries belong to separately managed packages outside the application and run in a supervised external process. Concrete API/ABI, process protocol, and runtime/model compatibility still require evidence; the implementation language is not an unresolved Rust-versus-Electron choice.

Prefer existing upstream interfaces before requiring engine modifications. The inspected in-memory loader applies recipe metadata, supplies tensor data through `llama_model_init_from_user`, and converts source rows through `ggml_quantize_chunk` ([source loader](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/native/cpp/model_surgery_runtime/src/model_surgery_runtime.cpp#L730)). A matching upstream [user-model callback interface](https://github.com/ggml-org/llama.cpp/blob/4f31296a907d73f3409f720429bcf31111615d77/include/llama.h#L503) is source evidence of an integration possibility, not proof that every installed build/model exports and supports the needed path. Custom loading code is distinct from a patched engine. Logit Lens capability and any source engine patches must be inventoried separately rather than assumed unnecessary or universally required.

## Native-source recovery and experimental prototype notes

The recovered source chain is: public base `c0c7e147e7efa6c5858754b47259ba4880f8a906` → local optional-tensor fix `70644d38e907e5f8d00197991c594d89d863df34` → row-API commit `773b71742e5563b53977f6929910eacbb2557027`. The staged seven-file Logit Lens change set adds 293 insertions and one deletion; its recorded SHA-256 is `2635590613b5435b49585d35f90818fac04b734999bd85666b2f2d10a1672c3f`. This recovered source closure supersedes the prior audit's missing-source finding only; backend, asset, and feature qualification have not passed.

The existing helper's three-argument `gguf_get_tensor_ne` form returns a scalar, while the public ModelLoom pin `4f31296a907d73f3409f720429bcf31111615d77` has a two-argument pointer-returning form. This signature difference requires adaptation at the source/API boundary; it is not a DLL-swap instruction. The source export copies an unchanged stub; this is not native implementation evidence.

The experimental Jacobian Lens asset is model-specific to Gemma 3 4B IT (4-billion-parameter instruction-tuned, not a 4-bit quantization label): 33 FP16 transport matrices of 2560 × 2560, for layers 0–32 and a final identity at layer 33. It is not qualified. Historical GPU and loader failures were not rerun and remain historical evidence. See [13](13-native-backend-readiness.md) for the full matrix and [08](08-chat-and-interpretability.md) for behavior.

Raw audit captures are outside Git at `C:/Users/user/.codex/visualizations/2026/11/28/01a22023-9847-7191-9b29-58ba26850ab4/modelkiln-native-source-audit-2026-11-29`. This local capture path does not identify repository files or releasable assets.

## Acceptance

- No source capability has an unexplained omission.
- Existing ModelLoom workflows continue to work with their established visual treatment.
- Every required migrated capability has the backend, tests, and real-run evidence its inventory record requires.
- In-memory conversion has its own verified load/test path without an intermediate exported GGUF, and native backend failure has isolation/logging evidence. Export-only and mock runs do not satisfy those capabilities.
- Required unresolved capabilities remain visible and prevent full-migration completion claims.
- Current feature accounting includes the isolated Jacobian Lens prototype; its experimental, unqualified status remains visible.
