# Design system and reference boundaries

**Status:** Approved specification v1.0  
**Approved:** 2026-11-28  
**Implementation:** Not started.

## Governing visual scope

Preserve existing ModelLoom layouts, headers, typography, sizing, and colours. New workbench screens and new side-tab surfaces use the approved Codex-style geometry with ModelLoom's existing colour and theme tokens.

This specification does not authorize restyling the existing rail or Chat, Cluster, Models, API, and Settings screens merely to match reference measurements. Minimal integration actions must use the surrounding screen's existing controls.

## Reference priority

Resolve disagreements in this order:

1. Final user preservation and colour decisions in [00](00-product-and-spec-index.md).
2. Live measurements for the matching new-component state.
3. Verified packaged declarations for geometry and behaviour.
4. Approved mockup composition.
5. Explicit approved product decisions for behaviour not measured in the reference.

Mockup dimensions are not pixel measurements. Codex colour/material measurements are descriptive only and do not override ModelLoom tokens.

## Typography and sizing foundation

Retain the system stack:

```css
-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif
```

Keep ModelLoom's existing 14 px root and existing screen typography unchanged. Codex measured a 16 px root; therefore copying a reference `rem` literal into ModelLoom does not establish the same dimensions. Express measured new-component dimensions with explicit CSS-pixel tokens or equivalent verified calculations. Do not globally redefine spacing or typography tokens to obtain the reference geometry.

| New component role | Measured Windows reference |
| --- | --- |
| Shared context title | Segoe UI Semibold; 13 px; CSS weight 510; 20 px line height |
| Side-tab text | Segoe UI; 13 px; CSS weight 430; computed line height 18.5714 px |
| Launcher input | Segoe UI; 13 px; CSS weight 430; 18 px line height |
| Launcher section heading | Segoe UI Semibold; 13 px; CSS weight 500 |
| Launcher tool label | Segoe UI; 13 px; CSS weight 430 |

Actual platform font names and CSS requested weights are separate facts. Bundled OpenAI Sans files do not establish use or authorize font substitution.

## Geometry reference

All dimensions below are CSS pixels. Apply the relevant targets to new components; preserve existing geometry elsewhere.

| Element | Reference or approved target |
| --- | --- |
| Existing reference rail | 52 px width; 36 x 36 px buttons; sampled SVGs 20 x 20 px |
| New shared header | 46 px height |
| Standard new-header icon button | 28 x 28 px |
| Standard new-header SVG | 16 x 16 px |
| Header action gap | 6 px |
| Side-tab height | 32 px |
| Tab close button | 20 x 20 px |
| Hidden-mode Show tabs reference | 32 x 32 px |
| Split-mode Hide tabs reference | 28 x 28 px |
| New-tab search capsule | 48 px height |
| Tool card | 88 px height; 16 px radius |
| Launcher content | Maximum 576 px width |
| Launcher section gap | 32 px |
| Tool-grid gap | 8 px |
| Tool-card horizontal padding | Wide: 24 px; narrow: 16 px |
| New sidebar initial-width policy | 238 px, adapted from the observed state; not a universal reference default |

Do not encode captured pane or tab widths as constants. Examples such as 155 px, 174.5 px, and 238 px tab widths describe particular layouts. Border widths can round differently at different display scales; a measured 0.571429 px border is not a universal hard-coded width.

## Colour and material preservation

ModelLoom's existing tokens are authoritative for both retained and new UI:

- Window/background and workspace surfaces.
- Panels, cards, tiles, inputs, and elevated surfaces.
- Primary, secondary, muted, and disabled text.
- Borders and focus indicators.
- Accents, selection, hover, active, and status states.

Do not change token definitions, substitute Codex palette values, or introduce reference alpha/gradient recipes to imitate its palette. Reuse ModelLoom's existing component state treatments and theme materials. Any additional colour treatment requires an explicit user decision.

New layouts may use measured spacing and corner geometry without changing the colour system. Scientific plots and heatmaps must use clearly defined metric scales; they must not redefine application theme tokens or rely on colour alone.

## Reference evidence

The reference audit target was Codex Appx `26.1120.6357.0`, internal package `26.1120.50957`, using REA 6.10.1 and supplemental read-only CDP.

- REA authenticated 15 selected UI assets and 45 packaged declarations.
- REA discovery excludes this build's `app://` page; live font/style/box observations are supplemental CDP, not REA runtime Evidence.
- Five layouts contain 86 focused element observations, plus three rail-SVG style samples.
- The reference used renderer scale 1.75 with viewport zoom 1. Snapshot coordinates were scaled; CSS box/computed measurements are the CSS-pixel authority.
- Live Suggested cards, resize extremes, interactive hover/focus states, and native backdrop composition were not measured.

The audit artifacts remain outside the product repository under the local `codex-reference-audit` evidence folder. Relevant artifact names are `audit-findings.md`, `additional-states-findings.md`, `live-measurements.json`, `additional-state-measurements.json`, and `audit-scope-status.json`. Do not bundle extracted reference code, fonts, or native binaries into the product as evidence dependencies.

## Assets, accessibility, and themes

Use consistent outline artwork in the appropriate existing or measured new-component box. Preserve [existing asset provenance](../../CHATGPT-ICONS.md) and notices. Local-reference status is not distribution clearance; release assets need documented permitted provenance.

Controls require accessible names, visible focus, keyboard operation, and non-colour status cues. Preserve existing light-theme, text-scaling, and reduced-motion behaviour. Reference dark-theme measurements do not establish new light-theme values.

## Acceptance

- Existing screen layout, typography, root sizing, and palette remain unchanged apart from approved minimal actions.
- New components match measured geometry and typography while using ModelLoom tokens.
- No Codex colour/material recipes or global root-size changes enter the migration.
- Computed-style and rendered checks use the matching reference state; unmeasured areas remain labelled.
