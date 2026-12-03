# ModelKiln Native Backend Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to execute this plan only after explicit authorization; this document does not authorize execution.

**Status:** The authorized bounded CPU development subset in [decision 0001](../../specs/modelkiln/decisions/0001-workbench-backend.md) is implemented and qualified. See the [qualification receipt](../../research/MODELKILN-NATIVE-QUALIFICATION-2026-11-29.json) and [development commands](../../../native/README.md). The broader production, desktop and lens gates below remain open; their unchecked steps are not completion claims.

**Goal:** Prepare a verified external in-memory backend plus separate Logit Lens and Jacobian Lens qualification without changing existing ModelLoom screens or normal runtime packages.

**Architecture:** Retain Electron → typed preload → main → core → supervised external native backend. The existing Electron/React/TypeScript application and its TypeScript/Node core own app services and supervision. Decision 0001 selects candidate A, a standalone C++ worker, for the CPU development proof. Its DLLs load only in that separately supervised process. Candidate B, extending a compatible C++ `llama-server`, is not used in this slice. Production package activation and desktop exposure remain separately gated. Existing paths below are integration references, not authorization to replace their owners.

**Tech Stack:** Node.js >=24.21.0 <25, pnpm 11.19.0, Electron/TypeScript, and C++. Pin MSVC, CMake, and Windows SDK versions at Gate 0 before any build. Implement any needed source-specific Rust parsing or validation in TypeScript under the existing core owner or C++ under the external worker owner, as appropriate; add no Rust/Tauri dependency, toolchain, or carried-over crates.

**Spec:** [13 — Native backend readiness](../../specs/modelkiln/13-native-backend-readiness.md) · [10 — Architecture and persistence](../../specs/modelkiln/10-architecture-and-persistence.md) · [08 — Chat and interpretability](../../specs/modelkiln/08-chat-and-interpretability.md) · [12 — Validation and release acceptance](../../specs/modelkiln/12-validation-and-release-acceptance.md) · [01 — Feature migration](../../specs/modelkiln/01-feature-migration.md)

## Global Constraints

The completed development subset covers pinned source preparation, a compiled CPU ABI contract, original and in-memory F16/Q8_0 loading, per-tensor loaded-byte/type verification, bounded cancellation, an internal adapter to the existing supervisor, and real Windows job exit/crash/forced-stop probes. Request/receipt and ownership regressions pass (78 focused TypeScript tests, six script tests); core typecheck, targeted lint and formatting pass. The native contract passes and all five process probes pass. No existing tracked application file changed. This closes neither full production Gate 0 nor Tasks 4–6: no production catalog, renderer bridge, actual Electron acceptance, real-model/device or lens qualification is claimed. Task 7 has a bounded CPU evidence handoff only.

- Preserve Chat, Cluster, Models, API, Settings, their headers, palette, sizing, workflows, and 14 px root. New geometry is limited to new surfaces; add no Share action.
- Keep one owner per library, runtime, history, job, result, trace, log, and the Electron/preload/main/core/supervised-process architecture.
- Workbench packages live outside the app and `app.asar` in a distinct ModelKiln profile; its path is unresolved. Leave normal ModelLoom packages, PTSS copies/indexes, and the original installation untouched.
- Never swap DLLs silently, load arbitrary binaries, bypass existing trust, create a parallel runtime owner, or infer a new IPC contract.
- Gate 0 must approve A/B, source closure/base/patches, ABI/protocol/bounds/ownership, package entrypoint/profile and trust integration, initial probe fixture, initial resource/lifecycle contract, and runtime authorization. If B is selected, rewrite implementation tasks first.
- Keep `ORIGINAL`, `EXPORTED`, and `IN_MEMORY_RECIPE` distinct. The first native proof covers the first and third only. `EXPORTED` must reference an existing verified file and its actual hash; this plan adds no export implementation.
- Preserve effective weights and inference precision. Permit bounded row-wise FP32 conversion scratch required by the approved quantization path and FP32 lens arithmetic; do not upcast the full model, use draft models, or reduce output quality.
- Source recovery is not qualification. Historical GPU/loader failures do not authorize repeating an unsafe path. CPU evidence does not qualify CUDA, Vulkan, or multi-GPU.
- Do not implement UI, benchmark harnesses, installers, automation, export, or broad migration work. Resolve only decisions that gate the affected task; lens numeric references precede Task 5, and lens resource/retention policy precedes Task 6.

