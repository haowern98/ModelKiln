# Architecture and Persistence

**Status:** Approved specification v1.1  
**Approved:** 2026-11-28  
**Updated:** 2026-11-28 — external runtime packages, load-time recipe conversion, and native crash isolation.  
**Implementation:** Not started

**Prepared addendum:** 2026-11-29 — [Native backend readiness](13-native-backend-readiness.md) records recovered lens source and proposed qualification gates; adapter/ABI selection remains unapproved.

This specification preserves ModelLoom's renderer-to-native boundary while defining the ownership and recovery behavior ModelKiln needs for recipes, jobs, results, traces, and datasets. The contracts below are proposed for future implementation. Approval of this specification does not resolve native adapter selection or authorize security-sensitive implementation.

## Process and UI boundary

Retain the existing flow: React renderer → typed preload → Electron main process → core service → supervised external native backend. Core mediates ownership and commands; the workbench engine executes in its separately supervised process. The renderer must not receive unrestricted native execution or filesystem access.

**User stack clarification: 2026-11-29.** The target remains the existing Electron application: React renderer, typed preload, Electron main process, and TypeScript/Node core ownership. Do not introduce a Tauri application or new Rust host/toolchain. Treat source Tauri/Rust code as historical evidence; port required behavior into core TypeScript and separately managed native C++ code. Native engines/tools must remain in managed external packages and execute in a supervised child process; do not load them into Electron main, a renderer, or a core utility process. A standalone owned C++ worker or a compatible existing C++ runtime extension remain candidate backend strategies, and neither is approved. Their concrete API/ABI, process protocol, runtime/model compatibility matrix, and existing package, trust, resource, isolation, and failure gates still require evidence and approval. The unresolved decision is the native integration contract and compatibility, not Rust versus Electron.

## External runtime packages

Follow ModelLoom's established separation between the desktop installer and separately installed runtime archives. The ModelLoom reference location is `%USERPROFILE%\.modelloom\runtimes`; ModelKiln must use a managed per-user runtime/tool directory outside its application installation and outside `app.asar`, consistent with its distinct writable profile. Do not select or write a new fixed path into the original ModelLoom profile as part of this specification change. The exact ModelKiln root remains an implementation decision within that separation rule.

Keep feature-specific inference, quantization, and tracing engine executables, DLLs, and runtime dependencies in versioned external packages. Do not statically link the workbench engine into the desktop app as a substitute for external installation. This requirement concerns workbench engines/tools; it does not ban Electron's own required libraries or existing application helper bindings.

Reuse the existing runtime catalog, signed metadata verification, archive/content integrity checks, version selection, and approved-build compatibility controls. Do not redesign trust policy, enable arbitrary DLL loading, or assume that any newly published runtime is compatible without app policy and qualification evidence. Packages and capabilities must identify the required loader API/ABI and backend versions.

Reuse normal compatible ModelLoom runtime builds where they support the requested operation. Provide separate external tools/workbench backend packages when required. Keep existing installed normal runtimes unchanged; do not patch them in place or substitute their DLLs silently. Investigate existing upstream interfaces before requiring an engine fork. If a feature ultimately needs an instrumented engine, distribute it as an identified, separately verified compatible package, with explicit capability support and no overwrite of the normal package.

## In-memory recipe execution

In-memory quantization applies an immutable recipe snapshot while preparing/loading a model, converts the necessary tensor data in memory, and runs supported inference/tests without first writing an intermediate GGUF. Custom loader/conversion code may be needed even when the selected upstream engine libraries are unchanged. Public source declarations do not prove the installed binary's capability; verify the selected package's APIs, formats, backend, and model architecture.

Capture the source artifact hash, recipe revision/snapshot, backend package identity, requested assignments, and verified effective loaded tensor types. Perform admission checks for source/conversion buffers, scratch RAM/VRAM, and the effective runtime load. Keep estimates distinct from actual measurements and report unsupported conversion combinations honestly.

Preparing a new recipe-backed model is an explicit operation through the existing runtime owner and scheduling policy. Do not imply live mutation of an already-loaded model, silently unload active Chat/API work, or replace in-memory conversion with a hidden temporary-file export. Failed preparation and cancellation release owned resources once cleanup is confirmed; uncertain cleanup remains visible and blocks unsafe reuse.

Persist recipe/configuration/provenance references, not process pointers or the RAM-resident model. After restart or backend loss, the user explicitly prepares/reloads a new session; restoration does not replay conversion or generation automatically.

## Native process isolation and diagnostics

Physical library location alone does not provide crash isolation. In-memory conversion, inference, and tracing must execute in the supervised external native backend. Do not move the engine into Electron main or a renderer to obtain direct access to its memory.

For an isolated unexpected native backend exit:

- The desktop UI remains open and responsive, retaining its navigation and editor context.
- The affected runtime/session is unavailable; related work becomes failed or interrupted with its known outcome. Partial results never become success.
- The supervisor records the exit, distinguishes expected stop/cancellation from a crash, and confirms owned cleanup before admitting replacement work.
- Logs remain accessible through the existing logging surface or its minimal integration, with correlation to the job/session/operation and backend package/build.
- Retry/reload is explicit and creates a new operation identity. Do not silently replay work or claim the dead session was restored.

