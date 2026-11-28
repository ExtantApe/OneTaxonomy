# Releasing

One description everywhere: each `package.json` (`description`, `keywords`) is the source; GitHub's description and topics are synced from the root `package.json` before each release, npm takes each package's at release, and the Release workflow refuses to publish if GitHub differs.

1. Bump the same `version` in every `packages/*/package.json` (lockstep, ADR 0007), update `CHANGELOG.md`, commit as `Release x.y.z`, tag `vx.y.z`, and push the commit and the tag.
2. The Release workflow has two jobs. The build job checks that the tagged commit is on `main`, then tests, builds and packs every package except `payload`. The publish job publishes the packed files straight to npm with provenance, through trusted publishing (OIDC, no stored token). No approval step follows, so tag only a release that is ready to be public. Prereleases go to the `alpha` dist-tag once a package has a stable version; before that they are also `latest`.
3. Confirm each package with `npm view <package-name>@x.y.z version`. It should print `x.y.z`.

Every release note opens with a line saying whether it is a security release and what a host must do.

Running the workflow again skips each package whose version is already on npm and publishes the rest, so a rerun can finish a release that stopped partway. If npm can't say whether a version is there, the job fails.

Pushing the `vX.Y.Z` tag publishes, so a session pushes it only after checks and the security review pass. Push the release commit to `main` before the tag. Sessions never run `npm publish` by hand and never handle npm sign-in or tokens.

`@extantape/payload-plugin-onetaxonomy` (`packages/payload`) moves in lockstep, but the Release workflow leaves it out until the owner has published its first version by hand and set up its trusted publisher as below. Then remove `grep -v -x payload` from the pack step in the build job.

The owner publishes a new package's first version by hand (`pnpm publish --access public` in each `packages/*` folder, `core` first; pnpm turns `workspace:^` into the real version), because npm can only trust a workflow for a package that exists; then, once per package:

```bash
npm trust github <package-name> --repo ExtantApe/OneTaxonomy --file release.yml --environment npm-publish --allow-publish --yes
```

A new package's trusted publisher is set with this command. It allows direct publishing and names the `npm-publish` environment. A package that is already set up keeps its current trusted publisher until the owner replaces it. npm can't edit a trusted publisher, so replacing one means revoking the old one first, then running this command.