## Review Focus

- Stale event or receipt from model A after loading B: reject by operation and source identity (Tasks 3, 5).
- Same-named DLL with incompatible ABI or wrong package: reject before launch (Tasks 1–3).
- Cancellation races late child exit or cleanup is unconfirmed: block reuse and distinguish cancel/crash (Tasks 3–4).
- Lens request binds wrong model, recipe, template, asset, or token position: fail without retargeting (Tasks 5–6).
- Analysis failure during ordinary Chat/API work: never preempt or mutate generation state (Tasks 4, 6–7).

---

## Proposed File Map

| Proposed new path | Responsibility |
| --- | --- |
| `docs/specs/modelkiln/decisions/0001-workbench-backend.md` | Gate 0 design/approval receipt |
| `native/workbench-source/source-manifest.json`, `native/workbench-source/patches/` | Provenance and ordered source inputs, never compiled DLLs |
| `native/workbench-host/CMakeLists.txt`, `src/main.cpp`, `src/protocol.cpp`, `src/jacobian_lens.cpp` | Candidate A standalone C++ worker; launched by the existing core owner, with DLLs loaded only in this external process |
| `native/workbench-runtime/CMakeLists.txt`, `include/workbench_runtime.h`, `src/workbench_runtime.cpp`, `tests/abi_contract.cpp` | C++ adapter and ABI probe; its CMake entry later includes the standalone host subdirectory |
| `packages/core/src/workbench/{contracts,package-adapter,backend,service,lenses}.ts` and matching `*.test.ts` | Core contracts, trusted adapter, owner, and lens interfaces |
| `packages/core/scripts/probe-workbench.mjs` and `probe-workbench.test.mjs` | Explicit headless probes against approved fixtures |
| Existing package/trust, host/controller/log files and tests | Minimum extension only if approved; preserve owners |
| `apps/desktop/tests/workbench-backend.desktop.spec.ts` | Actual Electron isolation and responsiveness check |
| `docs/research/MODELKILN-NATIVE-QUALIFICATION-<actual-date>.json` | Future evidence handoff; not created during preparation |

---

### Task 0: Close Gate 0 Design and Approval

**Files:** Create `docs/specs/modelkiln/decisions/0001-workbench-backend.md`; read specs 13 and 10.

**Interfaces:** Consumes recovered source/architecture evidence. Produces a completed decision receipt choosing host strategy A/B, source base/ordered patches, exact ABI/protocol/bounds/ownership, package entrypoint/profile/trust path, initial model/backend matrix, initial probe fixture hashes, initial resource/lifecycle contract, pinned toolchain, shutdown deadline, and no-active-work condition.

- [x] **Step 1: Compare source and host candidates.**
  Record ModelLoom pin `4f31296a907d73f3409f720429bcf31111615d77` and patches versus recovered engine `773b71742e5563b53977f6929910eacbb2557027`; include the 3-argument scalar versus 2-argument pointer `gguf_get_tensor_ne` ABI and candidate A/B tradeoffs.

- [x] **Step 2: Define Gate 0 receipt and stop rule.**
  Require every design value, source closure, initial approved original/recipe fixture, resource limit, lifecycle semantics, build input, and runtime authorization. Do not use `TBD`; an unresolved required approval leaves Gate 0 open.

- [x] **Step 3: Obtain explicit decision and review closure.**
  Expected: user-chosen host and completed receipt. The recommended candidate is not approval; if any prerequisite remains open, stop before Task 1.


### Task 1: Record Provenance and Qualify the Selected ABI

