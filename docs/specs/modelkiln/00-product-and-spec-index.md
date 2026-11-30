# ModelKiln product and specification index

**Status:** Approved specification v1.1  
**Approved:** 2026-11-28  
**Updated:** 2026-11-28 — in-memory quantization, external runtime packages, and native crash isolation.  
**Implementation:** Not started; this change records specifications only.

**Prepared addendum:** 2026-11-29 — native-source recovery and proposed Jacobian Lens/backend preparation; approved base preserved.

## Governing preservation rules

ModelKiln extends ModelLoom. Preserve existing functionality, components, architecture, and behaviour by default.

The user's final clarifications take precedence over the earlier chat drafts, mockups, and Codex reference:

- Existing Chat, Cluster, Models, API, and Settings screens keep their current layouts, headers, typography, sizing, colours, and workflows.
- ModelLoom's existing background, surface, text, border, accent, selection, hover, and status colours remain unchanged in both themes. New screens and side tabs reuse the existing tokens.
- The approved Codex-style layouts, typography, spacing, and new shared header apply to new workbench screens and new side-tab surfaces only.
- Existing screens receive only minimal integration additions, such as an action opening a side tab or a supported token-inspection action. These do not authorize a broader redesign or replacement of their headers.
- Preserve the existing root font size and sizing foundation. Do not change the root from 14 px to 16 px to match Codex.
- Reference colour, gradient, backdrop, shadow, and other material recipes are measurement evidence, not instructions to replace ModelLoom's visual treatment.

These rules govern every specification in this directory. A conflicting earlier proposal is superseded. Broader changes require a separate user decision.

## Product intent

ModelKiln is a desktop workbench for running, inspecting, modifying, evaluating, and understanding AI models. It combines ModelLoom's inference foundation with the source workbench capabilities from model-quant.

Users should move between model management, inspection, quantization, evaluation, chat, and contextual interpretation without repeatedly importing the same artifact or recreating a configuration.

ModelLoom remains the host architecture. Port source capabilities into that foundation rather than embedding a second application shell or competing runtime owner.

**User stack clarification: 2026-11-29.** ModelKiln remains the existing Electron application with a React renderer and TypeScript/Node core ownership; no Tauri application or new Rust host/toolchain is part of the target. Treat source Tauri/Rust code as historical evidence and port required behavior into the core TypeScript layer and separately managed native C++ code.

In-memory quantization is a first-class capability: apply a recipe while preparing/loading model weights in memory, then run supported tests or chat without first exporting a GGUF. Export is a separate action. This does not imply hot-swapping weights in an already-running session.

Follow ModelLoom's external runtime-management approach. Workbench engine/tool executables and their DLL dependencies are separately installed in a managed directory outside the application, rather than baked into the desktop app. Preserve the original ModelLoom runtime installation. See [package ownership](10-architecture-and-persistence.md#external-runtime-packages).

