---
name: Gramika
description: A calm, mobile-first writing workspace with readable corrections.
colors:
  light-canvas: "#f5f3ec"
  light-paper: "#fffefa"
  light-text: "#24332d"
  light-muted: "#5b6861"
  light-line: "#dfe3dc"
  light-primary: "#176b4c"
  light-primary-hover: "#0e5038"
  light-on-primary: "#ffffff"
  light-mint: "#e6f1e8"
  light-warm: "#eee9dd"
  light-highlight: "#dbeade"
  light-highlight-soft: "#e4f1e7"
  dark-canvas: "#161819"
  dark-paper: "#222627"
  dark-text: "#eef0ed"
  dark-muted: "#a9b2ad"
  dark-line: "#39423e"
  dark-primary: "#79d3ae"
  dark-on-primary: "#102a20"
  dark-highlight: "#29493d"
typography:
  interface:
    fontFamily: "Manrope, sans-serif"
  writing:
    fontFamily: "Spectral, Georgia, serif"
rounded:
  card-desktop: "22px"
  card-mobile: "17px"
  button-primary: "12px"
  highlight: "5px"
---

# Gramika frontend design system

## Build a screen

Use the React controls in `apps/web/src/components/ui/`. Start the Vite web workspace and open **/design-system** for an interactive development gallery. It includes the production history filter form, the writing toolbar and a punctuation comparison. The translation action echoes its input locally so you can check text selection. The remaining sections below record the approved visual direction and screen-specific decisions.

| Need | Import from the UI directory | Usage |
| --- | --- | --- |
| Main action, supporting action, quiet toolbar action | `Button` from `button` | Use default, secondary, or ghost. Set the native button type inside forms. Keep Copy and Paste visibly labeled. Disable pending actions and use localized pending text. |
| Icon or icon-only action | `Icon` from `icon`, `IconButton` from `icon-button` | Use a name from the Material Symbols Rounded map. Give IconButton a translated label describing the action. Its glyph is decorative. |
| Text, email, password, date or search | `Input` from `input` | Keep native type, bounds, autocomplete, ref and event handling at the call site. |
| Native picker or multiline editor | `Select` from `select`, `Textarea` from `textarea` | Use native options. Preserve read-only text selection and copying. OriginalEditor owns draft selection, focus and mobile resizing. |
| Label, hint and validation error | `Field` from `field` | Spread the supplied control props onto one native input. Use hideLabel for a visually self-explanatory control. Translate accessible names in all three locales. |
| Mutually exclusive visible choices | `SegmentedControl` from `segmented-control` | Supply the options, current value, group label, renderLabel and onChange. Native radios provide arrow navigation and a single Tab stop. |
| Readable selectable text | `ReadableTextSurface` from `ReadableTextSurface` | Use for focusable output. For corrected passages use the existing results components to preserve change ranges, whitespace markers and selection. |
| Mobile tool sheet | `MobileSheet` from `mobile-sheet` | Use for correction details or the in-context dictionary. Supply a localized title, header and children. The caller owns open state, close handling, navigation and requests. Desktop sidebars remain in the reading flow. |

Translation is a dedicated page. Keep the two language selects in the source header and the full-width Translate action in the result header. Place the panes side by side on desktop and stack them on mobile, where the result grows with the page. The Dictionary page adds a word search above the same dictionary entry used in the Corrections sidebar and sheet.

From a feature component next to the UI directory:

```tsx
import { Field } from '../ui/field'
import { Select } from '../ui/select'
import { IconButton } from '../ui/icon-button'

<Field label={t('model')}>{control =>
  <Select {...control} value={model} onChange={event => setModel(event.target.value)}>
    {models.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
  </Select>
}</Field>
<IconButton icon="close" label={t('close')} onClick={close} />
```

### Icon delivery

Serve every icon from the frontend origin. The shared Icon component uses a subset of the Material Symbols Rounded font in `apps/web/src/assets/`. After adding a name to `icon-names.ts`, rebuild it with `npm run icons -w apps/web`. The native select chevron ships as a local SVG asset. Brand, favicon and install icons live in the web public directory. Use local files or the shared icon map when adding glyphs.

