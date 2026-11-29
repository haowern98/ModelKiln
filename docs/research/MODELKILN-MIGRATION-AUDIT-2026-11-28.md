# ModelKiln feature and runtime migration audit

**Evidence date:** 2026-11-28  
**Status:** Source audit complete; runtime qualification pending.  
**Scope:** Observation and migration accounting only. Application implementation has not started.

ModelLoom is a suitable foundation: retain its model library, generation/history owners, external runtime packages, process supervision and diagnostic plumbing. Model-quant adds substantial recipe/native and benchmark logic, but it is not a complete, qualified feature set that can be copied unchanged. **GGUF export is a source-copy stub; the engine source required for Logit Lens is unresolved; several benchmark cards are placeholders.** In-memory conversion itself has an implemented native path separate from export.

This report records findings against the approved specifications; it does not amend them, select a new IPC/ABI design, or authorize implementation. The companion [feature inventory](MODELKILN-MIGRATION-AUDIT-2026-11-28.json) contains 32 stable capability records, evidence links, limitations, owners, modes and acceptance probes.

## Baselines and evidence limits

| Reference | Pinned evidence |
| --- | --- |
| ModelKiln / inherited ModelLoom | `c1f859b00a050b6ace14c8ac60011b779d479614`; remote ModelLoom `main` matched during audit |
| model-quant | `feat/mech-interpretability` reference; immutable commit `e855b00d0a228db0ec3623852afa58a718f55337` |
| Public llama.cpp header/tools comparison | `4f31296a907d73f3409f720429bcf31111615d77`, the upstream pin represented by the inspected ModelLoom runtime policy |
| model-quant engine gitlink | `773b71742e5563b53977f6929910eacbb2557027`; declared upstream `ggml-org/llama.cpp` commit API returned **422 No commit found** |

81 selected model-quant text files were captured outside the repository at `C:/Users/user/.codex/visualizations/2026/11/28/01a22023-9847-7191-9b29-58ba26850ab4/modelkiln-migration-audit/model-quant-source`. Each byte length and Git blob SHA1 matched the recursive GitHub tree; independent SHA256 digests are in the adjacent source snapshot manifests. This covers App/hooks, active Workbench, all src-tauri/src and checked-in native/cpp blobs (excluding submodule contents), relevant legacy result/preview components, eval assets/generator/test and profiler sources. It is not a claim to have inspected all dependency sources, browser tests, shipped binaries or release archives.

