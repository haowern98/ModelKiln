# Native backend readiness and source recovery

**Status:** Prepared specification addendum v0.1 — proposed for review  
**Date:** 2026-11-29  
**Implementation:** Not started; base approved specifications remain in force.

**User stack clarification (2026-11-29):** The application host is the existing Electron/React/TypeScript application. Its existing TypeScript/Node core owns application services and process supervision. The C++ backend runs in a separately supervised external worker process; native DLLs load only inside that process, never in Electron main, renderer, or an Electron core utility process. Candidate A and B below are proposed host strategies for Gate 0 review, not an approved implementation. Any source-specific parsing or validation formerly implemented in Rust belongs in TypeScript under the existing core owner or in C++ under the external worker owner, as appropriate. The target introduces no Rust or Tauri dependency, toolchain, or carried-over crates.

This addendum records recovered source evidence and proposed qualification gates. It is documentation and planning only. It does not authorize repository or remote setup, native source copying, runtime installation, builds, GPU runs, application changes, or experiments. It does not approve an adapter, ABI, runtime package, or implementation contract.

Read with [Product and spec index](00-product-and-spec-index.md), [Feature migration](01-feature-migration.md), [Chat and Interpretability](08-chat-and-interpretability.md), [Architecture and persistence](10-architecture-and-persistence.md), [Repository and upstream sync](11-repository-and-upstream-sync.md), and [Validation and release acceptance](12-validation-and-release-acceptance.md). The planning document is [Native backend foundation](../../superpowers/plans/2026-11-29-modelkiln-native-backend-foundation.md).

## 1. Governing boundaries

- Keep the existing host flow: ModelLoom Electron → typed preload → main → core → supervised external native backend. Keep one existing owner per library, history, runtime, job, result, trace, and log domain.
- Preserve all five existing screens and their headers, palette, sizing, workflows, and 14 px root. New Codex geometry applies only to new UI; no Share action is added.
- Store workbench engines and tool packages in a separate ModelKiln-managed profile. Its exact path is unresolved. Leave ordinary ModelLoom runtime packages untouched; do not swap DLLs, allow arbitrary execution, bypass existing trust rules, or assume a new IPC design.
- A native worker is not a Tauri shell. Electron utility-process ownership alone is insufficient if the engine is loaded into that process; the workbench engine must execute in its own separately supervised process, as required by [Architecture and persistence](10-architecture-and-persistence.md).

## 2. Source recovery record

| Evidence | Recovered source and boundary |
| --- | --- |
| Approved baselines | ModelKiln / ModelLoom local baseline `c1f859b00a050b6ace14c8ac60011b779d479614`; public `model-quant` baseline `e855b00d0a228db0ec3623852afa58a718f55337`. |
| PTSS main checkout | `C:/Users/wu family computer/Downloads/Project 2`, `HEAD` `f22571f07f7524d15def380dfa683fac2b9bb14b`; local engine revision `773b71742e5563b53977f6929910eacbb2557027`. |
| Engine and Logit Lens patch history | Upstream base `c0c7e147e7efa6c5858754b47259ba4880f8a906` → local `70644d38e907e5f8d00197991c594d89d863df34` (optional tensor fix) → `773b71742e5563b53977f6929910eacbb2557027` (row API). Seven staged Logit files add 293 insertions and 1 deletion; SHA-256 `2635590613b5435b49585d35f90818fac04b734999bd85666b2f2d10a1672c3f`. |
| Separate JLens checkout | `C:/p2-jlens-regression` shares the parent and engine `HEAD` but has additional unstaged/untracked JLens source. That source is not contained by the commit SHA above. |

The recovered source is available on PTSS although the public GitHub gitlink returned 422. This supersedes the 2026-11-28 missing-source finding only; it does not qualify a runtime or establish a reproducible build.

A raw-hash-verified capture is outside Git at `C:/Users/user/.codex/visualizations/2026/11/28/01a22023-9847-7191-9b29-58ba26850ab4/modelkiln-native-source-audit-2026-11-29`. Its 21 files were rechecked unchanged. It is not the full repository or a build-reproducibility record; do not reference the capture as committed or releasable material.

