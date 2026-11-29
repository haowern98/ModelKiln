# Validation and Release Acceptance

**Status:** Approved specification v1.1  
**Approved:** 2026-11-28  
**Updated:** 2026-11-28  
**Implementation:** Not started

**Prepared amendment:** 2026-11-29 — probability-source clarification and proposed Jacobian Lens qualification; approved base preserved.

Release acceptance covers the complete user workflows, screen-specific visual rules, truthful failure states, and output-quality parity. Existing ModelLoom screens are evaluated against their ModelLoom baseline. New screens and auxiliary surfaces use approved Codex geometry where specified, while retaining the ModelLoom palette.

## Visual acceptance matrix

For each retained screen, compare against the ModelLoom baseline: Chat, Cluster, Models, API, and Settings layouts, colors, design tokens, typography, 14 px root font size, sizing, workflows, and architecture must remain intact. Only explicitly scoped minimal button or token-link actions may change an existing screen, and those changes require functional and UI regression coverage. No broad refactor or redesign is permitted.

For each new screen or side tab, compare layout and geometry to its approved mockup and shared Codex-style components, while using the ModelLoom color palette. Do not copy Codex colors, gradients, backdrops, or shadows by reference. New shared geometry may use a 46 px header and 52 px rail; those measurements apply to new shared components and do not require replacing the existing rail. The new header has no Share action. Existing controls are not removed merely because they are absent from a new-surface reference.

Capture the reference states at consistent window size, zoom, DPI, and font configuration: normal two-tab view, hidden side tab, full-content view, expanded launcher, and narrow layout. Where a declared geometry token is being compared, the tolerance is at most 1 CSS pixel under matched conditions. Do not claim pixel identity for unmeasured native rendering.

The mockup set covers trace views; retained Models; new Model Editor, Recipes, Bench Library, and Eval Results screens; existing Chat with the new Lens surface; existing Cluster with the new profiling side tab; retained API and Settings; and the new tab. Retained screens are not redesigned.

## Functional acceptance

Exercise complete, real workflows: import and inspect a model; edit a recipe, run a test, and export; prepare and run a benchmark and inspect its result; compare results and sample outputs; inspect traces; place work and observe load generation; operate the API with jobs; restart and restore state; and verify cancellation and failures. Mocks alone do not satisfy native or end-to-end acceptance.

Verify keyboard focus, accessibility, text scaling, missing and incompatible references, queued work, out-of-memory failures, cancellation acknowledgement, crash recovery, stale events, malformed persisted state, light theme, and reduced motion where the surface supports them. Unsupported capabilities and unavailable data must be labeled honestly.

## Proposed Lens qualification checks

These qualification checks are proposed for review and are not approved or implemented. They cover post-generation replay analysis separately from generation-time trace capture. Existing regular quality checks remain unchanged. Define and approve the numerical reference procedure and tolerance before running numerical acceptance tests; this amendment sets no timing or resource limits, runtime protocol or ABI, or security decision.

