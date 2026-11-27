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
  The workflow therefore builds into a draft, and the `publish-release` job
  waits in the `release` environment for the maintainer's approval. A faulty
  release is fixed with a new version, never by replacing assets.
- Release jobs do not use the npm cache, and checkouts set
  `persist-credentials: false`.
- Build platform artifacts with `electron-builder`, then generate SHA-256
  checksums and a CycloneDX SBOM.
- Generate GitHub build provenance attestations when the repository supports
  them. Never claim an artifact is signed when signing certificates are absent.
- Keep release filenames, README download links, version badges, changelog, and
  package metadata consistent.
- Document unsigned macOS/Windows behavior until notarization and signing are
  available.