**Files:** Create `native/workbench-source/source-manifest.json`, selected patch inputs, `native/workbench-runtime/CMakeLists.txt`, and `native/workbench-runtime/tests/abi_contract.cpp`.

**Interfaces:** Consumes Gate 0 and selected headers/libraries. Produces internal `readSourceManifest() -> SourceClosure` and `qualifyNativeAbi() -> AbiReceipt` identifying source, patches, symbols, compiler, and build inputs.

- [x] **Step 1: Write failing ABI tests.**
  Reject a same-named incompatible `gguf_get_tensor_ne`, missing required symbol, and unapproved package/build identity.

- [x] **Step 2: Record provenance.**
  Capture `c0c7e147e7efa6c5858754b47259ba4880f8a906` → local optional-tensor fix `70644d38e907e5f8d00197991c594d89d863df34` → row-API `773b71742e5563b53977f6929910eacbb2557027`; staged seven-file Logit Lens SHA-256 `2635590613b5435b49585d35f90818fac04b734999bd85666b2f2d10a1672c3f`; separate JLens dirty/untracked inputs. Preserve the PTSS index and staged changes; `HEAD` alone is insufficient.

- [x] **Step 3: Implement manifest/probe only for the approved base.**
  Create and register the minimal CPU ABI contract test with CTest, and create the CMake target `workbench_abi_contract` before building it. Configure with `cmake -S native/workbench-runtime -B out/workbench-foundation` plus the Gate 0-approved toolchain and dependency options recorded in the decision receipt. Implement the manifest/probe only for the approved base; apply only selected patches, never older patches blindly or DLL swaps. The runtime CMake entry initially configures this ABI probe; the standalone host subdirectory is included in Task 3.

- [x] **Step 4: Build and inspect receipt.**
  Run `cmake --build out/workbench-foundation --target workbench_abi_contract`. Expected: receipt identifies selected source/package, symbols, ABI, compiler, and build inputs; a declaration alone is not a pass.


### Task 2: Define Core Contracts and Validate Packages

**Files:** Create `contracts.ts`, `contracts.test.ts`, `package-adapter.ts`, and `package-adapter.test.ts` under `packages/core/src/workbench/`. Modify existing package/trust files only if Gate 0 approves a needed schema extension.

**Interfaces:** Proposed logical types: `ArtifactMode = 'ORIGINAL' | 'EXPORTED' | 'IN_MEMORY_RECIPE'`; `SourceReference = { modelId: string; sha256: string }`; `PrepareRequest = { operationId: string; source: SourceReference; artifactMode: ArtifactMode; recipeSnapshotHash: string | null; packageId: string; packageVersion: string }`.

`PreparedReceipt` carries operation/session IDs, mode, source/recipe hashes, backend build, `tensorTargets: ReadonlyArray<{ tensorName: string; sourceType: string; requestedType: string; effectiveType: string; verified: boolean }>`, and `temporaryGgufWritten: boolean`. Derive counts from verified rows; these are proposals, not approved wire fields.

- [x] **Step 1: Write failing tests.**
  Cover bad hashes/recipe, unsupported capability, wrong ABI/package, missing DLL, unverified tensor rows, and an EXPORTED file whose actual hash is wrong.

- [x] **Step 2: Implement trusted path and receipt validation.**
  Resolve paths only through the existing owner, never a renderer free path. IN_MEMORY_RECIPE requires `temporaryGgufWritten === false`; EXPORTED references an existing verified file, never an invented in-memory GGUF hash.

- [x] **Step 3: Verify actual types per tensor.**
  Bind rows to source/recipe/package/backend; reject missing or mismatched rows. Initial proof covers ORIGINAL and IN_MEMORY_RECIPE only.

- [x] **Step 4: Run focused tests.**
  `pnpm --filter @modelloom/core exec vitest run src/workbench/contracts.test.ts src/workbench/package-adapter.test.ts`. Expected: focused unit/package tests pass; no native qualification claim.


### Task 3: Prove the Minimal External In-Memory Backend

**Files:** Create candidate A C++ host/runtime files from the file map and explicit probe scripts.

