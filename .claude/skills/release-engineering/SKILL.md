---
name: release-engineering
description: Prepare trustworthy Electron releases and release metadata without assuming code-signing certificates.
---

# Release engineering

- Releases are produced from versioned tags and must run the full verification
  suite before packaging. The "Protect release tags" ruleset lets only
  repository admins create `v*` and `model-*` tags; nobody can move or
  delete them ("Release tags: immutable"). The workflow must not create tags
  itself.
- Releases are immutable: a published release keeps its tag and its assets.
  The build jobs therefore have a read-only token and only hand over workflow
  artifacts. The `publish-release` job waits in the `release` environment for
  the maintainer's approval, then checks, attests and publishes them with
  `scripts/publish-release.mjs`. It installs no packages. A faulty
  release is fixed with a new version, never by replacing assets.
- Release jobs do not use the npm cache, and checkouts set
  `persist-credentials: false` and no `ref`: every job works on the commit
  that started the run and checks that.
- Only the push of a tag publishes. A run started by hand is a dry run. Do not
  add inputs that choose another ref.
- A release reaches installed apps only after the maintainer signed it
  (`~/.dealership-risk/sign-update.mjs`, CONTRIBUTING.md) and `update-signatures/<tag>.json`
  is on `main`. The private key stays with the maintainer: never create it,
  ask for it or its passphrase, move it to GitHub, or replace the files in
  `~/.dealership-risk/`.
- Build platform artifacts with `electron-builder --config
  electron-builder.config.cjs` (electron-builder.json plus the checksums of the
  locked Electron), then generate SHA-256 checksums and a CycloneDX SBOM
  (`scripts/create-sbom.mjs`; `npm sbom` leaves out packages that build tools
  also use, and what is inside Electron).
- Installed macOS apps check the ad-hoc signature of a new version before they
  swap themselves for it; the build job checks it too. Do not switch
  `resetAdHocDarwinSignature` off.
- Generate GitHub build provenance attestations when the repository supports
  them. Never claim an artifact is signed when signing certificates are absent.
- Keep release filenames, README download links, version badges, changelog, and
  package metadata consistent.
- Document unsigned macOS/Windows behavior until notarization and signing are
  available.
