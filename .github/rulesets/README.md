# Repository rulesets

The rulesets of this repository as they are set on GitHub. GitHub is the
live state; these files are the reviewed copy. Change a file here first, then
apply it, so that a change to the rules shows up in the history.

| File                      | Ruleset on GitHub                   | Bypass      | What it enforces                                                                                |
| ------------------------- | ----------------------------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| `main-integrity.json`     | Main: integrity (no bypass)         | nobody      | No force-push, no deletion, linear history on `main`                                            |
| `main-review-and-ci.json` | Main: review and CI                 | repo admins | Pull request, code-owner approval, required checks, CodeQL results, signed commits, squash only |
| `tags-immutable.json`     | Release tags: immutable (no bypass) | nobody      | `v*` and `model-*` tags cannot be moved or deleted                                              |
| `tags-creation.json`      | Protect release tags                | repo admins | Only admins create tags, whatever their name, and the tags must be signed                       |

Both rulesets that carry an admin bypass also require signatures
(`required_signatures`: signed commits on `main`, signed tags), as the JSON
files and the live rulesets on GitHub say. A bypass applies to the whole
ruleset, the signature rule included.

One of the required checks, `licence-confirmation`, looks for the ticked licence
line of the pull request template. It lets the maintainer's and Dependabot's
pull requests pass without it. It is a job of the Dependency Review workflow,
which contributors may start.

The split is deliberate. The maintainer pushes to `main` directly, so the
review and CI rules carry an admin bypass. The rules that protect history do
not: they bind the maintainer, every coding agent and every token alike.

Tag creation covers every name, not only `v*` and `model-*`: the app's update
check up to v0.8.1 also reads a release tagged `1.2.3` without the `v`.

## Apply a change

```bash
gh api repos/JanisKre/DealerShipRiskMappingApp/rulesets --jq '.[] | "\(.id)\t\(.name)"'
gh api -X PUT repos/JanisKre/DealerShipRiskMappingApp/rulesets/<id> --input .github/rulesets/<file>.json
```

A new ruleset is created with `-X POST` on `.../rulesets`. The files can also
be imported under Settings → Rules → Rulesets → Import a ruleset.

## Actions policies

Who may start a workflow, and by which event (Settings → Actions → Policies).
The reviewed copies are in `.github/actions-policies/`:

| File                        | What it enforces                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `allowed-events.json`       | Workflows start only by `push`, `pull_request`, `schedule` or `workflow_dispatch`                                         |
| `admin-only-workflows.json` | Only repository admins start a workflow, except CI, Dependency Review and Pages, which pull requests of contributors need |

A new workflow file is therefore admin-only until it is added to the
exceptions. Apply a change like a ruleset, with
`gh api -X PUT repos/JanisKre/DealerShipRiskMappingApp/actions/policies/<id> --input <file>`
(`-X POST` on `.../actions/policies` for a new one).

## Settings outside the rulesets

These live in the repository settings and are not stored as files:

- Actions: only GitHub-owned actions and `ossf/scorecard-action`, pinned to a
  commit (by `.github/workflows/actions.lock`); the default `GITHUB_TOKEN` is
  read-only and cannot create or approve pull requests.
- Workflows of pull requests from forks run only after the maintainer
  approves them ("Require approval for all external contributors").
- Releases are immutable: once published, the tag and the assets are locked.
- Environment `release`: the maintainer approves each run of the job that
  creates and publishes a release; only `v*` tags and `main` may deploy to it.
- Environment `model-publish`: the maintainer approves each upload to the
  Hugging Face Hub, without an admin bypass; only `main` may deploy to it.
- Environment `github-pages`: only `main` may deploy.
- Pull requests merge by squash only.
- Secret scanning with push protection, Dependabot alerts and security
  updates, CodeQL default setup (extended query suite), private
  vulnerability reporting.

## Limits

- An admin can edit or disable a ruleset. A token that carries the
  repository's Administration permission can do the same, so day-to-day
  tokens should not carry it.
- Anyone with write access can still change one of the three workflows that
  are open to contributors (CI, Dependency Review, Pages) on their own branch
  and give it a write token and an OIDC token.
  Environments protect the workflows on `main`, not that, so write access
  goes only to people the maintainer trusts (the current collaborators are),
  and a release attestation is checked against its tag (`--source-ref`),
  which only admins create.
- CI and release installs run with `--ignore-scripts`: the runners' npm 10
  does not read `allowScripts` in package.json. No check needs a script;
  the release builds the native modules for Electron with `npm run rebuild`.
- Push rules (file size, file extensions, paths) are not available for
  public repositories on a personal account. The pre-commit hook and CI
  cover secrets; `.gitignore` covers model binaries and build output.