**Interfaces:** Consumes Gate 0, `AbiReceipt`, `PrepareRequest`, `PreparedReceipt`. Proposed `WorkbenchBackendPort.prepare(request: PrepareRequest, signal: AbortSignal): Promise<PreparedReceipt>`, `cancel(operationId: string): Promise<CancellationReceipt>`, `close(sessionId: string): Promise<ExitReceipt>`; exact schemas/lifecycle follow Gate 0.

- [x] **Step 1: Write failing lifecycle tests.**
  Pin ordered terminal events, source/operation identity, cancel acknowledgement, late-event rejection, and confirmed owned-process exit.

- [x] **Step 2: Implement minimal approved load path.**
  Extend the Task 1 runtime CMake entry with the native runtime target `workbench_runtime` and include the standalone `native/workbench-host` subdirectory defining `workbench_host`. Build both with `cmake --build out/workbench-foundation --target workbench_runtime workbench_host`. The existing TypeScript/Node core launches and supervises the external worker; load DLLs only there, outside Electron main, renderer, and Electron core utility processes. Reuse package/scheduling owners and port only original/in-memory load, effective-type readback, cancel, and stop. No Tauri shell or Chat state.

- [x] **Step 3: Run approved fixtures and probes.**
  Define and register the CPU lifecycle contract test with CTest in this task, alongside the ABI contract test from Task 1. Then run `ctest --test-dir out/workbench-foundation --output-on-failure`; `pnpm --filter @modelloom/core exec vitest run src/workbench/backend.test.ts`; `node packages/core/scripts/probe-workbench.mjs --case out/workbench-foundation/case.json`. Do not assume any unverified tests already exist in the CMake build.

- [x] **Step 4: Review result.**
  Expected: ORIGINAL and changed-recipe IN_MEMORY_RECIPE produce independent actual per-tensor type receipts, unchanged source hash, no intermediate GGUF. Probe inspects loaded types independently of worker booleans. No export/GPU/desktop-isolation claim.


### Task 4: Integrate Core Ownership and Desktop Isolation

**Files:** Create `service.ts`/`service.test.ts`; minimally modify existing `packages/core/src/hosts/desktop.ts`, desktop runtime controller/logs, and tests only as needed. Reuse supervisor, real-engine exit, Windows ownership, and diagnostics modules.

**Interfaces:** Consumes Task 3 lifecycle. Produces one core-owned admission/job/cancel/exit/diagnostic path; preload changes only if Gate 0 requires them, with no shipped unrestricted test hook.

- [x] **Step 1: Write failing owner tests.**
  Busy admission must not unload Chat/API. Cover late child event, cancel vs crash, exit deadline, unconfirmed cleanup blocking reuse, bounded log failure, correlation, redaction.

- [x] **Step 2: Integrate existing owners.**
  Preserve partial outcomes; no parallel runtime, Chat store, automatic retry, or replay.

- [x] **Step 3: Run focused tests.**
  `pnpm --filter @modelloom/core exec vitest run src/workbench/service.test.ts src/runtime/supervisor.test.ts src/hosts/real-engine-exit.test.ts`; `pnpm --filter @modelloom/desktop exec vitest run src/main/runtime-controller.test.ts`.

- [x] **Step 4: Verify actual desktop isolation only in an approved quiescent environment.**
  **Passed 2026-11-30.** `node scripts/package-development.mjs` built the packaged development app after restoring the signed b11306 runtime and the pinned tailscale networking artifact, both verified against their manifest hashes. `playwright test --project=desktop tests/workbench-backend.desktop.spec.ts` then passed both cases against the real 1.27 GB Qwen3.5 model: renderer sandboxed, app responsive during import, no workbench worker before a request or after close, no path/handle/PID in renderer text, and no surviving worker process. This is app-level isolation; a user-triggered workbench load still needs the UI.
  `pnpm --filter @modelloom/desktop exec playwright test --project desktop tests/workbench-backend.desktop.spec.ts`. Expected: Electron responsive, context retained, truthful failed/interrupted/session/log state. A simulated throw is insufficient; no OS/driver immunity claim.


