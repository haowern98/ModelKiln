# 06 — Benchmark Library and Datasets

**Status:** Approved specification v1.0  
**Approved:** 2026-11-28  
**Implementation:** Not started

Related specifications: [00 — Product and Spec Index](00-product-and-spec-index.md) · [01 — Feature Migration](01-feature-migration.md) · [02 — Design System](02-design-system.md) · [03 — Navigation and Shared Header](03-navigation-and-shared-header.md) · [04 — Side-Tab Workspace](04-side-tab-workspace.md) · [05 — Model Editor and Recipes](05-model-editor-and-recipes.md) · [07 — Runs, Results, and Comparisons](07-runs-results-and-comparisons.md)

## Scope and visual constraints

Existing ModelLoom screens keep their current layouts, colour tokens, typography, sizing, and workflows. Codex-style geometry and header treatment apply only to new screens and new side-tab surfaces. Changes on existing screens are limited to minimal toolbar buttons or token actions. Do not import the Codex palette, material recipes, or a global 16px root size; the existing ModelLoom root remains 14px. New UI must declare its geometry in pixels and use existing ModelLoom colour tokens.

The source reference is `model-quant` commit `e855b00d0a228db0ec3623852afa58a718f55337` on `feat/mech-interpretability`. The target baseline is ModelLoom `main` commit `c1f859b00a050b6ace14c8ac60011b779d479614`. Catalog presence, source UI support, frontend wiring, and a real scored native run are distinct evidence states. Adapter and benchmark equivalence details remain unresolved where not yet verified.

## Benchmark library

Benchmarks is a first-class rail destination with the approved new-screen header. Page content begins below the header. Present a searchable, filterable catalog in grouped, spacious rows modeled on the approved plugins-browser pattern: benchmark name, icon, short description, readiness status, and a clear action. Do not use one oversized card per benchmark.

Each catalog record has a stable benchmark ID and records its version, category, modality, dataset revision, harness and scorer versions, model/runtime capability requirements, execution environment, license/access information, supported configuration fields, and readiness status. Missing or unverified fields must be identified as such rather than inferred from a catalog listing.

The initial source-coverage inventory includes GPQA Diamond, HumanEval, TerminalBench, MMMU-Pro, MMLU-Pro, MMLU Redux, SuperGPQA, ClawEval, and standard perplexity sets. This is a source-only inventory until target support is verified; it does not mean every entry is runnable. Initial end-to-end runnable candidates are GPQA Diamond, HumanEval, TerminalBench, MMMU-Pro, and recipe evaluation. The candidate list must be inventoried against the actual backend and each claimed runnable benchmark must complete a real scored run. Catalog-only presence does not count as completion. Do not silently omit source features from the inventory or present source-only entries as executable.

The visible status must distinguish source integration, frontend/native integration, and real test evidence. A source implementation or frontend control alone is not evidence of a working native execution path.

## Readiness and dataset lifecycle

Show dataset, harness, execution environment, and model readiness as separate states. Each component reports one of `not prepared`, `preparing`, `ready`, `blocked`, `unavailable`, or `failed`, with a reason and next action when applicable. A benchmark is runnable only when its required components are ready and the selected model/runtime supports it.

Dataset metadata may be present even when the contents are not bundled. Provide truthful download and import flows with cancellation, content hash and revision, preview, storage and disk-use information, removal, repair, and offline state. Restricted or licensed access must be described accurately; do not imply that access has been granted or that data is locally available when it is not.

Removing a dataset must preserve historical run results and manifests. If a historical run references removed contents, retain the recorded result and show that the referenced dataset payload is unavailable. Do not replace missing contents or scores with fabricated data.

Code-execution benchmarks, including TerminalBench, require an isolated supported execution environment. They must not execute benchmark code on the host as a substitute. The exact TerminalBench native integration remains pending the native architecture decision.

## Benchmark configuration

Persist the selected model artifact and hash, recipe revision or immutable draft snapshot, benchmark version, dataset revision, subset, sample limit, few-shot count, prompt/template, seed, sampling settings, and benchmark-specific options in the run configuration. Label subset and sample-limited results as such; they must not be presented as full-dataset scores.

## Acceptance criteria

- Every listed source benchmark has an inventory record and an honest, component-specific readiness state.
- Dataset setup reports licensing/access, content revision and hash, storage needs, progress, and failures accurately; removal leaves historical results intact.
- Each benchmark claimed as runnable completes a real scored run in its supported environment, with no host execution fallback for code benchmarks.
- The catalog distinguishes source-only, UI/native integration, and executed evidence, and never treats catalog presence as completion.
