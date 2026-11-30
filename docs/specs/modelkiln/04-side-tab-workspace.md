# Side-tab workspace and launcher

**Status:** Approved specification v1.0  
**Approved:** 2026-11-28  
**Implementation:** Not started.

## Scope and appearance

The workspace is a new reusable surface for contextual tools and documents. Use the approved Codex-style layout and measured dimensions with ModelLoom's existing colour tokens and theme treatments.

Existing ModelLoom screens keep their own layouts and headers. Integrate only the minimal opening actions and the auxiliary workspace allocation described in [03](03-navigation-and-shared-header.md). Preserve existing typography and the 14 px root; new measured dimensions use explicit CSS-pixel values.

## Modes and transitions

- **Hidden:** auxiliary tabs are hidden and primary content occupies its available workspace.
- **Split:** primary content and auxiliary tabs are visible together.
- **Full view:** the selected auxiliary document occupies the workspace content area.

Record whether full view was chosen deliberately or forced by insufficient space. Deliberate full view remains selected until the user exits it. Only constraint-forced full view may restore split automatically when enough space returns.

Mode transitions preserve the active document, open tabs, and preferred split width. A transition is a view change, not a load, export, generation, or job action.

## Document identity

Each tab records a stable ID, document type, title, source/context reference, and loading/error/unavailable state. Editable documents also record unsaved state.

Opening the same document identity focuses its existing tab. Different model artifacts, recipe revisions, run results, and traces remain distinct even if their titles match. Use immutable context references rather than a mutable current-model/current-response pointer.

Closing a tab closes its view; it does not cancel work, delete data, or unload a model. Hiding tabs keeps open documents available for restoration. Missing saved references restore an unavailable document rather than silently selecting another artifact.

## Sizing policy

Widths adapt to the workspace and persist as preferences. The following are approved product policies, not measured Codex resize bounds:

- Initial preferred side width: approximately 43% of available workspace content width.
- Minimum usable primary width: 480 CSS px.
- Minimum usable side width: 320 CSS px.
- Clamp the preference to a usable split when both minima fit.
- When a split cannot fit, offer full view and distinguish constraint-forced mode from deliberate full view.

Do not treat any captured width as a minimum/maximum. Tab widths adapt to remaining header space. Captured tab widths of 155 px, 174.5 px, and 238 px are state examples, not constants.

## Header and controls

New-screen primary chrome and the side-tab strip follow [03](03-navigation-and-shared-header.md). On existing screens, retain the host header and add the auxiliary surface without an unapproved redesign.

| Control | Measured reference size |
| --- | --- |
| Show tabs in hidden mode | 32 x 32 CSS px |
| Hide tabs in split mode | 28 x 28 CSS px |
| Expand icon control | 28 x 28 CSS px |
| Tab | 32 CSS px high; adaptive width |
| Close tab control | 20 x 20 CSS px |

The expanded reference includes an explicit Exit full view control. Its captured text-button width depends on text and layout; do not fix it to the observed width. Existing-host integration actions use the host's established geometry where required to preserve that screen.

## New-tab launcher

Retain the approved composition: generous upper spacing, a search capsule, Open tools, and Suggested artifacts when available.

Open tools:

1. Logit Lens
2. Trace Inspector
3. Profiling
4. Logs

Tools requiring context explain the missing selection or capability. They must not silently choose an unrelated model, response, or job. Search covers supported tools and workspace artifacts; arbitrary browsing or terminal execution is not required.

## Responsive launcher geometry

Use container width rather than the whole window. Because ModelLoom retains a 14 px root, implement the reference thresholds and dimensions in explicit CSS px rather than copying reference `rem` literals.

| Property | Target |
| --- | --- |
| Content width cap | 576 px |
| Search capsule height | 48 px |
| Section gap | 32 px |
| Tool columns | Four at container width >= 448 px; two below |
| Grid gaps | 8 px |
| Tool-card height/radius | 88 px / 16 px |
| Horizontal card padding | 24 px in the four-column state; 16 px in the two-column state |

The expanded capture had four 138 px cards; the narrow capture had two columns near 208 px each. These examples establish responsive behaviour, not fixed card widths.

Vertical spacing responds to available height and composer reservations. Captured padding values are state-specific. Do not hard-code one screenshot's search offset for every screen.

## Suggested artifacts

Show real existing artifacts relevant to the current context. Do not insert mock images or synthetic result cards to fill an empty section. The inspected source renders the section only when its artifact list is nonempty.

Source-verified, not live-measured, card rules:

- Two columns; three at container width >= 384 px.
- Thumbnail aspect ratio 7:5.
- Thumbnail radius 20 px.
- Existing ModelLoom colour tokens and appropriate metric-independent artwork treatment.

Live card rendering was unavailable during the audit. Keep that evidence limit explicit in visual acceptance.

## Accessibility and acceptance

- Provide accessible tab-list, tab, selected-tab, tab-panel, and separator semantics.
- Support keyboard tab selection, closing, focus restoration, and resizing affordances.
- Closing/hiding/resizing never alters a job or a document's source identity.
- Restart restores references and preferences without replaying actions.
- New surfaces match measured geometry using existing colours; retained screens do not receive a global header or palette replacement.