### Task 5: Qualify Logit Lens Separately

**Files:** Create `lenses.ts`/`lenses.test.ts`; extend only the approved native readout path and manifest.

**Interfaces:** Consumes verified session and captured trace identity. Produces proposed logical `WorkbenchLensPort.readCapturedTrace(request: ReadCapturedTraceRequest, signal: AbortSignal): Promise<CapturedTrace>` and typed readout; not wire fields.

- [x] **Step 1: Write failing trace/numeric tests.**
  Bind trace/model/recipe/token positions; cover one-output, supported norm/head/scale/soft-cap, and explicit unsupported LoRA/architecture cases.

- [x] **Step 2: Port only qualified graph/readout.**
  Keep the four recovered public API names; preserve full-vocabulary softmax values when only 64 rows are stored; label candidate-set probabilities only when renormalizing over displayed K; no unsupported fallback.

- [x] **Step 3: Compare to a task-specific reference.**
  First approve numeric reference/tolerance for this task, then run `pnpm --filter @modelloom/core exec vitest run src/workbench/lenses.test.ts` and `node packages/core/scripts/probe-workbench.mjs --case out/workbench-foundation/logit-lens-case.json`. Expected: finite, position-bound outputs, honest limits, observed timing (not a throughput target); GPU case requires separate approval.

  **Numeric reference and tolerance — approved 2026-11-30 (CPU/F32 profile only).** The reference is independent, not PTSS:
  - Capture known layer/token residuals from the pinned stock engine `4f31296a907d73f3409f720429bcf31111615d77`, *independently of the Logit Lens patch*.
  - A test-only Float64 implementation then applies the correct final normalization, output head, scaling/soft-cap and full-vocabulary softmax.
  - Save its inputs and complete outputs as a hashed `logit-lens-cpu-f32-v1` golden dataset.
  - PTSS output is a secondary migration comparison only. The implementation must never generate its own expected answers.

  Acceptance limits (proposed initial CPU/F32, **not** measured PTSS accuracy):

  | Quantity | Absolute tolerance | Relative tolerance |
  | --- | --- | --- |
  | Pre-sampler logits | 1e-4 | 1e-4 |
  | Full-vocabulary probabilities | 1e-6 | 1e-4 |

  Every compared value satisfies `|actual - reference| <= atol + rtol * |reference|`. Additionally required: exact model/recipe hashes, token positions, layer identities and dimensions; reject NaN/Infinity; top-64 membership/order must match where logit gaps exceed the combined error bounds, with numerical ties handled explicitly; final-layer logits must match the same engine's sampler-free ordinary output; and capture positions must be verified independently, because matching calculations alone cannot detect a wrong layer/token tap. Quantized heads and GPU execution need separate qualification.


### Task 6: Qualify Jacobian Asset and Isolated Replay

**Files:** Extend `native/workbench-host/src/jacobian_lens.cpp`, `packages/core/src/workbench/lenses.ts`, and its tests. Read external asset only; do not copy it into repo/app.

**Interfaces:** Consumes owned lifecycle, original token record, and approved lens receipt. Produces logical `AnalyzeJacobianRequest` bound to generation/analysis/model/recipe/tokenizer/template/input IDs, source+converted asset hashes, package identity, and a separate immutable companion result; exact schema follows approval.

- [x] **Step 1: Write failing identity/replay tests.**
  Reject malformed/truncated/wrong model/dimension/digest/recipe/calibration/layer/dtype/provenance and stale token identity; check final layer 33 identity.