### Buttons with icons

Compose a labeled action with the shared Button and Icon. The icon inherits the button color, and the visible text supplies its accessible name. The gallery writing toolbar shows primary, secondary, ghost and icon-only actions together.

```tsx
<Button type="button" variant="secondary" onClick={paste}>
  <Icon name="paste" /> {t('paste')}
</Button>
```

Shared fields use a filled surface and a single inset focus indicator. Keep surrounding field wrappers free of extra strokes or focus shadows.

### Styling and states

The live token definitions and Tailwind aliases are in `apps/web/src/index.css`. Use `--surface` for paper, `--surface-raised` for grouped controls, `--line` for separators, and `--border` for control edges. Use `--accent` with `--accent-ink` for the main action. Use the added and removed foreground/background pairs for changes. Keep the whitespace marker and the deletion cue visible in either theme.

Use the existing text and spacing scales. Group a label and control with space-1, adjacent actions with space-2, and sections with space-5 or space-6. Use radius-sm for controls, radius for panels, and the control token for standard touch targets. Use Manrope for interface text, Spectral for writing, and Literata Bold Italic for the wordmark. System appearance follows the OS until the user chooses a theme.

Use native disabled and readOnly states. Preserve visible keyboard focus and stable labels during asynchronous actions. Put validation beside its field, recoverable request errors beside Retry, and transient copy confirmation in the existing notification helper. Preserve pointer-down selection capture in speech and translation actions. The filter disclosure restores focus on reset. Match the workspace switch at 720/721px and allow localized action labels to wrap.

## V2.8 branding

The user approved Грамика as the app name on 2026-10-22. The navbar uses the
approved green speech-bubble icon with an ivory italic Г and check mark, followed
by рамика in Literata Bold Italic. Tighten the gap so they read as one name.
The icon has a transparent exterior with green/ivory artwork in both themes;
the wordmark text follows the theme. Other interface typography is unchanged.
See [PWA scope and evidence](pwa.md).

## Overview

Recorded on 2026-10-22 for the V2.6 design handoff and subsequent V2.7
implementation. This describes the chosen redesign, not the currently shipped
appearance. It does not mark either roadmap item complete or authorize coding.

The visual reference is the exported [Figma Make app](../prototypes/Redesign%20Gramika%20App/src/App.tsx)
and its [stylesheet](../prototypes/Redesign%20Gramika%20App/src/index.css), inspected
in Playwright on desktop and mobile. The user approved its warm light palette,
larger mobile typography, mode switch, icons, subtle correction highlights, and
correction inspection/explanation presentation.

Use a calm writing workspace: readable text, restrained decoration, generous
spacing, and obvious actions. Preserve the real app's functionality when adapting
the prototype. Its hard-coded corrections, history, metrics, model names and
incomplete controls are demonstrations, not product contracts.

Decision status:

- **Approved:** retain the light palette; use Charcoal & jade for dark mode;
  keep the character counter, both correction behaviors, Text/Changes views,
  existing history controls and separate request results; add the new styling
  and highlighting; provide comfortable labeled Copy/Paste buttons.
- **Approved direction:** request details open in a side sheet on desktop.
- **Proposed for validation:** mobile bottom sheet that can expand for long
  details; precise Copy/Paste placement; a more compact desktop introduction
  and a clearer mobile theme-control position.
- **Deferred naming:** neither Strict nor Gentle is a final mode label. Rename
  later without changing the two behaviors or introducing additional modes.

The palette choice was explicitly Charcoal & jade. A later carousel navigation
to Slate & blue did not change that decision.

## Colors

The frontmatter records the selected baseline colors. Light values come from
the export; dark values come from the Charcoal & jade comparison selected by
the user. Map them to the application's semantic tokens during implementation.

| Role | Light | Dark |
| --- | --- | --- |
| Page background | light-canvas | dark-canvas |
| Cards and writing surfaces | light-paper | dark-paper |
| Main text | light-text | dark-text |
| Secondary text | light-muted | dark-muted |
| Borders and separators | light-line | dark-line |
| Primary action and accents | light-primary | dark-primary |
| Text on primary actions | light-on-primary | dark-on-primary |
| Selected correction | light-highlight | dark-highlight |