Before implementation, source selection must record the base commit, ordered patches, dirty-source hashes, compiler, and build inputs—not `HEAD` alone. Preserve the PTSS index and staged changes. No user commits are authorized by this addendum.

## 3. Compatibility evidence and gaps

| Path | Source evidence | Readiness constraint |
| --- | --- | --- |
| Regular-file chat | Existing compatible ModelLoom backend. | Normal chat remains the ordinary path; this does not imply workbench capability. |
| Final-token log probabilities | Available upstream. | The target API/adapter does not currently forward them. |
| Tensor preview | Older custom `gguf_get_tensor_ne` uses a scalar three-argument ABI; the ModelLoom public pin `4f31296a907d73f3409f720429bcf31111615d77` uses a pointer two-argument ABI. | Concrete ABI collision; adapt the helper rather than dropping or silently replacing the DLL. |
| In-memory recipe | Upstream user-model callback plus `ggml_quantize_chunk` primitive. | This is not the target adapter; the optional tensor fix is absent from the compared pin. |
| Logit Lens | The seven staged Logit files add custom exports. The path is constrained to one output and has stated LoRA, weighted RMS/Norm, direct output-head, and scale/soft-cap limits. It computes full-vocabulary softmax top-64 before the sampler. | Qualify each supported architecture and limitation; the source patch is not a universal capability claim. |
| Jacobian Lens | The separate JLens source adds custom APIs, a learned asset, and a separate analysis path. The current path is constrained to one output with matching norm/head and excludes LoRA and `output_s`. | Prototype reuse of the app session is unacceptable; analysis needs a separate isolated context and its own companion persistence. |
| Offline export | Source contains an unchanged-copy stub. The public quantizer's regex/fallback may change effective tensor types. | Verify actual exported tensor types; do not treat the stub or requested recipe as evidence. |
| Callback replay helper | A public callback route can be investigated for lens support. | Equivalence is unproven and it is not a selected fallback. |

## 4. Host decision proposed for review

**Candidate A (recommended starting candidate, not approved):** a standalone C++ worker executable in an externally verified, versioned package, launched by the existing TypeScript/Node core owner. Any native DLLs are loaded only inside this owned external worker process, never into Electron main, renderer, or an Electron core utility process.

**Candidate B:** extend a compatible existing C++ `llama-server` with capability and readout operations. This may reduce binary kinds, but introduces server-core patch coupling and API semantic work.

Compare capability coverage, source compatibility and the model/backend matrix, memory admission, shutdown and diagnostic retention, and existing package verification before selection. Compare the ModelLoom public pin `4f31296a907d73f3409f720429bcf31111615d77` plus existing patches against the recovered older engine base. Neither cross-version reuse nor blind application of older patches is qualified.

Before any implementation touches the boundary, approve a concrete host strategy and process/package contract, IPC transport, message bounds, authentication and ownership, command/event schemas, package entrypoint and root, and build base. This addendum selects no wire fields, timeouts, paths, or new trust rules.

## 5. Capability, identity, and execution requirements

Treat these as logical capabilities, not a protocol enum: original-model load/inspect, in-memory recipe, Logit Lens, Jacobian replay, offline export, and perplexity. Advertise each independently for the package, model, quantization, modality, backend, and mode; verify its actual ABI and effective outputs. A missing capability is unsupported, never an empty success or implicit normal-runtime selection.

Keep ORIGINAL, EXPORTED, and IN_MEMORY_RECIPE identities as defined by [Runs, results, and comparisons](07-runs-results-and-comparisons.md). An immutable prepare/load receipt records the original hash, recipe snapshot, requested and actual tensor types, tensor count, measured memory separately from estimates, and package/build/protocol/capability identity. Persist no process pointers and invent no generated GGUF hash for in-memory execution.

Trace generation is off unless armed. Jacobian replay is a separate, bounded analysis operation over recorded input tokens, with separate companion persistence under [Chat and Interpretability](08-chat-and-interpretability.md). The bounded native one-layer FP32 replay remains a candidate, not an approved implementation. Do not reuse or preempt the active Chat/API context; confirm independent external-context admission before analysis. A backend crash affects only work it owns under [Architecture and persistence](10-architecture-and-persistence.md); do not retry or replay automatically.

