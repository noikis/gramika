---
name: Gramika
colors:
  background: "#f5f3ec"
  surface: "#fffefa"
  surface-container: "#eee9dd"
  on-surface: "#24332d"
  on-surface-variant: "#5b6861"
  primary: "#176b4c"
  on-primary: "#ffffff"
  outline: "#7d8d80"
  outline-variant: "#dfe3dc"
  primary-container: "#dbeade"
  on-primary-container: "#24332d"
  error: "#9b3539"
  error-container: "#f5dfdc"
  on-error-container: "#9b3539"
typography:
  body-base:
    fontFamily: Manrope
    fontSize: 16px
    fontWeight: "400"
  label:
    fontFamily: Manrope
    fontSize: 14px
    fontWeight: "600"
  writing:
    fontFamily: Spectral
    lineHeight: "1.65"
rounded:
  sm: 12px
  DEFAULT: 22px
spacing:
  unit: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
---

# Gramika design system

**Stitch project ID** `10915662675235022988`

## Visual theme and branding

Gramika is a quiet writing workspace with warm paper surfaces, restrained green accents, and clear reading and editing controls. Keep the existing Грамика mark with its green speech bubble, ivory italic Г and check mark, and Literata Bold Italic wordmark.

## Color and typography

The frontmatter defines the light palette. Dark mode uses charcoal canvas `#161819`, paper `#222627`, raised surfaces `#2c3231`, text `#eef0ed`, muted text `#a9b2ad`, and jade actions `#79d3ae` with dark ink `#102a20`. Use `#65766e` for dark control edges and `#39423e` for dividers. Dark diff additions use `#eef0ed` on `#29493d`, and removals use `#ffb8bc` on `#502c31`. Preserve the system theme and explicit light/dark selection.

Use Manrope for interface text and Spectral for editor and result text. Keep Material Symbols Rounded for interface icons.

## Components and layout

- Keep a single green primary action in each action group. Use raised secondary controls and quiet ghost actions. Maintain 48px standard controls, filled fields, and visible keyboard focus.
- Keep the workspace within 1200px. At 721px and above, align the editor and result side by side. At 720px and below, use the single-column workspace and existing mobile sheets. Allow translated controls to wrap.
- Retain separate Text and Changes views, readable selectable results, and distinct cues for insertions, removals, and changed whitespace.

## Stitch proposals

Use the existing screen as the baseline and show the relevant mobile and desktop states in both themes. Preserve current actions, reading order, and RU/EN/FR labels. Match Gramika's React, Tailwind CSS, and shared UI primitives.

See [the implementation design guide](../docs/DESIGN.md) and [live theme tokens](../apps/web/src/index.css) for details.
