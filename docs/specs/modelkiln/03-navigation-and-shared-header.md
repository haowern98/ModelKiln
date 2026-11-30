# Navigation and the new shared header

**Status:** Approved specification v1.0  
**Approved:** 2026-11-28  
**Implementation:** Not started.

## Preservation boundary

Keep the existing ModelLoom rail treatment and existing Chat, Cluster, Models, API, and Settings layouts, headers, typography, sizing, colours, and workflows. Add destinations and minimal context actions without rebuilding those screens.

The common Codex-style header defined here belongs to new workbench screens and new side-tab surfaces. Do not replace existing screen headers globally. See the [design system](02-design-system.md) and [governing rules](00-product-and-spec-index.md).

## Rail destinations

Top-to-bottom order:

1. Chat
2. Cluster
3. Models
4. Model Editor
5. Benchmarks
6. API

Settings remains pinned at the bottom. Only one primary destination is current. Each icon needs an accessible name, a discoverable text label, and the existing selected-state treatment.

Recipes, Results, Datasets, Logs, and Interpretability do not become separate primary rail entries.

## Sidebars and feature ownership

| Area | Navigation responsibility |
| --- | --- |
| Existing Chat | Keep existing conversation/search/archive structure |
| Existing Cluster | Keep overview, devices, connections, requests, and saved configurations |
| Existing Models | Keep library, metadata, filters, and load configurations |
| New Model Editor | Model context, layers/tensors, recipes, and exports |
| New Benchmarks | Library, datasets, runs, results, and comparisons |
| Existing API | Keep established API navigation and controls |
| Existing Settings | Keep categories and layout; add relevant preferences in their owning category |

Model load configurations and quantization recipes are different objects and must be named and linked accordingly.

## New-screen shared header

All new screens supporting auxiliary tabs use one shared header component:

- Left: context/folder icon and title.
- Right: context menu, applicable context controls, and workspace toggle.
- No share button and no reserved empty share-button slot.
- Height: 46 CSS px.
- In split mode, the primary header and side-tab strip share a baseline.
- Use measured new-component typography and control geometry with existing ModelLoom colours.

The same header supports normal, split, and full-view modes. Full view uses the shared tab-strip arrangement and an explicit exit control rather than each feature inventing its own chrome.

Feature-specific content and actions belong below this header:

- Model selection, recipe operations, testing, and export.
- Benchmark search, filters, dataset readiness, and run configuration.
- Results filters, baseline selection, and comparison actions.
- Tool-specific trace, token, layer, and profiling controls.

Do not force new page-level toolbars into the 46 px shared chrome or confuse a feature toolbar with that header.

## Integration on existing screens

Existing screens may add a toolbar action, menu item, or supported token-inspection affordance that opens the new side workspace. Use the host screen's existing controls, colours, and layout conventions.

Adding the side workspace can allocate space to its document surface; it must not silently replace the existing header or redesign the primary content. Align the new strip with the established row where compatible. Any broader adjustment requires a separate user decision.

The no-share requirement applies to the new header; it is not authorization to remove unrelated existing controls elsewhere.

## Navigation behaviour

Navigation restores location and view state without replaying product actions. Back/forward must not start inference, load/unload a model, run a benchmark, export an artifact, or change a recipe assignment.

Retain appropriate unsaved-state handling. Moving between destinations must not stop background work or alter its configuration.

## Acceptance

- Model Editor and Benchmarks are reachable through the rail without changing existing screen designs or palette.
- New screens use one shared header and consistent workspace controls.
- Existing screen integrations remain minimal and preserve established behaviour.
- Navigation and history do not replay actions or stop active jobs.
