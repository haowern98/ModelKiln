# 08 — Chat and Interpretability

**Status:** Approved specification v1.0  
**Approved:** 2026-11-28  
**Implementation:** Not started

**Prepared amendment:** 2026-11-29 — probability-source clarification and proposed Jacobian Lens qualification; approved base preserved.

Related specifications: [00 — Product and Spec Index](00-product-and-spec-index.md) · [01 — Feature Migration](01-feature-migration.md) · [02 — Design System](02-design-system.md) · [03 — Navigation and Shared Header](03-navigation-and-shared-header.md) · [04 — Side-Tab Workspace](04-side-tab-workspace.md) · [05 — Model Editor and Recipes](05-model-editor-and-recipes.md) · [07 — Runs, Results, and Comparisons](07-runs-results-and-comparisons.md)

## Scope and visual constraints

Preserve the existing Chat UI, history, runtime, and store. Existing ModelLoom screens keep their current layouts, colour tokens, typography, sizing, and workflows. Codex-style geometry and header treatment apply only to new screens and new side-tab surfaces; changes on existing screens are limited to minimal toolbar buttons or token actions. Do not import the Codex palette, material recipes, or a global 16px root size; the existing ModelLoom root remains 14px. New UI must declare its geometry in pixels and use existing ModelLoom colour tokens.

The source reference is `model-quant` commit `e855b00d0a228db0ec3623852afa58a718f55337` on `feat/mech-interpretability`. The target baseline is ModelLoom `main` commit `c1f859b00a050b6ace14c8ac60011b779d479614`. Runtime trace and logit capabilities must be confirmed from the selected backend; source UI alone is not evidence. The exact distributed-inference quality-equivalence protocol remains unresolved.

## Trace entry points and capture behavior

Provide trace access from a new tab, an available tool action, a selected token or response, an evaluation sample with trace data, and a saved trace. Keep existing chat and history behavior intact; new controls are limited to the smallest necessary toolbar or token actions on existing surfaces.

Trace capture is off by default. Before generation, the user may request a trace only when the selected runtime advertises the required capability. Do not invent a trace after generation or imply that unsupported runtimes captured data. Regeneration creates a new generation and trace record; it never overwrites the previous one.

Each trace identifies the model and recipe revision, runtime and trace format, generation run, prompt and generated positions, token IDs and displayed text, available layers/candidates, and capture limits. Token identity must retain token IDs; text alone is not a stable token reference. Trace metadata must describe actual captured context and coverage, not a mock or inferred reconstruction.

Generation-time Logit capture remains governed by the opt-in, before-generation policy above. A separately requested post-generation replay is a new analysis; it does not retroactively claim capture during the original generation and must identify its replay source and any missing or incomplete inputs.

## Logit Lens and trace inspection

For captured and supported data, Logit Lens presents available token/layer predictions, top-N candidates, logits, probabilities when valid, a heatmap, generated-token outline, and selected-token details. Label logits as raw/pre-sampling or transformed, as applicable, and label each probability by its normalization basis. A runtime may compute or capture a full-vocabulary softmax and store only top-K rows; those values remain full-vocabulary probabilities only when the full-vocabulary normalization was actually used. Top-K logits alone do not recover the full-vocabulary denominator. When probabilities are normalized only over displayed candidates, label them as candidate-set probabilities. Raw logits are not a post-sampler distribution. Do not fabricate missing probability values or imply that they describe the sampling distribution. If the probability basis cannot be verified from captured data, disable that view and explain why.

Intermediate predictions are diagnostic observations, not proof of causal reasoning. This specification does not add sparse autoencoders, activation patching, or attention analysis as new features.

Trace Inspector shows trace metadata, token and layer coverage, capture limits, and errors. When a trace has gaps, the inspector reports exactly which requested or expected data is missing rather than filling it with fabricated values.

## Proposed Jacobian Lens amendment