Light mode uses warm paper surfaces and deep green actions. Retain its subtle
mint highlights and warm secondary surfaces. Dark mode uses neutral charcoal
surfaces, soft white text, jade actions, and muted green correction highlights.
Use dark text on jade-filled buttons.

The exported brown-black/olive dark palette is rejected. Do not carry its colors
forward merely because they remain in the prototype stylesheet. Slate & blue
and Forest & mint were alternatives, not selected themes.

Support system appearance with an explicit light/dark override. Error, hover,
focus, disabled, notification and overlay colors not specified here must be
derived and checked in context during implementation. Check contrast for normal
and secondary text, controls and focus indicators in both themes; the reference
palette is not a claim that every exported color combination is accessible.

## Typography

Use Manrope for the interface: navigation, buttons, labels, headings,
model names, filters and request details. Use Spectral for writing content:
original text, corrected text, comparisons, history previews and Russian
explanations. Writing areas keep the same font for mixed-language messages.
The interface supports Russian, English and French. Both families are self-hosted with their SIL
Open Font License notices included alongside the font files.

Observed prototype sizes provide a starting point:

| Role | Desktop | Mobile |
| --- | --- | --- |
| Main introduction | Up to 60px | 40px |
| Input text | 21px, line-height 1.65 | 19px, line-height 1.55 |
| Corrected text | Up to 28px, line-height 1.68 | 22px, line-height 1.7 |
| Result heading | 31px | 27px |
| Supporting text | 14px to 16px | 14px |

These are reference measurements, not a requirement to reproduce the oversized
desktop introduction. Retain readable writing text while reducing unnecessary
travel between input and result. Keep labels and technical details readable.
Use a compact visible heading for the correction workspace. Keep the result
label and model name together in a compact interface heading. Original grows
with its content instead of introducing an internal text scrollbar. Its border
stays transparent on focus; use a neutral label cue for keyboard focus.
The export loads fonts remotely; production font packaging remains an
implementation detail, not approval to introduce a new external dependency.

## Layout

Corrections uses one editor while drafting. On desktop the result opens beside
the draft, with Copy in the result header and corrections and versions available
through disclosures. On mobile the original collapses to a compact disclosure
above the result when a draft is first checked. Keep the original editable on expansion
and respect the user's disclosure choice while they browse versions. Keep the
text-language selector reachable in both states.

In expanded history on desktop (1024px and wider), put Text/Changes on the left
and Copy, Details and Delete on the right of one toolbar above the result text.
Omit repeated model headings for a single result; show quiet model identifiers
when there are multiple results, with full mode and model information in Details.
Place wide, equal navigation buttons with 24px open chevron icons above two equal,
neutrally styled Original and Corrected comparison columns. Center the counter
and change description between those buttons instead of using a separate
description row. Explanation follows below the comparison; before generation,
Explain is centered and full width at the normal button height.
Navigation labels remain available to assistive technology; the visible counter
uses a small bordered badge with stronger text, separated from the muted description.
Failed requests on desktop use a compact header row with an error icon, Failed
badge and quiet model name. Details stays right-aligned and vertically centered
beside the combined status/model and error-message block. Put the error message directly
below. Hide the redundant standalone status line and mode label only on desktop;
the sheet retains full request details and mobile keeps its existing presentation.
Below the desktop breakpoint keep actions below the result/inspector, with the
existing mobile full-width Explain and stacked comparisons. Mobile navigation
uses accessible arrow buttons; the centered description wraps when needed.

Keep navigation clear between correction and history. Give the mobile theme
control a deliberate position instead of reproducing the tiny switch squeezed
under the header. Preserve comfortable controls at narrow widths without
horizontal scrolling of the page.

Allow enough bottom space for any fixed mobile action bar, device safe areas,
and the on-screen keyboard. A fixed action must not obscure text, explanations,
errors, sheet controls or notifications.

## Elevation & Depth

Use subtle surface separation and borders. The light reference adds a diffuse
card shadow (`0 14px 45px rgba(54, 63, 48, 0.07)`) and a restrained background
wash. Preserve that quiet character. In dark mode, distinguish surfaces primarily
through charcoal tones and separators. Sheets sit above a dimmed backdrop;
their depth must be clear in either theme.