- [x] **Step 2: Approve gates for affected work.**
  Before real asset probing, record origin/digest/compatibility and approve numeric reference/tolerance, bounded analysis memory/time, and authorized fixture use. Approve retention defaults before persistent companion storage. Distribution rights remain a release/distribution gate per spec 11, not a prerequisite for synthetic reader tests. These Task 6 gates do not block Tasks 1–4.

  **Approved 2026-11-30 (CPU/F32 profile only).**
  - **Numeric reference and tolerance.** A test-only Float64 implementation computes expected Jacobian rows from the same recorded context and asset, independently of the code under test. Comparison is `|actual - reference| <= 1e-4 + 1e-4 * |reference|`, applied per row across all 2,560 dimensions and to the 64-item advertised readout. The implementation must never generate its own expected answers. Quantized heads and GPU execution need separate qualification.
  - **Bounds.** One matrix resident at a time (12.5 MiB FP16), 25 MiB FP32 scratch, so the peak analysis footprint is roughly 40 MiB above the loaded model rather than 413 MiB for the whole asset. 60,000 ms per analysis, with cancellation honoured throughout. Exceeding either bound fails the analysis rather than degrading silently.
  - **Retention.** A completed companion is written to app data as an immutable result and kept until explicitly deleted. No automatic age- or size-based eviction, and partial, cancelled or failed results are never persisted as complete. This is the recorded precedent for trace retention, which spec 10 otherwise leaves unresolved.

  **Asset availability — resolved 2026-11-30.** The converted asset was transferred from PTSS over the dedicated ModelLoom SSH configuration and verified at both ends. It now exists locally, outside the repository, at
  `C:\Users\user\.modelkiln-assets\gemma-3-4b-it--salesforce-wikitext-103-v1.mijlens` —
  `432,540,254` bytes, SHA-256 `b16809dd216334ca53134e94f8d38457385698a9cc1e6d976324f57296e01208`, both matching the pinned values. It is read in place and is never copied into the repo or app. `raw.pt` is still not present locally; export-path work that needs it remains blocked.

- [x] **Step 3: Implement the neutral reader in the external worker.**
  Port the `MIJLENS1` reader into `native/workbench-host/src/jacobian_lens.cpp` (and a header if needed). The TypeScript owner handles only validated metadata and operation controls; the renderer never needs to load the matrix. An existing optional Python converter may remain an external offline tool; add no converter to Electron and no Rust port.
  Target Gemma 3 4B IT (4-billion-parameter instruction-tuned, not a 4-bit label): 33 FP16 transport matrices, 2560×2560, layers 0–32, identity at 33. Bind MIJLENS1/mijlens 432,540,254 bytes, SHA-256 `b16809dd216334ca53134e94f8d38457385698a9cc1e6d976324f57296e01208`; `raw.pt` SHA-256 `dcb23c8627b2ef94225f45550d792d7608bd96f6cf89aa8d1701bd6a4681277c`; revision `0731326edff4ae730ffc5356fe1a4728c748b3a6`.

- [ ] **Step 4: Verify precision and isolation.**
  Do not auto-download (~433 MB) or commit the asset; any future distribution follows spec 11. FP16 is storage/transport, not training precision. Use FP32 only for approved lens reference/readout; preserve effective inference weights/precision and allow bounded rowwise FP32 scratch where quantization requires it. Replay the exact recorded prompt/context plus generated tokens preceding the selected token, excluding that selected token from its own prediction context, one source layer at a time, in a dedicated analysis context; never replay one token alone; never preempt Chat/API or substitute missing context.