External storage and crash isolation are separate requirements. Native quantization, inference, and tracing execute in a supervised external backend process, not by loading the workbench engine into Electron main or a renderer. An isolated backend failure must leave the desktop usable, fail or interrupt the affected work, and expose available correlated diagnostics. See [process isolation and diagnostics](10-architecture-and-persistence.md#native-process-isolation-and-diagnostics).

## Product structure

| Destination | Responsibility | Existing or new |
| --- | --- | --- |
| Chat | Conversations, generation, supported response inspection | Existing screen retained |
| Cluster | Devices, connections, placement, runtime loading, monitoring | Existing screen retained |
| Models | Model library, imports, metadata, load configurations | Existing screen retained |
| Model Editor | Layers, tensors, in-memory quantization, recipes, profiling, export | New destination |
| Benchmarks | Catalog, datasets, run configuration, active runs, results | New destination |
| API | Existing local API and related controls | Existing screen retained |
| Settings | Existing categories plus relevant workbench preferences | Existing screen retained; bottom rail |

Interpretability, logs, profiling, and contextual details can open in a reusable side-tab workspace. They do not receive additional primary rail destinations in this design.

## Specification ownership

| File | Owns |
| --- | --- |
| [00-product-and-spec-index.md](00-product-and-spec-index.md) | Product scope, preservation rules, status, and decisions |
| [01-feature-migration.md](01-feature-migration.md) | Complete source-feature accounting and migration evidence |
| [02-design-system.md](02-design-system.md) | New-component geometry, typography, colours, and reference boundaries |
| [03-navigation-and-shared-header.md](03-navigation-and-shared-header.md) | Rail additions, navigation, and new-screen header |
| [04-side-tab-workspace.md](04-side-tab-workspace.md) | Workspace modes, documents, sizing, and launcher |
| [05-model-editor-and-recipes.md](05-model-editor-and-recipes.md) | Inspection, quantization, recipes, testing, and export |
| [06-benchmark-library-and-datasets.md](06-benchmark-library-and-datasets.md) | Catalog, compatibility, preparation, and datasets |
| [07-runs-results-and-comparisons.md](07-runs-results-and-comparisons.md) | Execution manifests, scheduling, results, and comparison |
| [08-chat-and-interpretability.md](08-chat-and-interpretability.md) | Existing Chat integration and new interpretation tools |
| [09-cluster-api-and-settings.md](09-cluster-api-and-settings.md) | Integration with existing operational screens |
| [10-architecture-and-persistence.md](10-architecture-and-persistence.md) | Contracts, ownership, adapters, saved state, and retention |
| [11-repository-and-upstream-sync.md](11-repository-and-upstream-sync.md) | Downstream identity, integration, and source provenance |
| [12-validation-and-release-acceptance.md](12-validation-and-release-acceptance.md) | Functional, visual, reliability, and release evidence |
| [13-native-backend-readiness.md](13-native-backend-readiness.md) | Recovered source and ABI compatibility evidence, and proposed backend-readiness gates; not a backend selection |

An owning file defines a requirement once. Other specifications reference it rather than introduce contradictory versions.

## Baselines and evidence labels

| Source | Initial baseline |
| --- | --- |
| ModelLoom | Local `main`, `c1f859b00a050b6ace14c8ac60011b779d479614` |
| model-quant | `feat/mech-interpretability`, inspected commit `e855b00d0a228db0ec3623852afa58a718f55337` |
| Approved screen compositions | [Mockups v2 manifest](../../design/modelkiln/mockups-v2/manifest.json) |
| Codex measurement target | Appx `26.1120.6357.0`, internal package `26.1120.50957` |

**Prepared source-baseline note:** The approved `model-quant` baseline and its scope remain the original inspected commit `e855b00d0a228db0ec3623852afa58a718f55337`. A later audit of the main PTSS Project2 checkout at `C:/Users/wu family computer/Downloads/Project 2` observed HEAD `f22571f07f7524d15def380dfa683fac2b9bb14b`, using the same engine base `773b71742e5563b53977f6929910eacbb2557027` with staged, uncommitted Logit Lens changes. The separate working copy at `C:/p2-jlens-regression` has that same parent and engine HEAD with additional unstaged/untracked Jacobian Lens source. The main HEAD does not include the Jacobian Lens prototype. These working-copy observations do not replace the approved baseline.

Use these evidence labels:

- **Measured:** observed in the running reference application; applies to the captured state.
- **Source-verified:** found in inspected source or authenticated packaged assets; does not prove execution.
- **Approved product decision:** an accepted requirement, including the new-component sizing policy.
- **Unresolved:** a decision or evidence gap that approval of these specifications has not settled.

## Scope and completion

- Windows desktop is the initial platform, following ModelLoom.
- Account for every source feature, including placeholders and unsupported combinations.
- A catalog entry is not a runnable benchmark. A mock or profiling stub is not native execution evidence.
- Preserve existing runtime, network, credential, signing, and update controls.
- Runtime binaries remain outside the application and native work remains process-isolated; placing a DLL outside the app does not itself isolate a crash.
- Use existing upstream interfaces where sufficient. Custom recipe-loading or tracing integration does not by itself require a forked llama.cpp engine; verify that need before choosing a patched backend package.
- Migration completion requires feature coverage, working native paths, visual acceptance, persistence, and truthful failure handling. A completed shell alone is insufficient.

The [native-backend foundation plan](../../superpowers/plans/2026-11-29-modelkiln-native-backend-foundation.md) is a proposed documentation plan only. It records preparation work and does not authorize execution or approve a backend/adapter choice.

## Unresolved decisions

| Decision | Owning specification | Boundary |
| --- | --- | --- |
| Native adapter implementation, ABI, and supported runtime matrix | 01, 10, 13 | External package storage and process isolation are required; resolve the specific adapter/ABI and compatibility before native integration |
| Exact distributed/speculative inference equivalence protocol | 12 | Resolve before changes to those execution paths |
| Jacobian Lens asset, model, and effective-recipe compatibility | 08, 10, 13 | The prototype remains experimental; establish compatibility and effective-recipe behavior before implementation or qualification |
| Analyzer resource bounds and trace-retention defaults/storage limits | 08, 10, 12, 13 | Resolve analyzer resource bounds and trace policy before implementing related analyzer or persistence behavior |
| Distributable reference-asset selection | 02, 11 | Document provenance and distribution status before release |

The existing approval gate for native adapter/ABI selection and compatibility is unchanged. Specification 13 records recovered compatibility evidence and proposes readiness gates; it does not approve a selection.

Recorded reference gaps include live Suggested cards, resize extremes, hover/focus interactions, and native backdrop composition. Do not invent measurements to close them.

## Authorization boundary

The 2026-11-28 approval applies to the v1.1 specification base. The 2026-11-29 preparation separately authorizes documentation for Jacobian Lens/source readiness and a proposed backend plan; the approved base remains unchanged. Both are documentation only. They do not authorize production code, source setup or copying, dependency/runtime installation, builds, GPU runs, skill creation, automation, or redesign.

Subsequent implementation requires an explicit instruction covering that work and must resolve the affected open decisions. Existing user workflow and commit rules continue to apply.

## Acceptance

The spec set accounts for the complete intended migration while making preservation, new-screen scope, evidence limits, and remaining decisions explicit. Current feature accounting includes the separate Jacobian Lens prototype with its experimental, unqualified status visible. It does not claim that any product feature has been implemented.
