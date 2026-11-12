# Desktop correction flow aligned with mobile

**Status:** verified
**Branch:** feature/desktop-mobile-flow

## Goal

Use the newer mobile correction flow as the desktop reference, preserving the aligned side-by-side original and result panels.

## Behavior

- Show completion status and correction count after a successful correction.
- On desktop, show Strict and Rewrite version choices directly below the original editor, using the existing mobile request behavior. Keep the mobile More variant launcher unchanged.
- Browse all saved variants across modes, with the active variant's mode shown explicitly.
- Remove the separate desktop Generate again and Second opinion controls from this flow. Do not remove backend model support.
- Show the complete corrections list directly below the desktop result, with an explicit Explain action for each. Keep the mobile corrections launcher and sheet unchanged.
- Clicking a word or selecting a phrase first opens the same contextual action tooltip as mobile. Only choosing Dictionary, Translate, or Explain opens the selected tool. Do not request or generate content on word click alone.
- Show the chosen desktop tool in a fixed overlay above the original editor (z-index 60), without shifting or resizing either editor. Do not group unrelated tools in this panel.
- Desktop does not use More variant or Corrections launcher buttons or overlay views. Only the selected dictionary, translation, or explanation uses the overlay. Closing an explanation returns to its inline Explain action.
- Reduce desktop header height while keeping mobile header behavior and usable navigation controls.
- Keep the main result focused on reading, Text/Changes, speech, and Copy.
- Preserve mobile behavior and desktop editor alignment at 720p and 640p.

## Verification

- Verify initial editing, completed correction, no changes, pending variant, and request failure.
- Verify Strict and Rewrite variants can be browsed and the displayed variant is copied.
- Verify word actions and the corrections list with synthetic text and mocked paid endpoints.
- Check desktop at 1280x720, 1136x640, and a taller viewport; check mobile regression at 390px.
- Run web build, lint, and relevant existing behavior tests.

## Existing work

The active current-feature.md describes authentication. Keep it and unrelated changes intact. This separate UI scope was approved by the user's implement request.

## Implementation evidence

- [x] Desktop completion heading/count and cross-mode variant navigation.
- [x] Inline Strict/Rewrite choices beneath the original use mobile request behavior; desktop regeneration, second-model, and More variant launcher controls removed.
- [x] Always-visible corrections beneath the result and explicit explanation loading. The desktop overlay no longer renders either the choices or the list.
- [x] Original and result word/phrase selection opens the shared mobile tooltip first. Dictionary, translation, and explanation open individually in a higher-layer fixed overlay only after an action is chosen.
- [x] Desktop reading uses the mobile result component with desktop sizing; mobile popover/sheet behavior retained.
- [x] Browser checks at 1280x720, 1136x640, and 1440x900: editor geometry remains unchanged when the overlay opens. Inspected fixed positioning, z-index 60, and that the overlay receives pointer hits above the editor. Word and phrase translation plus explicit explanation were exercised with mocked endpoints.
- [x] Mobile 390px completion, variant controls, and corrections sheet checked in Playwright.
- [x] Header reduced from approximately 85px to 57px on desktop. At 1280x720, 1136x640, and 1280x700 both inline sections start at the same height beneath equal-height editor cards, with no horizontal overflow. Mobile retains its two launcher controls and has no desktop inline sections.
- [x] Automated coverage: cross-mode copy/navigation, Rewrite requests, pending/failure retention, initial/no-change state, explicit explanation, and original-word dictionary/translation actions.
- [x] Web tests: 72 passing across 18 files. Web build and lint passed. Tests cover the tooltip-before-panel sequence, phrase selection in Text and Changes, and selected-tool-only content. Old workspace tests mock authentication and use the actual tool entry points; toolbar assertions use accessible names instead of icon text.

Paid correction, translation, and explanation browser verification used mocked responses. No commit, merge, push, or deployment performed. Review remains manual; no findings or independent-review request are recorded.