- Reject missing, malformed, corrupt, tampered, wrong-dimension, wrong-model, wrong-layer, wrong-recipe, and wrong-Lens-asset inputs with a specific binding reason.
- Exercise prompt and token-position binding, including BOS handling, reasoning markers, template rendering, truncation, and generated-token positions. Check the FP16 learned-matrix and FP32 transport/reference path against the approved numerical procedure once defined.
- Include a finite in-vocabulary output case with vocabulary size 64 only when the selected runtime actually advertises 64; do not assume a universal candidate count.
- Verify final-identity-layer semantics separately from ordinary final-readout semantics.
- Confirm immutable result A remains unchanged after analysis with model, recipe, or context B.
- Verify cancellation acknowledgement and bounded cancellation behavior after approved limits exist; exercise native crash diagnostics and confirm active-chat work is not preempted and source context is unchanged. Apply the actual session-ownership effects from [Architecture and persistence](10-architecture-and-persistence.md#native-process-isolation-and-diagnostics); do not claim the app is immune to crashes.
- Exercise LoRA, output-scale, and graph-shape combinations against each method’s advertised compatibility matrix, rejecting every unsupported combination. Confirm that a fixed-ID analyzer does not sample and does not establish numerical quality parity.
- Include the historical hot-all-matrix regression as an explicit failure case. The uncommitted `C:/p2-jlens-regression` prototype and its historical GPU and loader failures were not rerun for this amendment.
- Verify external asset integrity, origin/digest and converter provenance, and that no engine DLLs or backend package are placed in Electron or `app.asar`.
- Reopen saved companion results without loading a model or automatically replaying analysis.

## Output-quality parity

Any multi-device or speculative execution path must produce the same output quality as the one-GPU baseline using the same model artifact, tokenizer, precision, effective configuration, and runtime conditions. Speculative decoding may use only methods that do not require a draft model, such as lookahead or Jacobi decoding, and must not reduce output quality. Preserve baseline greedy semantics and sampling distribution. Equal benchmark scores alone do not establish parity; universal bitwise identity is not claimed.

The exact protocol for greedy, sampled, and numerical parity remains unresolved and must be approved before changing a distributed or speculative decode path. Quantization's intentional compression effect is separate from execution parity. Migration does not authorize lossy execution behavior.

## Runtime packaging, in-memory conversion, and isolation acceptance

Inspect the packaged application archive and installer inputs to confirm that no workbench feature-engine DLLs, executables, or backend package are baked into the application or `app.asar`. Electron's required native dependencies and existing application helper modules are permitted. Install quantization and tracing native files outside the application using the existing package verification policy, then check their recorded package versions and capability manifest. Passing a source capability check does not replace a real test of the capability.

For in-memory quantization, run a supported test or chat recipe that loads and converts the model without exporting an intermediate GGUF or silently falling back to another path. Verify the source artifact hash is unchanged and verify the effective output tensors. Exercise RAM, VRAM, and scratch-space preflight; cancellation and cleanup; and the truthful out-of-memory state. Do not claim that this operation hot-mutates an already loaded model.

Verify external physical package placement and backend process isolation as separate acceptance checks, following [Architecture and persistence](10-architecture-and-persistence.md#external-runtime-packages) and [its process-isolation requirements](10-architecture-and-persistence.md#native-process-isolation-and-diagnostics). The in-memory conversion backend must run outside the main and renderer processes. In an approved test environment, deliberately exercise both unexpected termination of the owned backend and a separate native failure case. These are future acceptance checks; this specification does not authorize or perform termination or failure injection now.

For those failures, confirm the application remains responsive, retains the last conversation context, marks the active job failed or interrupted rather than passed, and marks the affected session unavailable. Make logs accessible with timestamps and available backend build, run, session, operation, exit-code, signal, and captured diagnostic details. Redact credentials. Do not promise a full stack dump. Expected cancellation must not be reported as a crash. An explicit reload and retry may start a fresh operation; never automatically replay the interrupted operation. Do not claim immunity from GPU-driver or operating-system crashes.

## Release acceptance

For each feature, require the inventory view, backend tests and behavior, a real workflow, truthful failure handling, and provenance to agree. Product implementation and release remain separate from approval of these specifications. An unresolved decision blocks only implementation that depends on it; it does not change the approved scope of these specification files.

## Related specifications

[Product and spec index](00-product-and-spec-index.md) · [Navigation and shared header](03-navigation-and-shared-header.md) · [Side tab workspace](04-side-tab-workspace.md) · [Chat and interpretability](08-chat-and-interpretability.md) · [Cluster API and Settings](09-cluster-api-and-settings.md) · [Architecture and persistence](10-architecture-and-persistence.md) · [Repository and upstream sync](11-repository-and-upstream-sync.md) · [Native Backend Readiness](13-native-backend-readiness.md)

## Governing UI rule

Preserve existing ModelLoom Chat, Cluster, Models, API, and Settings screen layouts, colors, tokens, typography, 14 px root font size, sizing, workflows, and architecture. Use a Codex-style layout or header only on a new screen or new auxiliary surface. Limit changes to existing screens to minimal button or token-link actions; no broad refactor or redesign is permitted. Reuse the ModelLoom color palette for all new UI; do not copy Codex colors, gradients, backdrops, or shadows by reference, and do not change the global root font size to 16 px.