## Shapes

Retain softly rounded cards and controls, following the reference radii in the
frontmatter. Keep correction highlights close to the text rather than turning
each edit into a separate badge. Use consistent stroke icons with labels for
important actions. Icons must not make Copy, Paste or Delete harder to identify.

## Components

### Input and actions

- Keep a character counter, not a word counter. Use the actual application's
  shared limit; the prototype's displayed 2,000 limit is not a product change.
- Retain the segmented two-mode selector. Final labels remain undecided;
  existing mode behavior and default remain intact.
- Provide a visible, labeled Paste action. Placement beside the input heading
  is a proposal to validate, not a fixed decision.
- Provide clear Correct and New correction actions and keyboard submission.
  New correction and failed requests must respect existing draft behavior.
- Use comfortably sized buttons, especially on mobile: target 44px to 48px
  minimum height with sufficient space between actions. Avoid tiny icon-only
  primary actions. Give icon-only secondary actions accessible names.

### Results and correction inspection

- Keep Text and Changes controls in both the editor and history. Do not remove
  them based on the earlier tentative preference. Preserve the existing default.
- Apply subtle inline highlighting in Changes, including a stronger selected
  highlight. Text remains a clean reading view.
- Keep the selected Before/After comparison, Previous/Next navigation and
  existing explanation behavior. Preserve deletion-only, punctuation, whitespace
  and large-edit inspection; the prototype's three sample edits are insufficient
  to define real diff behavior.
- Keep Another opinion explicit and retain each actual request result with its
  own model identity, views and correction inspection state. Preserve current
  availability, cost messaging, saved explanations and failure behavior.
- Copy always copies the active clean result, independent of view. Show success
  only after clipboard success and retain the existing fallback/error handling.
- Proposed placement: Copy beside the desktop result heading and a prominent
  fixed Copy action on mobile. Validate discoverability and keyboard behavior
  with real result states before treating these positions as final.

### History

Preserve current search, all filters (including From/To dates), sorting,
pagination, expansion, separate request results and soft deletion. Use the real
app as the authority for filter options and semantics, not the export's
decorative All/Strict/Gentle pills.

Apply the new typography, cards and action icons. Expanded results retain
Text/Changes, with the editor's highlight and inspection language. Preserve
access to the original and all existing request information. Keep empty, no
matches, loading and failed-request states honest.

### Request details sheets

Add a labeled Request details action alongside Copy and Delete in history;
the action order is not decided. Details must correspond to the selected request
and retain the current metrics, model/routing, timing, diagnostics and sent
parameters, including explicit unavailable values.

Use a side sheet opening from the left on desktop. A bottom sheet that expands to accommodate long
details is the recommended mobile approach, still to validate. Use a short
entrance/exit animation, respect reduced motion, and avoid a separate browser
window. Provide an obvious close button, keyboard dismissal, managed focus and
focus return. Do not require swipe gestures to read or dismiss details.

### Feedback and states

Style existing notifications, loading, unchanged results, clipboard failures,
correction failures and second-opinion failures consistently in both themes.
Preserve input and already available results where the current product does.
Do not copy the prototype's simulated persistence or success feedback.

## Do's and Don'ts

- Do treat this document plus the exported light prototype as the redesign
  reference. Earlier prototypes and coding standards describe the shipped
  blue-black/Roboto appearance; reconcile that older visual guidance when
  preparing the implementation spec rather than blending both designs.
- Do preserve the application's data, contracts, real functionality and
  accessibility while changing presentation.
- Do validate sheets, touch targets, contrast and keyboard/clipboard behavior
  on the implemented UI; browser viewport checks do not prove physical-phone
  behavior.
- Don't reintroduce the rejected olive dark palette or silently select blue.
- Don't remove Text/Changes, history controls or request details for visual
  simplicity.
- Don't treat mode naming, exact button placement or mobile sheet geometry as
  finalized decisions.
- Don't copy mock model names, metrics, hard-coded results, package-manager
  choices or simulated API behavior from the Figma export into production.
