# 05 — Model Editor and Recipes

**Status:** Approved specification v1.1  
**Approved:** 2026-11-28  
**Updated:** 2026-11-28  
**Amendment scope:** In-memory quantization and runtime preparation  
**Implementation:** Not started

Related specifications: [00 — Product and Spec Index](00-product-and-spec-index.md) · [01 — Feature Migration](01-feature-migration.md) · [02 — Design System](02-design-system.md) · [03 — Navigation and Shared Header](03-navigation-and-shared-header.md) · [04 — Side-Tab Workspace](04-side-tab-workspace.md) · [06 — Benchmark Library and Datasets](06-benchmark-library-and-datasets.md) · [07 — Runs, Results, and Comparisons](07-runs-results-and-comparisons.md) · [10 — Architecture and Persistence](10-architecture-and-persistence.md)

## Scope and visual constraints

Existing ModelLoom screens keep their current layouts, colour tokens, typography, sizing, and workflows. Codex-style geometry and header treatment apply only to new screens and new side-tab surfaces. Changes on existing screens are limited to minimal toolbar buttons or token actions. Do not import the Codex palette, material recipes, or a global 16px root size; the existing ModelLoom root remains 14px. New UI must declare its geometry in pixels and use existing ModelLoom colour tokens.

The source reference is `model-quant` commit `e855b00d0a228db0ec3623852afa58a718f55337` on `feat/mech-interpretability`. The target baseline is ModelLoom `main` commit `c1f859b00a050b6ace14c8ac60011b779d479614`. Source capabilities do not establish that a target adapter exists. Adapter support and the exact quality-equivalence protocol remain unresolved implementation gates.

## Purpose and entry point

The Model Editor provides model inspection, quantization configuration, recipe management, first-class in-memory quantization, optional conversion export, and a path to test a resulting artifact or in-memory recipe through Benchmarks. The Models entry point opens the editor for the same selected artifact. It must not implicitly load that artifact into the active chat or inference runtime.

Editing an artifact or recipe is separate from loading it for inference. The UI must identify the source artifact and any converted artifact distinctly and keep their identities and provenance visible.

## Inspection surface

For supported GGUF artifacts, show available GGUF metadata and grouped layers. Provide tensor search and show each available tensor's shape, precision, byte size, and layer association. Large tensor values must be windowed rather than requiring an unbounded full-value render. Show projector or `mmproj` information only when the inspected artifact and backend expose that capability.

Every displayed value must be identified as one of:

- **Source:** read from the selected artifact or backend.
- **File-converted:** read from a produced converted artifact.
- **In-memory recipe:** the saved recipe revision or immutable snapshot prepared for an in-memory load; this is configuration provenance, not a converted file.
- **Estimated:** calculated before conversion or execution.

Unavailable backend data is shown as unavailable, with the reason when known. A stub or unsupported path must not display zero as if it were a measured value.

## Quantization and recipe editing

The editor supports individual tensor selection, multi-select, bulk patterns, presets, reset, and a preflight summary. The quantization target list comes from the backend's supported-target allowlist. Unsupported targets are disabled or unavailable with a reason; the editor must never silently substitute another target.

Before applying or exporting changes, show affected tensors, excluded tensors, and failures with reasons. Users can review the effective assignments and any profile references before saving or exporting. Preflight must make clear when a requested operation cannot be completed by the connected backend.

A recipe has a stable ID and records its source-artifact fingerprint, schema and revision, creation/update timestamps, tensor assignments, and referenced profiles. Saving creates an immutable revision; subsequent edits apply to a working draft. The editor must provide explicit save, discard, and cancel choices when leaving or replacing a dirty draft.

A queued run or export captures a specific saved recipe revision or an immutable snapshot of the unsaved draft. Later edits cannot change the already queued operation. The captured revision or snapshot identity must be visible from the resulting run or exported artifact.

## In-memory quantization

In-memory quantization is a first-class path, distinct from GGUF export. Its flow is: inspect the source artifact, capture a saved recipe revision or immutable recipe snapshot, validate backend capability and memory admission, explicitly prepare and load the recipe-converted weights in memory, then run a supported test or chat. This path must work without first exporting an intermediate GGUF. Export is a separate, optional action that produces a file artifact.

