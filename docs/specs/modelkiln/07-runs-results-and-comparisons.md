# 07 — Runs, Results, and Comparisons

**Status:** Approved specification v1.1  
**Approved:** 2026-11-28  
**Updated:** 2026-11-28  
**Amendment scope:** Runtime packaging and native backend crash isolation  
**Implementation:** Not started

Related specifications: [00 — Product and Spec Index](00-product-and-spec-index.md) · [01 — Feature Migration](01-feature-migration.md) · [02 — Design System](02-design-system.md) · [03 — Navigation and Shared Header](03-navigation-and-shared-header.md) · [04 — Side-Tab Workspace](04-side-tab-workspace.md) · [05 — Model Editor and Recipes](05-model-editor-and-recipes.md) · [06 — Benchmark Library and Datasets](06-benchmark-library-and-datasets.md) · [08 — Chat and Interpretability](08-chat-and-interpretability.md) · [10 — Architecture and Persistence](10-architecture-and-persistence.md)

## Scope and visual constraints

Existing ModelLoom screens keep their current layouts, colour tokens, typography, sizing, and workflows. Codex-style geometry and header treatment apply only to new screens and new side-tab surfaces. Changes on existing screens are limited to minimal toolbar buttons or token actions. Do not import the Codex palette, material recipes, or a global 16px root size; the existing ModelLoom root remains 14px. New UI must declare its geometry in pixels and use existing ModelLoom colour tokens.

The source reference is `model-quant` commit `e855b00d0a228db0ec3623852afa58a718f55337` on `feat/mech-interpretability`. The target baseline is ModelLoom `main` commit `c1f859b00a050b6ace14c8ac60011b779d479614`. Native adapter support and the precise inference-equivalence protocol remain unresolved implementation gates where they have not been verified.

## Immutable run record

Every run has an immutable queued manifest plus separate append-only execution observations. At queue time, capture the intended configuration, including the model/recipe snapshot and effective requested settings. Append actual execution observations as they become available; do not silently rewrite the queued configuration to match later selections or observations. Preserve the distinction between intended and actual values.

The manifest identifies the artifact mode as exactly one of **ORIGINAL artifact**, **EXPORTED artifact**, or **IN_MEMORY_RECIPE**. Capture the source artifact identity and hash. When the run uses a recipe, capture its full identity: recipe ID, schema/revision or immutable snapshot identity, and source fingerprint; for an ORIGINAL artifact run without a recipe, record recipe identity as not applicable. For an exported artifact, record its file identity and hash only when that file exists and has been verified. An in-memory recipe has no exported-GGUF hash; do not invent one or represent an in-memory load as a GGUF artifact. Record requested and verified loaded tensor types/counts, backend/runtime package identity and version, reported capabilities, and actual settings alongside the existing tokenizer and prompt/template; benchmark, dataset, harness, and scorer versions; effective benchmark and generation configuration; seed and sampling settings; placement; execution environment; and application version.

The run interface reports these states: `queued`, `preparing`, `running`, `cancelling`, `succeeded`, `failed`, `cancelled`, and `interrupted`. Leaving or closing a result view does not cancel its run. Cancellation remains pending until the execution owner acknowledges it and releases resources. Distinguish an expected process stop acknowledged for cancellation from an unexpected native backend crash.

A native backend process exit must not take down the ModelLoom UI. Mark affected jobs failed or interrupted with the known reason, clear the loaded session, and show that the session is unavailable. Surface a link to the relevant existing logs. Capture correlated run, session, operation, and backend identity/version, timestamp, exit code or signal when available, and redacted diagnostic output when captured; do not assume a stack dump exists. A partial execution must never be reported as complete. Do not automatically retry or replay after a crash; an explicit retry creates a new run or operation record.

The external runtime package/process boundary is defined in [10 — External runtime packages](10-architecture-and-persistence.md#external-runtime-packages); native child supervision and diagnostics are defined in [10 — Native process isolation and diagnostics](10-architecture-and-persistence.md#native-process-isolation-and-diagnostics).

## Queue and resource ownership

The approved initial proposal serializes conflicting jobs under one visible resource owner and queue. Do not silently preempt an existing generation, or unload a model used by active Chat/API work to start a benchmark. Pause/resume is available only if the backend supports it. Cancellation and completion must release owned resources and clean up temporary state where possible; the run record retains the outcome and cleanup status.

The initial policy is nonpreemptive and serializes conflicting jobs; no job may silently preempt active work. Future interactive priority, any explicit preemption support, and out-of-memory recovery details remain unresolved. The UI must expose queued and blocked work truthfully and must not imply unsupported pause or preemption capabilities.

## Results

Persist results under Benchmarks and provide links to the corresponding model and recipe revision in the Model Editor. Persist the recipe snapshot/configuration and provenance, not RAM pointers or the live in-memory model. A historical result describes its run and does not imply that the same model remains loaded in the current session. A result shows its score with definition and units, completed task counts, performance and memory metrics when measured, missing-data reasons, full run configuration and provenance, per-sample records when available, and logs or diagnostics. Partial work is explicitly labeled partial; missing metrics are unavailable rather than zero.

Only compute a summary or aggregate when its definition is supported by the benchmark. Do not add a headline aggregate over incompatible, partial, or missing results. Each displayed score includes its benchmark/dataset identity, units, and direction of improvement where known.

## Comparisons and baselines

Allow a result to be marked as a baseline and show deltas with units and direction. Before comparing, surface differences in model artifact, recipe revision, subset, prompt/template, scorer, sampling configuration, runtime/precision, hardware, and other recorded fields that affect interpretation. A comparison must not imply equivalence when these differ, and must not silently hide mismatch warnings or synthesize a cross-benchmark aggregate.

## Acceptance criteria

- A queued run retains the exact model and recipe snapshot it was created from, even after the user edits current selections.
- Results and manifests survive app restart; removed or missing artifacts are identified while historical results remain visible.
- Navigation away from an active job does not stop it. Cancellation is reported only after acknowledgement and resource release.
- A crash or partial execution never becomes a success, and no run is automatically replayed as if it were the original.
- A native backend crash leaves the application responsive, marks affected work failed or interrupted with available correlated diagnostics, clears the loaded session, and never marks partial work complete.
- Expected cancellation stops are distinguishable from unexpected crashes; retry is explicit and creates a new record.
- Logs omit credentials and model text by default.
- Comparison warnings explain relevant configuration differences; scores, units, partial status, and provenance remain visible.
