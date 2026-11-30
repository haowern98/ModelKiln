# Repository and Upstream Synchronization

**Status:** Approved specification v1.1  
**Approved:** 2026-11-28  
**Updated:** 2026-11-28  
**Implementation:** Not started

This specification keeps ModelKiln's downstream work reviewable while preserving ModelLoom's upstream history and original checkout. It describes a desired synchronization workflow, not an existing remote or an approved automation deployment.

## Repository relationship

Treat ModelLoom as the upstream source and keep its original checkout and history unchanged. ModelKiln work belongs in a separated downstream repository or folder that retains the upstream history. At approval time, the local ModelLoom `main` reference was `c1f859b00a050b6ace14c8ac60011b779d479614`; the `modelquant` reference was `e855b00d0a228db0ec3623852afa58a718f55337`.

The current repository has only the upstream remote; do not assume that a ModelKiln origin has been created. Avoid unnecessary internal renames while making the visible product identity and application storage profile ModelKiln. Product identity and writable state must remain isolated from ModelLoom.

## Upstream update workflow

The desired automation may detect upstream `main`, create a downstream update branch, merge upstream changes, run checks, and open a draft pull request. Conflicts must be visible for review. Do not overwrite downstream work, force-push, or assume automatic merging. No zero-conflict or conflict-free-update guarantee is made.

Automation setup, credentials, creation of a ModelKiln origin, and pull-request creation require a later scoped implementation authorization. This specification does not create a remote, configure credentials, or perform an upstream update.

Track the last integrated upstream SHA, source SHA, feature provenance, applicable licenses, native component versions, and runtime patches. Resolve conflicts against the existing-screen preservation rule in this specification set before accepting upstream UI changes.

## Asset and commit handling

The existing `docs/CHATGPT-ICONS.md` references locally extracted SVG assets. Preserve their provenance; that reference is not release clearance. Decide and record the source and distribution rights for any distributable assets before including them in a release. Do not treat local extraction as automatic authorization to redistribute.

When commits are later authorized, stage explicit logical file groups; never use `git add .`. Keep each commit focused and reviewable, with no more than two files per commit. Separate feature, test, documentation, refactor, and chore changes into their respective commits and use concise messages that match each commit's scope. This specification does not authorize staging or committing files.

## Managed runtime and native package boundary

ModelKiln follows ModelLoom's existing separately installed, verified runtime and tool catalog/archive approach. Publish workbench feature-specific native executables and DLLs in separate, versioned packages outside the application install directory and `app.asar`; do not statically link the workbench engine into Electron or the renderer. This boundary covers engine quantization and tracing dependencies. It does not prohibit Electron's required DLLs or existing application helper modules.

ModelLoom's reference managed-runtime path is `%USERPROFILE%\.modelloom\runtimes`. ModelKiln must use its own managed external profile directory, consistent with [Architecture and persistence](10-architecture-and-persistence.md#external-runtime-packages); the exact ModelKiln root is unresolved. Runtime installation must not write into the original ModelLoom installation.

Physical separation from the application package does not establish process isolation. Run workbench native packages only inside their own supervised external backend process, as specified in [Architecture and persistence](10-architecture-and-persistence.md#native-process-isolation-and-diagnostics). Reuse the existing install catalog, signature and hash verification, package inventory, compatibility, and trust controls. Do not introduce a trust-architecture redesign, arbitrary DLL search paths, or automatic updates to unapproved builds.

Reuse a normal ModelLoom-compatible backend where it provides the required capability. Add an optional workbench tools or backend package for in-memory quantization and tracing only as needed; leave the normal package untouched and identify package versions and capabilities in a versioned capability manifest. Prefer an existing upstream C API before considering a patch. A custom loader alone does not establish that an engine fork is necessary. If evidence establishes a need for an instrumented build, distribute it as an optional external package with compatibility evidence; never patch an installed package in place.

Native ABI selection remains unresolved. Do not blindly swap DLLs or upgrade runtime packages. A package change must be explicitly permitted by the existing approved-build compatibility policy and supported by the required qualification evidence.

## Acceptance criteria

- The original ModelLoom checkout and upstream history remain intact.
- Downstream work records its upstream and feature provenance and remains identifiable as ModelKiln in user-visible identity and writable storage.
- An upstream conflict is surfaced for review; update automation does not discard work, force-push, or auto-merge by assumption.
- Existing-screen layout and palette requirements remain enforceable after upstream integration.
- Asset provenance and distribution rights are resolved before release.
- The application package and `app.asar` contain no workbench feature-engine DLLs or executables; Electron's own dependencies and existing application helper modules remain permitted.
- Runtime and tool packages are independently installed and verified through the existing policy, with version and capability information available. Unsupported versions or capabilities are reported as unsupported and do not silently fall back.
- ModelKiln runtime installation uses its own managed external profile directory and does not write into the original ModelLoom installation.
- External package placement and supervised backend process isolation are each verified independently.
- Any later commits follow the explicit staging, size, grouping, and message rules above.

## Related specifications

[Product and spec index](00-product-and-spec-index.md) · [Feature migration](01-feature-migration.md) · [Architecture and persistence](10-architecture-and-persistence.md) · [Validation and release acceptance](12-validation-and-release-acceptance.md)

## Governing UI rule

Preserve existing ModelLoom Chat, Cluster, Models, API, and Settings screen layouts, colors, tokens, typography, 14 px root font size, sizing, workflows, and architecture. Use a Codex-style layout or header only on a new screen or new auxiliary surface. Limit changes to existing screens to minimal button or token-link actions; no broad refactor or redesign is permitted. Reuse the ModelLoom color palette for all new UI; do not copy Codex colors, gradients, backdrops, or shadows by reference, and do not change the global root font size to 16 px.