This amendment is prepared for review and is not approved or implemented. Jacobian Lens would appear adjacent to Logit Lens in the same interpretation document and existing contextual side workspace. It would share stable token-ID selection while keeping a distinct method and analysis ID. It adds no rail destination, launcher “Open tools” card, or header redesign; see [Side-tab workspace](04-side-tab-workspace.md).

Run an analysis only after an explicit user request or an explicitly pre-armed post-save analysis. Restoring state or opening a tab must not execute it. Do not blindly copy automatic-detach behavior from the source prototype.

An exact-replay claim requires the verified original prompt and generated token IDs, tokenizer and template, canonical rendered messages, source model artifact, effective recipe and verified tensor receipt, runtime build, and the captured settings/context needed to reproduce the run. If any required input is missing or the current selection no longer binds to that captured source, report the missing or mismatched binding and do not claim exact replay. A source Logit top-64 capture cannot reconstruct omitted raw residuals. Support only a correctly matched model, layer, recipe, backend, and Lens asset; reject stale or unknown bindings with a reason.

The learned asset computes `J*h` and requires the architecture-correct final normalization and head. Its output is diagnostic; it is not a causal explanation or proof of inference-quality parity.

Record each asset's source artifact SHA, converted-asset hash, format, converter revision, calibration Hugging Face dataset revision, layer convention, and dtype. Convert raw `.pt` assets only through a controlled offline tool; Electron must not acquire a Python/PyTorch dependency. Do not automatically download large assets. Manage external assets with origin, digest, and model compatibility metadata, and do not assume license clearance.

Replay one source layer at a time. FP32 transport/readout arithmetic is a candidate approach; the inspected learned matrices are stored as FP16. Their storage dtype does not establish the original fitting precision. Preserve the selected model weights and effective inference precision. CPU, RAM, VRAM, disk, deadline, and cancellation bounds require approval before runtime implementation. Do not copy all matrices into the live chat graph.

Run analysis in the supervised external backend through the same authoritative owners. It must not mutate, block, or borrow active Chat/API context or preempt model load or generation. Use a dedicated analysis context or explicitly approved resource admission; do not fall back to Electron or reuse the current chat context. An analysis failure must not change the stored response, ordinary trace or Logit record, status, or chat. Backend crashes still affect sessions actually owned by the crashed process, under [Architecture and persistence](10-architecture-and-persistence.md#native-process-isolation-and-diagnostics); do not imply crash immunity. Native package readiness is covered by the proposed [Native Backend Readiness](13-native-backend-readiness.md) specification.

Persist an immutable companion analysis result, distinct from the generation trace, with model, recipe, tokenizer, template, context, settings, input-token record, Lens asset, runtime, and analysis-format identity. Partial, cancelled, or failed results are not complete. Loading a saved result is idempotent and independent of the current model. Trace-retention numbers remain unresolved as specified in [Architecture and persistence](10-architecture-and-persistence.md#deletion-export-and-retention).

## Selection and states

Selections refer to stable trace, generation, token-ID, and layer identities. Changing the active model, chat, or result must not silently retarget an existing selection. If the selected object is no longer available or compatible, keep the selection context and show its unavailable or incompatible state.

Provide explicit empty, no-response, disabled, unsupported, loading, missing, incompatible, partial, and error states. Explain whether a state is caused by runtime capability, absent captured data, a stale reference, or an execution failure when that information is available.

## Acceptance criteria

- Existing Chat UI, history, runtime, and store behavior remain intact; trace is off unless requested and supported before generation.
- Trace views use records from the actual generation or evaluation context and preserve token IDs, model/runtime identity, and capture coverage.
- Regeneration creates a separate trace record, and changing models or chats cannot silently retarget a selected trace element.
- Probability labels identify the actual normalization basis: full-vocabulary probabilities may be retained for top-K rows, while normalization over displayed candidates is labeled candidate-set; unavailable values are not fabricated, and raw logits are not labeled as a post-sampler distribution.
- Unsupported and partial capabilities have visible states, and diagnostic intermediate predictions are not described as causal explanations.
