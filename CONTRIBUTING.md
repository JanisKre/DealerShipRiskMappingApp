# Contributing & Development

Quick guide for working on **Dealership Risk Mapping**. The app is a local,
single-user Electron app; there is no backend deployment.

By participating in this project, you agree to abide by the
[Code of Conduct](./CODE_OF_CONDUCT.md).

## How to contribute

- **Bugs, ideas and questions:** open an
  [issue](https://github.com/JanisKre/DealerShipRiskMappingApp/issues) with
  the matching form. Report vulnerabilities privately, see
  [SECURITY.md](./SECURITY.md).
- **Changes:** send a pull request against `main`, from a fork or, with write
  access, from a branch. For larger changes, open an issue first, so that the
  approach is agreed before you spend time on it.
- **One topic per pull request.** Fill in the template and say what changes for
  users, what could go wrong and how you checked it.
- **Tests:** new functionality comes with automated tests, and a bug fix with a
  test that fails without it. If something cannot be tested automatically, say
  so in the pull request. Update the documentation in the same change.
- **Review:** a pull request is merged once the CI checks pass and the
  maintainer has approved it.

## Licence of contributions

The project is licensed under the
[GNU Affero General Public License, version 3](./LICENSE) (AGPL-3.0-only). By
submitting a contribution
(code, documentation, data or other material), you confirm that you have the
right to do so and you grant the maintainer
([JanisKre](https://github.com/JanisKre)) a perpetual, worldwide,
non-exclusive, royalty-free licence to use, change, sublicense and
distribute it under AGPL-3.0 and under any other terms,
including commercial licences. You keep the copyright in your contribution.

Confirm this by ticking the licence line in the pull request template. The
required check `licence-confirmation` stays red until the line is ticked, and
runs again when you edit the description.

## Setup

Requires: **Node.js ≥ 22**.

```bash
cd desktop-app
npm ci
npm run rebuild   # native modules for Electron, and the pre-commit hook
npm run dev
```

> After every `npm install` that touches `better-sqlite3`, `onnxruntime-node`,
> or `sharp`, run `npm run rebuild` — otherwise Electron won't load the
> native modules.

## Before every commit

```bash
npm run typecheck   # node + web
npm run lint        # 0 warnings allowed
npm run test:coverage   # Vitest with the coverage limits (80 %)
npm run build
npm run smoke       # starts the built app briefly where a display is available
```

## Conventions

- **TypeScript strict** — no `any` shortcuts at the IPC boundary.
- **IPC is the boundary.** Every new channel needs:
  1. A channel name as a constant in `src/shared/ipc-channels.ts`
  2. A Zod schema for the payload in `src/shared/ipc-schema.ts`
  3. A handler in the domain module under `src/main/ipc/handlers/`,
     registered through the validating `handle()` of `src/main/ipc/handle.ts`
  4. Exposure in the preload (`window.api`) — this is the only way the
     renderer reaches Node.
- **Shared types** live in `src/shared/` and are imported by both Main
  **and** Renderer — no duplicates.
- **Business logic** belongs in `src/main/services/`, not in handlers or
  React components.
- **Formatting:** Prettier (`npm run format`). No manual reformatting.

## Commit messages

Short, imperative, one topic per commit. Split up multiple changes.
Example: `Add hail zone lookup to risk.service`.

## Dependencies

`.npmrc` switches the install scripts of packages off (none is needed) and
lets `npm install` pick only versions that are at least three days old; npm
11.10 or later reads the second setting. For an urgent fix, run
`npm install <package> --min-release-age=0`. Packages come from
registry.npmjs.org only; CI checks the lockfiles for that.

## What doesn't belong in the repo

`node_modules/`, `out/`, `release/`, `dist/`, `*.log`, `.DS_Store`, local
data (`data/`), and the ONNX model (`resources/models/*.onnx`) are excluded
via `.gitignore`. **Never commit API keys or secrets** — the app manages
these at runtime via `safeStorage`; for development, set them as shell
environment variables (`GEMINI_API_KEY`, `LLM_API_KEY`, …). `.env` files and
`*.pem`/`*.key` files are ignored.

`npm run rebuild` (or `npm run hooks`) copies the pre-commit hook from
`.githooks/` into git's own hooks folder. It blocks a commit that adds a key,
a token or a secrets file, or anything but code and text under `training/`. Do not point `core.hooksPath` at `.githooks`: git
would then run whatever hooks a checked-out branch contains. Install gitleaks for the full rule set
(`brew install gitleaks`); without it the hook checks the common provider
key formats. CI runs gitleaks over the whole history as well. A false
positive goes into the allowlist in `.gitleaks.toml` with a reason, not past
the hook with `--no-verify`. Fake keys in tests are assembled at runtime
(`["AIza", "…"].join("")`) so that scanners do not flag them.

## Releasing

Pushing a tag matching `v*.*.*` triggers
[`.github/workflows/release.yml`](.github/workflows/release.yml), which
runs typecheck/lint/test/coverage/build/smoke/audit, then builds and publishes
unsigned macOS (dmg and pkg, arm64 only) and Windows (nsis) installers. Each release
also includes SHA-256 checksums, a CycloneDX SBOM of what the installer
ships (npm packages, Electron and the Chromium and Node.js in it), and GitHub
build provenance.

Start the workflow by hand before tagging: this dry run builds everything and
publishes nothing. It also stops when an Electron release of the same major
has been out for more than three days.

```bash
# bump "version" in desktop-app/package.json first, then:
git tag v0.2.0
git push origin v0.2.0
```

Only repository admins can push a `v*` tag, and a pushed tag can be neither
moved nor deleted. The workflow builds the installers and keeps them as
artifacts of the run (`installers-…`), where they can be inspected; it stops
early if the tag is not the version in `package.json`. The maintainer then
approves the `publish-release` job (environment `release`):
it checks the file list and checksums, attests the installers, creates the
release and publishes it (`desktop-app/scripts/publish-release.mjs`). The job
never takes over an existing release or draft; if it reports one, check where
it comes from, delete the draft and run the failed job again. A new installer
target has to be added to the file list in that script; a test compares it
with `electron-builder.json`. Published releases are immutable: the tag and
the assets are locked, so a faulty release is followed by a new version.

Installed apps offer a release only after it is signed. On the maintainer's
computer, inside the repository:

```bash
cd desktop-app && npm run update:create-key           # once
node ~/.dealership-risk/sign-update.mjs sign v0.2.0   # after each release
```

`update:create-key` asks for a passphrase and writes three files to
`~/.dealership-risk/`: the encrypted private key (`update-key.json`), the list
of public keys and a copy of the signing script. It also adds the public key
to `src/main/services/core/update-keys.json`; commit that one. Keep a copy of
the private key file off the computer. The release workflow stops when the
app holds no key.

A reserve key is made with another path
(`node ~/.dealership-risk/sign-update.mjs create-key /Volumes/stick/key.json`).
It only helps if its public key is in the released app before the first key is
lost.

`sign` downloads the installers and checks with GitHub's build provenance
that `release.yml` built them from this tag, that the tag is on `main` and
that the tagged app trusts exactly the keys in your list. It then shows the
commits since the release before and the changed files that decide what is
built and signed. Read them before you type the passphrase: the signature
covers whatever is in these commits. It writes
`update-signatures/v0.2.0.json`. Push that file to `main`; until then
installed apps say that the version is not released for installation yet.
Deleting the file takes the offer back for apps that have not updated.

Always sign with the copy in `~/.dealership-risk/`, not with the script in the
repository. When the script changes, read the change before you replace the
copy. Never put the key or its passphrase into a repository, a workflow
secret or a chat.

Starting the workflow by hand is a dry run: it builds the chosen branch,
checks the resulting files and publishes nothing. Do one before a tag when the
workflow, the script or an installer target changed.

Branch and tag rules are documented in
[`.github/rulesets/README.md`](.github/rulesets/README.md).

The release download buttons in the root [README](README.md) link to
fixed filenames (`releases/latest/download/...`), so they always point to
whatever the most recent release published — no manual link updates needed.