Reuse ModelLoom's supervision and bounded diagnostic pipeline. The diagnostic owner/sink must outlive the failing native child. Retain timestamps, backend identity, available exit code/signal, and diagnostic output captured before exit, while preserving existing redaction and bounded-output rules. Credentials and prompt/response content must not be added to ordinary runtime logs. Missing diagnostics remain missing; logs do not guarantee a complete stack trace or crash dump. A diagnostic write failure must not terminate the UI or alter runtime admission/cleanup.

These are isolated backend-failure requirements, not a claim of immunity to an OS, driver, or whole-system failure. Existing [runtime exit handling](../../../packages/core/src/hosts/real-engine.ts), [runtime supervisor](../../../packages/core/src/runtime/supervisor.ts), and [diagnostic pipeline](../../../packages/core/src/hosts/runtime-diagnostics.ts) are the integration references; their existence does not establish that the new backend has passed these tests.

## Ownership and proposed contracts

There must be one owner for each model registry, runtime, recipe, job, result, trace, and dataset. A screen may present or adapt an owner's data but must not create a competing source of truth.

For future implementation, use typed command, event, and result contracts across the preload boundary. A job has a stable identifier, ordered progress event sequence, explicit cancellation acknowledgement, and a terminal state. After restart, stale events must not be applied to the current UI. Validation failures, unavailable capabilities, cancellation, and runtime failures must be distinguishable. These are behavioral contract requirements, not approved type declarations or an implementation choice.

Expose backend capability and failure information through those contracts; do not let screens infer in-memory loading or tracing support from a filename alone. See [run identity and outcomes](07-runs-results-and-comparisons.md).

Proposed Jacobian Lens work is addressed in the [native-readiness addendum](13-native-backend-readiness.md) with [Chat and Interpretability](08-chat-and-interpretability.md): isolated replay and separate companion persistence, with no silent reuse of current Chat/API context.

## Persisted state and restoration

Persist navigation state, modes, window widths, document references, recipe revisions, manifests, results, trace references, and dataset records. Restoration returns the user to the saved context; it must not execute an action, start a job, or silently select a different referenced item. If a saved reference is missing or incompatible, report that fact and preserve the rest of the recoverable state.

ModelKiln must use a distinct writable profile. It must not modify ModelLoom's original settings, history, runtime installation records, credentials, cache, or jobs. An explicitly selected GGUF path may be reused read-only. Importing application state copies it with provenance rather than taking ownership of or mutating the source. Sharing a runtime cache remains unresolved and must not be assumed automatic.

## Deletion, export, and retention

- If a source model or dataset is removed, preserve completed results and their provenance, marking the source reference as missing.
- Deleting a recipe must retain the recipe snapshot associated with completed runs.
- Deleting a run must not delete separately saved traces.
- Exports must disclose whether prompt and response traces are included.
- Trace persistence is required. Its default retention period and storage limits remain unresolved and must be approved before implementing those policies.

Existing security invariants for authentication, network access, signing, and process boundaries remain in force. This document does not define new trust, authorization, key, or signing behavior.

## Acceptance criteria

- Each state domain has one owner and a clear process boundary.
- Feature-specific runtime/tool binaries live in verified versioned packages outside the desktop app; native execution occurs in a supervised external process. Both boundaries are verified separately.
- Supported in-memory recipe execution works without intermediate GGUF export, verifies effective tensor types, and retains the original artifact unchanged.
- Unexpected native backend termination leaves the desktop responsive, marks affected work/session unavailable or failed/interrupted, and retains accessible correlated redacted diagnostics without claiming unavailable stack traces.
- Cancellation, restart, stale events, failures, and unavailable references are represented truthfully.
- Restoring a workspace does not start work or substitute a different model, dataset, recipe, or run.
- ModelKiln writes only to its distinct profile; explicit GGUF reuse is read-only, and imported state retains provenance.
- Source removal, recipe deletion, run deletion, export disclosure, and trace retention follow the rules above.
- Native implementation waits for approval of its native adapter choice. Trace-persistence policy work waits for approval of its default retention period and storage limits.

## Related specifications

[Feature migration](01-feature-migration.md) · [Model editor and recipes](05-model-editor-and-recipes.md) · [Benchmark library and datasets](06-benchmark-library-and-datasets.md) · [Runs, results, and comparisons](07-runs-results-and-comparisons.md) · [Cluster API and Settings](09-cluster-api-and-settings.md) · [Repository and upstream sync](11-repository-and-upstream-sync.md)

## Governing UI rule

Preserve existing ModelLoom Chat, Cluster, Models, API, and Settings screen layouts, colors, tokens, typography, 14 px root font size, sizing, workflows, and architecture. Use a Codex-style layout or header only on a new screen or new auxiliary surface. Limit changes to existing screens to minimal button or token-link actions; no broad refactor or redesign is permitted. Reuse the ModelLoom color palette for all new UI; do not copy Codex colors, gradients, backdrops, or shadows by reference, and do not change the global root font size to 16 px.
