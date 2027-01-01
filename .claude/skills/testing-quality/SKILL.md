---
name: testing-quality
description: Extend the repository's unit, coverage, smoke, and regression verification.
---

# Testing quality

- Add focused tests for new business logic and boundary conditions.
- Keep tests deterministic and independent of live external APIs; use fixtures
  or mocks for network and model behavior.
- Run typecheck, lint, unit tests, coverage, and production build before handoff.
- Preserve a coverage threshold that prevents regression without pretending
  untested UI paths are covered. Coverage counts every source file
  (`coverage.include` in `vitest.config.ts`), also those no test loads; the
  thresholds sit just below the measured figures. Raise them when coverage
  rises, never lower them to make a change pass.
- The end-to-end tests count too: on Linux, CI records the lines they run and
  adds them to those of the unit tests (`scripts/e2e-coverage.mjs`, its
  `MIN_LINES` is a ratchet as well). The table in the summary of the CI run
  shows where lines are left; look there before writing a unit test for a page
  the end-to-end tests already use.
- CI runs the unit and end-to-end tests in parts, each in its own job
  (`--shard`), and applies the coverage thresholds to all parts together in
  the job `verify`. `verify` and `platforms (…)` are the required checks: a
  new check job counts only once it stands in the `needs` of one of them.
- Component tests opt in to jsdom per file. Renderer: `renderWithProviders`
  (`src/renderer/src/test`), a fake `window.api`. Training studio:
  `renderStudio` (`src/studio/test`), spies on `api`, made-up sites only; it
  gives the canvases a size, `canvas().at(x, y)` says where an image point is
  on screen, and `advance(ms)` lets time pass in steps, so that timers started
  by an update run too.
- Add an Electron smoke/E2E test when a user-visible workflow cannot be
  meaningfully verified by unit tests.
- E2E tests start the app through `launchApp` in `e2e/app.ts`, which keeps
  the window hidden on local runs (`DRM_E2E_HIDDEN`, honoured by unpackaged
  builds only) so a run never takes the screen or keyboard focus;
  `DRM_E2E_SHOW=1` shows it. CI keeps the window shown: under xvfb a hidden
  window rendered the dark theme incompletely for the axe contrast checks. Drive the UI through Playwright, not OS-level input, so tests keep
  working without a visible, focused window.