## 6. Learned-asset readiness

Only the Gemma 3 4B IT asset has been inspected: 33 learned transport matrices stored as FP16, of size 2560×2560 for layers 0–32, plus final layer 33 identity. Storage dtype does not establish fitting precision. An FP32 transport/readout path is a candidate for preserving effective model weights; it is not approved or qualified. The 432,540,254-byte `MIJLENS1` / `mijlens` asset SHA-256 is `b16809dd216334ca53134e94f8d38457385698a9cc1e6d976324f57296e01208`; original `raw.pt` SHA-256 is `dcb23c8627b2ef94225f45550d792d7608bd96f6cf89aa8d1701bd6a4681277c`; cached Hugging Face revision is `0731326edff4ae730ffc5356fe1a4728c748b3a6`.

These names and dimensions do not qualify other recipes or models. Verify the digest, converter, schema, calibration, layer and dtype mapping, and compatibility with the source weights. Do not copy the asset into the repository or application or download it automatically. Review origin and distribution rights; Apache-2.0 code attribution does not grant a blanket license to model, data, or artifact assets. Existing `raw.pt` conversion uses Python/PyTorch offline; a neutral reader need not place either in Electron. Asset root, retention, and resource ceiling remain unresolved.

## 7. Proposed qualification gates

| Gate | Evidence required before proceeding |
| --- | --- |
| G0 — source and contract closure | Reconcile source and dirty-file provenance; approve adapter, base, package profile, ABI, protocol, and resource contracts. |
| G1 — headless worker | Prove external worker startup, original/in-memory receipt, unchanged source, no GGUF intermediate, cancellation, and owned-process exit. |
| G2 — desktop integration | Prove core integration, actual Electron responsiveness, job/session failure handling, and logs. G1 alone does not prove UI crash isolation. |
| G3 — Logit Lens | Qualify positions, normalization, unsupported cases, numeric reference, and timing labels. Timing is not a throughput target. |
| G4 — Jacobian Lens | Use separate fixed-ID analysis, bind the asset, compare with an FP32 reference, prove context isolation, cancellation, and reopen behavior; verify finite output and 64-item behavior where advertised. |
| G5 — export and harness | Plan and qualify separately; these are later work, not inferred from G1–G4. |

Run ordinary ModelLoom regression checks at each relevant gate. CPU-first evidence does not qualify CUDA, Vulkan, or multi-GPU execution; do not hard-code CUDA 8.9 as a general qualification claim. `JLENS_ISOLATED_VALIDATION.md:65` records a historic live all-matrix GPU failure and a historical Rust test-loader issue in the recovered source context; the latter is not a target test strategy. Neither has been rerun, no fix is proven, and this addendum does not authorize recreating the hang.

Make no quality-parity or universal-compatibility claim. Approve the exact numeric reference and tolerances before tests. Existing no-draft-model speculative-decoding and output-quality constraints in [Validation and release acceptance](12-validation-and-release-acceptance.md) remain unchanged.

## 8. Unresolved decision register

| Decision | Required before |
| --- | --- |
| Host, engine base, protocol, package/profile paths, and concrete ABI | G0 and any implementation touching the boundary |
| Bounded analysis resources and timeouts; trace and lens retention | Analysis implementation and persistence policy |
| Diagnostic numeric reference | Numeric qualification |
| Lens asset origin, digest and model/recipe compatibility | Real-asset analysis qualification |
| Asset redistribution eligibility | Packaging or distributing that asset |
| Distributed/speculative no-draft quality protocol | Changes to those execution paths, per [Validation and release acceptance](12-validation-and-release-acceptance.md) |

Approval of this preparation does not resolve any item in this register.

## Readiness acceptance

Before native implementation starts, source features and patch sets must be accounted for, the selected source state must be reproducible from recorded inputs, and G0 contracts must be approved. Each capability must have a stated support boundary and qualification gate. Source recovery alone is not runtime qualification, and this addendum does not claim an implementation exists or has passed any gate.