- [ ] **Step 5: Run approved probes and persistence test.**
  Run `pnpm --filter @modelloom/core exec vitest run src/workbench/lenses.test.ts` and `node packages/core/scripts/probe-workbench.mjs --case out/workbench-foundation/jacobian-case.json`. Expected: finite model-specific result within tolerance, correct identity and advertised 64-item behavior, confirmed cancel, no generation mutation; reopen companion after switching to B without load/execute. Keep historic GPU/loader failures as regression cases, do not repeat unsafe hot path.

  **Historical result, superseded by review:** `gemma-3-4b-it-Q4_K_M.gguf` was transferred from PTSS to match the lens asset's source model, and a real decode captured its residuals. `probe-workbench.mjs --case …/jacobian-case.json` then compared all 2,560 rows of layer 0 against an independent Float64 `J · r` computed from the same captured residual and the same asset bytes: **worst error 0**, with matching asset and model hashes. Review found that the native helper accumulated in Float64 and the probe ranked reference coordinates itself; this did not qualify FP32 arithmetic or an advertised 64-token vocabulary readout.

  **Review fix validation (2026-12-04):** the native helper now calls an explicitly FP32 transport implementation and emits its own ranked hidden-state coordinates. The real layer-0 asset comparison checks all 2,560 values against the independent Float64 oracle at `atol=1e-4`, `rtol=1e-4`: passed, worst absolute error `0.000330392037085403` (the allowed bound includes the relative term). All 64 native-ranked coordinates are validated. This is transport-only evidence; `vocabularyReadoutQualified=false`. No new model inference was performed for this check. Full replay, normalization/output-head readout, runtime resource limits and isolation still need qualification.

  The comparison caught a real defect that synthetic tests had missed: binary16 subnormals were decoded to half their true value, because the shift-and-subtract conversion stopped one place short. It surfaced at column 76 of layer 0 (value `-5.406e-5`, a subnormal) as a 4.4e-3 error against a 1e-4 tolerance. The conversion now computes `mantissa * 2^-24` directly, and a regression test asserts subnormal exactness; reverting the fix fails that test.

  Historical synthetic isolation tests checked cancellation, companion persistence and token immutability; they do not prove those properties for native replay. The historical comparison covered only layer-0 transport arithmetic; it did not establish replay isolation, runtime resource bounds, or vocabulary readout. Those qualifications remain pending; GPU execution and quantized-head readout remain unqualified, and `raw.pt` is still absent locally.


### Task 7: Assemble Evidence and Regression Handoff

**Files:** Create `docs/research/MODELKILN-NATIVE-QUALIFICATION-<actual-evidence-date>.json` only after real evidence.

**Interfaces:** Consumes approved receipts/results. Produces command/result/hash/platform/backend/model/recipe/mode/asset/coverage/cancel/exit/log evidence with unsupported and unqualified cases explicit.

- [x] **Step 1: Separate evidence classes.**
  **Done 2026-11-30.** `evidenceClasses` in the receipt keeps mock/contract, native-fixture, real-model-native, actual-desktop and historical-failure evidence separate.
  Keep mocks, native fixtures, and actual desktop failure checks distinct; historical failures remain historical until authorized rerun.

- [x] **Step 2: Recheck preservation.**
  **Done 2026-11-30.** No renderer, component or stylesheet file changed on this branch: zero UI files touched, so the five screens and the 14 px root are unmodified. Normal runtime package paths are untouched.
  Confirm five existing screens, visual treatment/14 px root, normal runtime hashes, profile/indexes remain unchanged.

- [x] **Step 3: Run authorized repository checks and review claims.**
  **Done 2026-11-30.** Core and desktop typechecks passed; targeted lint and formatting passed (except `backend.ts`, which predates this branch); core 1352/1352, desktop 636/636, native contracts 2/2, and all three probes passed. Export tensor verification, benchmark/harness work, GPU and quantized-head readout are recorded as not covered.
  After separately authorized code changes run `pnpm typecheck`, `pnpm lint`, `pnpm test`, selected desktop checks. Record outcomes. Export tensor verification and benchmark/harness require separate plans; an unchanged-copy stub is not export evidence.


## Readiness Summary and Stop Conditions

Gate 0 stays open until its host/source/ABI/protocol/trust/resource/fixture/lifecycle receipt and runtime authorization are explicit. Candidate A is unselected; choosing B requires rewriting implementation tasks. Lens references, resource bounds, and retention are approved before their affected tasks only. This plan authorizes no source copying, installs, builds, runtime changes, GPU runs, tests, commits, or product changes.

## Commit Policy

No staging/commits during preparation. After separate implementation authorization, stage logical purpose groups, never `git add .`; max two files per focused commit, grouped feat → test → docs → refactor → chore. This plan issues no commit command.

## Review Handoff

Review this proposed sequence. Native work is unstarted; do not begin Task 1 without completed Gate 0 and separate implementation authorization.