The `model-quant` reference at commit `e855b00d0a228db0ec3623852afa58a718f55337` contains load-time conversion in `native/cpp/model_surgery_runtime/src/model_surgery_runtime.cpp` (around line 730): it applies recipe target metadata, calls `llama_model_init_from_user`, and converts tensor rows through a callback using `ggml_quantize_chunk`. This is conversion while loading; it does not establish hot-swapping tensors in an already-loaded model. Target adapter support and supported architecture/runtime combinations remain implementation gates. Do not promise support for every architecture or runtime combination.

Keep inference and in-memory conversion in a supervised external runtime package/process, not an in-process DLL in Electron; see [10 — External runtime packages](10-architecture-and-persistence.md#external-runtime-packages) and [10 — Native process isolation and diagnostics](10-architecture-and-persistence.md#native-process-isolation-and-diagnostics). Custom backend code may be needed even when upstream engine libraries remain unchanged, so custom code does not by itself require an upstream fork. The exact implementation and target adapter remain pending.

Preparing an in-memory recipe requires an explicit user action and coordination with the existing runtime owner. Recipe edits do not mutate an active or queued session. Preparing a new recipe requires an explicit new prepare/reload operation; it must not automatically unload a model used by active Chat/API work. If the backend cannot perform the requested in-memory operation, show it as unavailable with the reason when known. Do not fall back to a temporary or intermediate GGUF and label the result in-memory.

Keep **Source**, **File-converted**, **In-memory recipe**, and **Estimated** values distinct. Memory admission must account for the source, conversion buffers, scratch RAM/VRAM, and effective runtime load. A saved recipe persists its configuration and provenance, not RAM pointers or live buffers. After app restart, require an explicit re-prepare; do not automatically replay a prior in-memory load. Verify the tensor types and counts actually loaded against the requested recipe, and do not treat a stub or zero-valued placeholder as verification. On cancellation or failure, clean up owned temporary buffers and RAM/VRAM scratch resources where possible, and report cleanup status. The source artifact remains unchanged.

## Estimates, testing, and export

Keep estimated output size and estimated memory requirements distinct from actual VRAM use and measured performance. Actual VRAM and performance values come from a completed execution and belong with its result record. Unsupported measurements remain unavailable rather than zero.

Users can send the selected artifact and recipe revision to Benchmarks for a baseline comparison. The editor must link to the resulting benchmark setup and result where available; it must not imply that an estimate is a measured benchmark.

Export creates a new artifact by default and does not overwrite the source. Before conversion, validate the configuration and capture an immutable export snapshot. Show conversion and write progress, support cancellation, clean up partial output after cancellation or failure where possible, and verify the completed output before reporting success. Show provenance tying the output to its source and recipe revision/snapshot. After successful verification, offer to add the new artifact to Models.

Quantization is an intentional quality and size tradeoff; the editor must not call quantization lossless. This is separate from the requirement that distributed inference and supported speculative decoding preserve the output quality of the equivalent one-GPU execution. The exact equivalence protocol remains unresolved and is not approved by this spec.

## Acceptance criteria

- A real supported artifact can be inspected, edited, saved, reopened, run through an actual supported benchmark/test via Benchmarks, and exported while the original artifact remains intact.
- Reopening a saved recipe shows the saved immutable revision; later draft edits do not mutate that revision or an already queued run/export.
- Inspection clearly separates source, converted, estimated, and unavailable values.
- Preflight and export report affected, excluded, and failed tensors without silently changing the requested target.
- A supported artifact can be prepared from a recipe and tested or chatted with in memory without creating an intermediate GGUF; the loaded tensor types and counts are verified, and the source remains unchanged.
- Later recipe edits do not alter an active session; a new recipe requires explicit preparation, and app restart does not automatically replay an in-memory load.
- In-memory capability failures are shown as unavailable rather than triggering a file-export fallback; cancellation and failure clean up owned memory resources where possible.
- Export remains an independent optional action from in-memory preparation.
- Existing ModelLoom screen layouts, colours, typography, sizing, and workflows remain unchanged.
