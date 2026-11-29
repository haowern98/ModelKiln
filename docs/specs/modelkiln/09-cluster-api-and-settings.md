# Cluster API and Settings Integration

**Status:** Approved specification v1.0  
**Approved:** 2026-11-28  
**Implementation:** Not started

This specification defines how ModelKiln adds cluster profiling, API integration, and focused preferences while retaining ModelLoom's existing cluster, API, and settings workflows. It is a product specification; it does not select or authorize an unresolved security or native architecture design.

## Cluster workspace

Keep the existing Cluster screen's inventory, pairing, approved connections, placement, configuration, runtime admission, load, and network diagnostics. The existing screen remains in its current layout and uses its current controls. Model placement belongs to the Cluster workflow; the editor and benchmark surfaces may link to that workflow but must not duplicate it. Editing a recipe does not change placement.

Keep the current hardware monitor in the Cluster screen. Add profiling as a separate side tab so users can inspect performance without replacing the monitor or changing the existing cluster layout. Profiling and cluster activity must identify the relevant run or session.

Every profiling value must state its unit and freshness and distinguish live, historical, and estimated measurements. Unsupported values are shown as unsupported or unavailable, never as zero. An empty cluster, missing runtime, absent session or device, unavailable harness, or unsupported profiling source must have an honest empty or unavailable state; demonstration values must not look like measurements.

## API surface

Retain the existing API surface's ownership and lifecycle, authentication, bind behavior, stream handling, cancellation, and log controls. Model inspection through the source model inspector is an adapter through the owning API service. Do not introduce a second, unrelated API server with conflicting ownership or lifecycle.

Any typed request, response, event, or error shapes are proposals for a future implementation. They do not establish implementation details or settle authentication, authorization, process ownership, or network policy. API operations must not expose credentials in logs or exports.

## Settings

Retain the existing Settings categories, layout, colors, and control conventions. Add focused preferences to the appropriate existing categories rather than creating a sweeping replacement settings page. Candidate preferences are tab restoration, artifact and dataset paths, benchmark environments, profiling options, trace retention, and export defaults. Add each preference only where it belongs to an existing user workflow.

## Acceptance criteria

- Existing cluster pairing, inventory, placement, configuration, diagnostics, API lifecycle, authentication, streaming, cancellation, log controls, and settings workflows remain usable.
- Profiling identifies its run or session, reports units and freshness, and labels estimates, historical values, and unsupported measurements accurately.
- Empty and unavailable states contain no fabricated runtime, session, device, harness, or profiling values.
- The source model inspector routes through its owning API service; credentials never appear in logs or exports.
- No duplicate API owner, unexpected unload, layout change, or palette change is introduced on existing screens.

## Related specifications

[Navigation and shared header](03-navigation-and-shared-header.md) · [Side tab workspace](04-side-tab-workspace.md) · [Chat and interpretability](08-chat-and-interpretability.md) · [Architecture and persistence](10-architecture-and-persistence.md) · [Validation and release acceptance](12-validation-and-release-acceptance.md)

## Governing UI rule

Preserve existing ModelLoom Chat, Cluster, Models, API, and Settings screen layouts, colors, tokens, typography, 14 px root font size, sizing, workflows, and architecture. Use a Codex-style layout or header only on a new screen or new auxiliary surface. Limit changes to existing screens to minimal button or token-link actions; no broad refactor or redesign is permitted. Reuse the ModelLoom color palette for all new UI; do not copy Codex colors, gradients, backdrops, or shadows by reference, and do not change the global root font size to 16 px.
