---
name: ui-system
description: Build or change renderer UI (pages, dialogs, panels, map cards, settings, texts) with the app's one shadcn/ui system.
---

# UI system

Read `docs/ui-system.md` and `docs/ui-feedback.md` before changing anything
in `desktop-app/src/renderer/src/components/`. In short:

- Only shadcn/ui components from `components/ui/`; no raw `<button>`,
  `<details>`, native date or range fields, hand-made menus, chips or tabs.
  Reuse existing panels and dialogs before building new ones.
- Folding: `common/FoldableCard` for cards, `common/Disclosure` for sections,
  `map/MapCard` over the map. Folded by default; "Advanced …" last.
- Button roles by variant, sizes only through `size` (`icon-sm`, `icon-xs`,
  `xs`), never `className` overrides. Icon-only buttons are `HintButton`.
- One ⓘ for background, at most one helper line. Disabled controls say why.
- Autosaved edits: `markAutosaved()`, no toast. Explicit actions: one
  `notify` toast. Destructive: confirm `Dialog` or Undo. Errors as `cause`,
  never raw codes.
- Dates with `isoDate` / `formatDateTime`, numbers with `lib/format`.
- Every string in en/de/fr; US spelling, German "du", shared terms from the
  doc's table; plurals with `_one` / `_other`.
- Check in the running app in EN and DE, light and dark, with the assistant
  panel open and closed; `npm run test:e2e` runs axe.