No builds, test suites, model loads, benchmark programs or harnesses were run. No runtime packages or benchmark datasets were installed. Test source is distinguished from passing tests. Source registrations and UI screenshots are not execution proof; plain-browser App startup injects a test mock bridge ([App source](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/src/App.tsx#L489)).

## Integration labels

- **REUSE:** retain an existing ModelLoom owner or mechanism; this does not establish feature parity.
- **EXTERNAL_TOOL:** a quantizer/harness dependency can run separately; the required executable, invocation and package are not yet qualified.
- **BACKEND_EXTENSION:** a new adapter/interface/native-worker capability is needed. This does not automatically mean patching llama.cpp.
- **UNVERIFIED:** unresolved source, compatibility or runtime evidence; not qualified support.

## Feature inventory

Every row remains runtime-unverified for ModelKiln. The implementation column describes inspected source, including incomplete and stub paths. Refer to the JSON record for all evidence and the per-feature acceptance probe.

| ID | Capability | Observed source state | Integration / approved owner |
| --- | --- | --- | --- |
| MK-01 | Model import, library and load identity | implemented source | REUSE; Existing Models / runtime owner |
| MK-02 | Layer tree, tensor metadata and search | implemented source | REUSE + BACKEND_EXTENSION; New Model Editor |
| MK-03 | Tensor value previews | implemented source | BACKEND_EXTENSION; Model Editor / contextual documents |
| MK-04 | Per-tensor, bulk and pattern recipe assignment | implemented source | BACKEND_EXTENSION; Model Editor |
| MK-05 | Recipe save, load and listing | partial workflow | REUSE + BACKEND_EXTENSION; Model Editor → Recipes |
| MK-06 | Load-time in-memory quantization and verification | implemented source runtime unverified | BACKEND_EXTENSION + UNVERIFIED; Managed external workbench backend; Model Editor / supported Chat and tests |
| MK-07 | GGUF export | stub | EXTERNAL_TOOL + BACKEND_EXTENSION + UNVERIFIED; Model Editor |
| MK-08 | Projector inspection and multimodal execution | implemented source runtime unverified | BACKEND_EXTENSION + UNVERIFIED; Model Editor; selected supported backend / Benchmarks |
| MK-09 | Chat streaming, history, title, unload and cancel | implemented source | REUSE + BACKEND_EXTENSION; Existing Chat / runtime / history |
| MK-10 | Logit Lens and token probabilities | implemented source engine dependency unresolved | BACKEND_EXTENSION + UNVERIFIED; Contextual side tabs / token actions |
| MK-11 | Trace artifacts, paging, loading and deletion | implemented source | REUSE + BACKEND_EXTENSION; Trace persistence owner / side workspace |
| MK-12 | Model-inspector HTTP API and logprobs transport | implemented source with target gaps | REUSE + BACKEND_EXTENSION; Existing API / explicit backend adapter |
| MK-13 | Perplexity and native baseline/recipe comparison | partial workflow | BACKEND_EXTENSION + UNVERIFIED; Benchmarks; launch from Model Editor |
| MK-14 | Frozen standard evaluation subsets | dormant not executed | BACKEND_EXTENSION + UNVERIFIED; Benchmarks |
| MK-15 | GPQA Diamond | implemented source runtime unverified | EXTERNAL_TOOL + REUSE + BACKEND_EXTENSION; Benchmarks |
| MK-16 | HumanEval | implemented source runtime unverified | EXTERNAL_TOOL + REUSE + BACKEND_EXTENSION; Benchmarks |
| MK-17 | MMMU-Pro | implemented source runtime unverified | EXTERNAL_TOOL + BACKEND_EXTENSION; Benchmarks |
| MK-18 | Terminal-Bench 2.1 | implemented source runtime unverified | EXTERNAL_TOOL + REUSE + BACKEND_EXTENSION; Benchmarks |
| MK-19 | MMLU-Pro | ui placeholder | UNVERIFIED; Benchmarks |
| MK-20 | MMLU-Redux | ui placeholder | UNVERIFIED; Benchmarks |
| MK-21 | SuperGPQA | ui placeholder | UNVERIFIED; Benchmarks |
| MK-22 | Claw-Eval | ui placeholder | UNVERIFIED; Benchmarks |
| MK-23 | Dataset setup, preview, readiness and removal | implemented source with defects | EXTERNAL_TOOL + BACKEND_EXTENSION; Benchmarks → Datasets |
| MK-24 | Run queue, progress, cancellation and subprocess cleanup | implemented source with limits | REUSE + BACKEND_EXTENSION; Benchmarks → Runs / Logs |
| MK-25 | Results, comparison, sample audit and save/discard | partial workflow with identity defect | REUSE + BACKEND_EXTENSION; Benchmarks → Results |
| MK-26 | Hardware telemetry and VRAM profiling | implemented source with measurement limits | REUSE + BACKEND_EXTENSION; Existing Cluster / new Profiling side tab |
| MK-27 | Size estimates and profiling summary | partial workflow | BACKEND_EXTENSION + UNVERIFIED; Model Editor / Profiling |
| MK-28 | Native crash isolation and diagnostic logs | target reuse source difference | REUSE + BACKEND_EXTENSION; Runtime supervisor / Logs |
| MK-29 | External runtime package management and native build reproducibility | target reuse source reproducibility gap | REUSE + BACKEND_EXTENSION + UNVERIFIED; Existing runtime package owner / ModelKiln profile |
| MK-30 | Navigation, workbench tabs and visual shell | partial source not target design | REUSE + BACKEND_EXTENSION; New Model Editor / Benchmarks / shared side workspace |
| MK-31 | LoRA, attachments and inert source affordances | ui placeholder | UNVERIFIED; Relevant existing owner if later implemented |
| MK-32 | No-draft speculative decoding and same-model output quality | constraint not qualified | REUSE + UNVERIFIED; Existing runtime; user constraint |

## Findings that affect the first implementation work

### 1. In-memory quantization and export are different capabilities

The in-memory path validates full tensor coverage, creates recipe metadata, calls `llama_model_init_from_user`, decodes source rows and quantizes/uploads target rows, then checks changed loaded tensor types. It is load-time conversion, not hot-swapping loaded weights, and does not need the current export stub. See [native loader](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/native/cpp/model_surgery_runtime/src/model_surgery_runtime.cpp#L729), [row conversion](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/native/cpp/model_surgery_runtime/src/model_surgery_runtime.cpp#L949), and [loaded-type checks](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/native/cpp/model_surgery_runtime/src/model_surgery_runtime.cpp#L814).

The compared public upstream already declares the [user-model tensor callback](https://github.com/ggml-org/llama.cpp/blob/4f31296a907d73f3409f720429bcf31111615d77/include/llama.h#L503). This supports investigating a custom loader without an engine fork; it does not prove that a given packaged binary exports the symbols or supports every model/backend. ModelLoom's current [EngineAdapter](https://github.com/haowern98/ModelLoom/blob/c1f859b00a050b6ace14c8ac60011b779d479614/packages/core/src/runtime/engine-adapter.ts#L28) and launch path remain file-only. Recipe-aware execution and placement estimates need explicit integration.

By contrast, [export_gguf](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/src-tauri/src/commands/export.rs#L19) calls [apply_recipe_stub](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/src-tauri/src/quant/engine.rs#L44), which copies the source file unchanged. Upstream [per-tensor export options](https://github.com/ggml-org/llama.cpp/blob/4f31296a907d73f3409f720429bcf31111615d77/tools/quantize/quantize.cpp#L146) are a candidate route for real export, not proven recipe equivalence. ModelLoom's inspected inventory contains quantize/perplexity implementation DLLs, but their names do not establish callable executables or an existing export adapter.

### 2. Logit Lens has an unresolved engine dependency

Source [trace capture](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/native/cpp/model_surgery_runtime/src/model_surgery_runtime.cpp#L2452) calls custom `llama_*logit_lens*` APIs. They are absent from the compared public header. The declared submodule commit could not be resolved in its named upstream; the captured checked-in patch only addresses optional user-model tensors. This is a reproducibility gap, not proof that the commit exists nowhere else.

Public [evaluation callbacks](https://github.com/ggml-org/llama.cpp/blob/4f31296a907d73f3409f720429bcf31111615d77/include/llama.h#L392) are worth investigating before selecting engine modifications. Equivalent model-specific layer semantics, candidate probabilities and performance are still unverified. Existing source supplies Logit Lens, not a generic attention/circuit/activation platform. Its final-token probabilities are raw-logit softmax values and should not be assumed to be the final sampler distribution.

The source has actual versioned trace artifacts and per-token paging, but native capture qualification, retention defaults, storage bounds and complete recipe/build identity still need evidence. ModelLoom's current generation/API contracts do not deliver per-layer traces or end-to-end logprobs merely because its parser tolerates a `logprobs` field.

### 3. Four external benchmark launchers exist; the catalog is broader than the implementation

GPQA Diamond, HumanEval, MMMU-Pro and Terminal-Bench have real external launch/report paths. Source App starts a recipe-backed local API for them, so moving Python/Harbor outside the app does not eliminate the native in-memory model-service dependency. EvalScope is pinned to `1.8.0` in the installer; Harbor/uvx invocation is not equivalently version pinned. HumanEval explicitly uses a Docker sandbox. MMMU requires actual image/projector support.

ModelLoom API reuse needs compatibility probes: the source config includes thinking-template kwargs while target request validation rejects that field; target messages are text-only and probability data is not forwarded. A nominal OpenAI-style endpoint is not sufficient proof of matching harness semantics. See [source generation config](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/src-tauri/src/commands/official_benchmarks.rs#L538) and [target decoder](https://github.com/haowern98/ModelLoom/blob/c1f859b00a050b6ace14c8ac60011b779d479614/packages/core/src/local-api/request.ts#L129).

MMLU-Pro, MMLU-Redux, SuperGPQA and Claw-Eval are disabled catalog placeholders. The frozen 385/55-row standard subset assets and scoring helpers exist, but current recipe benchmark entrypoints [discard the loaded standard samples](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/src-tauri/src/profile/benchmark.rs#L404) and return no standard task scores. PPL uses fixed authored local prose; it is not an official corpus score. The displayed latest GPQA `63.1%` is static.

### 4. Dataset readiness, cleanup and result identity need correction when ported

- `dataset_hash: marker-v1` is metadata readiness, not data integrity, despite 'hash verified' wording. Dataset regeneration does not pin content revision/digest. Source count checks and previews are real; access rights and redistribution eligibility were not established.
- GPQA deletion removes the shared datasets root containing other benchmark caches; deleting its harness removes the shared Python environment. MMMU's Rust run gate also depends on GPQA dataset readiness, while its UI accepts a different state.
- Missing GPQA/HumanEval/MMMU report metrics can become zero/default counts; Terminal depends on stdout table format. Missing/invalid metrics must be distinguishable from measured zero.
- Result tabs capture only `BenchmarkResult`; Save/Export from an old result invokes callbacks using the **current recipe**. Source result history is memory-only, and discard closes a tab.
- Frontend quant initialization can turn `_M` quant labels into fallback `Q4_K`; preserve the actual source/effective type identity before using any reset or save workflow.

These are observed source limitations, not desired target behaviours. Per-feature source anchors and probes are in MK-04, MK-17, MK-23 and MK-25.

### 5. Keep ModelLoom's package and process boundaries

Source [build.rs](https://github.com/haowern98/model-quant/blob/e855b00d0a228db0ec3623852afa58a718f55337/src-tauri/build.rs#L120) copies native engine/ggml/CUDA DLLs into app target directories, and Rust calls the custom runtime through FFI. That is the packaging/execution pattern the user rejected. Source CMake also forces CUDA and architecture 89; it does not qualify all NVIDIA cards, Vulkan, CPU or multi-GPU recipes.

ModelLoom already provides signed external runtime inventory, pinned build checks, owned native processes, exit diagnostics and cleanup. Its core service runs in an Electron utility process, while the native engine runs in its own Windows process. Reuse these owners; external file location alone does not provide crash isolation. Each new native/harness path needs a supervised process boundary, explicit terminal job outcome and correlated bounded logs. Existing native app support bindings are distinct from feature-specific inference DLLs. No guarantee of automatic restart, replay, minidumps or full native stack traces was established.

The actual ModelKiln profile path, backend language/protocol, API/ABI and capability package declarations remain unresolved. The approved specs already settle external storage and isolation; this audit makes no new trust-boundary decision.

### 6. Preserve visual and quality constraints

Keep existing ModelLoom Chat, Cluster, Models, API and Settings layouts, headers, colours, typography and workflows. Only new screens and auxiliary side surfaces receive the approved measured Codex geometry/header, using the ModelLoom palette and omitting Share. Source document tabs are not the app-wide side workspace. This audit did not remeasure or alter design specs.

Hardware reads are real, but device used-VRAM and sampled deltas are not owned per-session allocation or a guaranteed true peak. Nominal bit estimates do not establish exact output size or runtime fit. Source PASS/LOW DRIFT labels are not exact-quality acceptance.

User constraints still exclude draft-model speculative decoding and require the same execution quality as one GPU. ModelLoom's available n-gram paths do not establish that qualification; lookahead/Jacobi were not found as implemented capabilities. Compare the same effective model/recipe, template, KV precision, context and sampler. Quantization changes weights, so this report makes no claim that quantization itself is lossless.

## Test evidence inspected, not run

| Area | Existing evidence source | Limit |
| --- | --- | --- |
| Native recipes / PPL / chat | `native/cpp/model_surgery_runtime/tests/runtime_quant_tests.cpp` | Helper assertions and fixture-based session test; fixture absence skips the session test. No new native execution or quality result. |
| Recipe identity / Rust ABI | `src-tauri/src/commands/export.rs:118`, `src-tauri/src/ffi/runtime_bindings.rs:2491` | Validation tests do not turn stub export into conversion. |
| Chat / traces / telemetry | `src-tauri/src/commands/chat.rs:756`, `chat_trace.rs:447`, `hardware.rs:162` | Storage/format/helper tests, not proof of supported trace-producing engines. |
| Harness / subsets | `official_benchmarks.rs:4480`, `profile/benchmark.rs:939`, `scripts/lm-eval-subset.test.mjs:18` | Config/status/report/parser tests; not completed scored benchmark runs. |
| ModelLoom host | `packages/core/src/runtime/supervisor.test.ts:261`, `hosts/real-engine-exit.test.ts:101`, `runtime-package/verifier.test.ts:41`, API/stream tests | Existing host test code; not new workbench crash/in-memory qualification. |

## Next evidence to obtain, after explicit PROCEED

1. Resolve the engine source and patch provenance first; enumerate required APIs/ABI and supported model/backend combinations.
2. Prove one bounded external-worker in-memory recipe load: changed target receipt, unchanged source hash, no temporary GGUF, cancel and controlled native crash with UI/log outcome. This is a proposed capability probe, not a backend implementation selected by this audit.
3. Qualify Logit Lens separately and decide from measured evidence whether public callbacks suffice or an explicit engine extension is necessary.
4. Qualify real export and one actual scored external harness path, including observed API requests, strict report validation and dataset/scorer provenance.
5. Extend qualification per feature/model/backend/mode, preserving explicit unsupported states until evidence exists.

Application code, specs, runtime packages, existing mockups and dependency files were not changed by this audit. No staging or commits.
