---
name: repository-governance
description: Maintain contribution, review, issue, and release governance for this repository.
---

# Repository governance

Use this skill when changing `.github/`, contribution docs, branch rules, issue
templates, or pull-request workflows.

- Keep `main` protected with the two rulesets described in
  `.github/rulesets/README.md`. Integrity rules (no force-push, no deletion,
  linear history; immutable `v*` and `model-*` tags) have no bypass at all.
  Review and CI rules (pull request, code-owner approval, required checks,
  CodeQL results) bind every contributor; the owner may push to `main`
  directly. Never add a bypass to an integrity ruleset.
- Change a ruleset in `.github/rulesets/` first, then apply it on GitHub, and
  only when the owner asks for it. Read the live state back afterwards.
- Workflows of fork pull requests need the maintainer's approval, actions are
  allowlisted and locked to a commit (`.github/workflows/actions.lock`), and the default `GITHUB_TOKEN` is
  read-only. Do not loosen these settings. Do not add `pull_request_target`
  or `workflow_run` triggers, and give every job a `timeout-minutes`.
- Keep CODEOWNERS, issue forms, `SUPPORT.md`, `SECURITY.md`, and the PR template
  aligned with the actual project workflow.
- Prefer one focused PR per issue and require tests plus documentation for
  behavior changes.
- Never include secrets or sensitive dealership data in issues, fixtures, logs,
  screenshots, or examples.
- Verify the community profile after changing health files.
