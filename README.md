# OneTaxonomy

<picture><source media="(prefers-color-scheme: dark)" srcset="brand/oneorigin/marks/onetaxonomy-dark.svg"><img src="brand/oneorigin/marks/onetaxonomy-light.svg" alt="" width="96" height="96"></picture>

A source-available framework for importing, curating, browsing and publishing **scientifically faithful** taxonomic classifications and phylogenetic trees: for developers, and for teachers, museums, researchers and animal keepers who don't write code.

Part of the [OneOrigin suite](https://github.com/ExtantApe/OnePhylogeny/blob/main/docs/oneorigin/README.md): four independent tools, with no subscriptions, that work alone or together. OneTaxonomy is the widest view, followed by [OneLineage](https://github.com/ExtantApe/OneLineage) (not built yet), [OnePhylogeny](https://github.com/ExtantApe/OnePhylogeny) and [OnePedigree](https://github.com/ExtantApe/OnePedigree).

> **Status: early alpha.** The five `onetaxonomy-*` packages and the Payload plugin are on npm as `0.1.0-alpha.4`, and the Mac app is 0.2.0 on GitHub Releases. 633 automated tests pass: 249 in the Payload plugin, 132 in the React views, 111 in core, 68 in the Mac app, 63 in the importers and the rest in layout and lessons. The NEXUS and phyloXML readers are tested on hand-written files, not on exports from MrBayes, BEAST or other programs. The plugin has run in the example site on one machine, never on a deployed site or on Postgres. No screen reader has been tried. The Mac app isn't notarized and can't update itself yet. See [limitations](docs/architecture/limitations.md) and [the phase plan](docs/architecture/phase-plan.md).

## Principles

- **Science and display are separate.** Data lives in immutable, checksummed snapshots; views only project it.
- **A classification is not a phylogeny.** Ranks and names are never treated as evidence of common ancestry.
- **Only supported clades are called clades.** Monophyly is `monophyletic`, `not-monophyletic` or `indeterminate`, always relative to a named hypothesis, with reasons and caveats.
- **Missing stays missing.** Unmapped taxa, unresolved polytomies, unrooted trees, partial sampling and unknown status are reported, never guessed.
- **Your sources, your choice.** OneTaxonomy ships adapters for the sources you pick, and no data of its own.

The full rules are in [scientific invariants](docs/architecture/scientific-invariants.md).

## Packages

| Package | What it does | Status |
| --- | --- | --- |
| [`@extantape/onetaxonomy-core`](packages/core) | Records, validation, bounded traversal, MRCA, tri-state monophyly, curated selections, coverage reports, snapshot checksums and diffs, views (actions, undo/redo, filters, highlights, projection), JSON Schema. No dependencies; runs anywhere. | Working |
| [`@extantape/onetaxonomy-import`](packages/import) | Source adapters (CSV/TSV, Darwin Core Archive, JSON, Newick, NEXUS, phyloXML), reconciliation, selective imports, community presets | Working |
| [`@extantape/onetaxonomy-layout`](packages/layout) | Rectangular, phylogram/time (only when valid), radial and sunburst layouts as plain coordinates | Working |
| [`@extantape/onetaxonomy-react`](packages/react) | Server-renderable SVG tree, accessible keyboard outline, explorer (undo/redo, drag, overlays, inspector, clade selector, SVG/PNG/JSON exports), lesson player | Working |
| [`@extantape/onetaxonomy-education`](packages/education) | Lesson decks (scenes, cameras, annotations, reveals) and worksheets with answers computed from the data | Working |
| [`@extantape/payload-plugin-onetaxonomy`](packages/payload) | Payload plugin: sealed snapshots checked by checksum, staged and published, views pinned to them, import jobs that turn source files into staged snapshots, people's own proposals that a curator can accept into a new staged version, a bounded read API (name search, ancestors, descendants, MRCA, coverage, projected views, exports) behind the host's access rules, with optional tenant scope, and admin panels for publishing, import progress and deciding on proposals | Early alpha, on npm: tested on Payload with an in-memory MongoDB and in the example site on one machine, not yet on a deployed site |
| [`apps/studio`](apps/studio) | OneTaxonomy for Mac (Tauri 2): open checklists, Darwin Core Archives, Newick, NEXUS and phyloXML trees and snapshots; browse them; collapse weak branches, add a tree to an open checklist and link its tips to taxa (proposed by exact name, confirmed by you), compare two trees, and reroot or midpoint-root as a new tree; save views and sealed snapshots (never over the file that was opened), and save and open `.onetaxonomy` bundles (a documented ZIP with a manifest and checksums) | 0.2.0 on GitHub Releases. Not notarized, and it can't update itself yet |
| [`apps/instructor`](apps/instructor) | OneTaxonomy Instructor (Tauri 2): lead a live class from a lesson bundle; students join from a browser on the same network with a short code and answer clade and common-ancestor questions by choosing | Built, not released. Not yet tried on a Mac or in a classroom |
| [`apps/payload-example`](apps/payload-example) | A small Payload and Next.js site that uses the plugin: two roles, public pages that draw published views on the server, and proposals that record people by id, with a public handle shown beside it. Runs on your machine with a throwaway in-memory database | An example. Checked over HTTP by its smoke test; nobody has clicked through its admin yet |

## Install

You need Node 22 or later. To use the library in your own project:

```bash
npm install @extantape/onetaxonomy-core
```

The other packages in the table install the same way. To work from a clone of this repository, use pnpm:

```bash
pnpm install
pnpm build
```

The Mac and Windows apps are under [Install the app](#install-the-app) below.

## Use it

From a clone, after `pnpm build`, this runs the examples in `examples/`:

```bash
pnpm --filter @extantape/onetaxonomy-examples start
```

In your own code, ask whether a taxon is a clade, using a snapshot you have imported:

```js
import { assessTaxon, indexDataset } from '@extantape/onetaxonomy-core'

const data = indexDataset(snapshot)
const result = assessTaxon(data.classification('traditional'), 'c:reptilia', data.phylogeny('archelosauria'))
// { status: 'not-monophyletic', reason: 'missing-descendants', missing: ['t-aves'], hypothesis: { id: 'archelosauria', version: '1' }, … }
```

Curate a selective import from a checklist (see `examples/selective-import.mjs`):

```js
import { csvAdapter, selectiveImport, toSnapshot } from '@extantape/onetaxonomy-import'

const read = await csvAdapter({ source: mySource }).read(csvText)        // Darwin Core column names by default
const full = toSnapshot(read, { id: 'my-checklist', version: '2026-03', createdAt })
const { snapshot, coverage } = selectiveImport(full, {
  id: 'my-selection', title: 'Kept groups', version: '1', classification: full.classifications[0].id,
  roots: [{ concept: turtlesId, policy: { kind: 'rank', ranks: ['species', 'subspecies'] } }],
}, { id: 'curated', version: '1', createdAt })
// snapshot: chosen taxa + ancestor paths only; coverage: what was left out, per root
```

## Test it

```bash
pnpm build && pnpm typecheck && pnpm test
```

A pass is every step exiting 0 with no failing test. This is the order CI runs them in. CI then runs the example site's smoke test, `pnpm --filter @extantape/onetaxonomy-payload-example smoke`, which starts the site on a throwaway in-memory database and checks it over HTTP. CI also runs a leak check, `bash scripts/leak-check.sh`.

## Install the app

### Mac

Download the latest `.dmg` from this repository's [Releases](https://github.com/ExtantApe/OneTaxonomy/releases) page (tags `desktop-v*`) and drag OneTaxonomy to Applications. The app isn't notarized, so macOS blocks the first launch. Use either way past the warning:

- **System Settings:** try to open the app once, then go to System Settings > Privacy & Security, scroll down, click **Open Anyway**, and click **Open** when the warning comes back. Apple says to do this only for an app you trust.
- **Terminal:** `xattr -dr com.apple.quarantine "/Applications/OneTaxonomy.app"`

### Windows

Download the latest `x64-setup.exe` from the same [Releases](https://github.com/ExtantApe/OneTaxonomy/releases) page and run it. It installs for your account only and doesn't need administrator rights. The installer isn't signed yet, so Windows SmartScreen may say it protected your PC: click **More info**, then **Run anyway**. Do this only for an installer you downloaded from that page. Uninstall it from Settings > Apps.

## Documentation

- [Architecture](docs/architecture/architecture.md), [data schema](docs/architecture/data-schema.md), [decisions (ADRs)](docs/architecture/adr/README.md)
- [Phase plan](docs/architecture/phase-plan.md), [backlog](docs/architecture/backlog.md), [limitations](docs/architecture/limitations.md)
- [Fixtures](fixtures/README.md), [releasing](RELEASING.md)

## Citing

If OneTaxonomy helps your research, cite it from `CITATION.cff`. GitHub's **Cite this repository** button reads the same file. There's no DOI yet.

## Contributing

Work on a branch and open a pull request. CI must pass before it can merge. The project that owns this repo reviews and merges every pull request. Code from outside contributors comes by pull request too. Update this README in the same pull request when a change makes it wrong. Studio standards are at [github.com/ExtantApe/standards](https://github.com/ExtantApe/standards).

## License

AGPL 3.0 only (AGPL-3.0-only). Copyright (C) 2026 EXTANT APE. See [LICENSE](LICENSE) and [NOTICE](NOTICE). This is an open source license. Data you import keeps its own license; OneTaxonomy records it with every snapshot.

### What this means for you

A plain summary, not the license itself. The LICENSE file is what counts.

- **Researchers, keepers, students and hobbyists:** use it for anything, free. Changes you keep to yourself stay yours.
- **If you share or sell a copy, changed or not:** give everyone who gets it the full source code under AGPL 3.0, and keep the copyright and license notices.
- **If you run a changed copy that people use over a network,** such as a website, a Payload site or an app that talks to your server: offer those people the source of your changed version under AGPL 3.0. Running it unchanged needs nothing extra.
- **If you build it into a larger program and share or host that:** the larger program generally has to be AGPL 3.0 too.
- **Businesses:** you can use it on these terms, commercial use included. To keep your changes private, ask EXTANT APE about a separate license.
- **Earlier releases:** versions published under PolyForm Noncommercial 1.0.0, and the oldest ones under MIT, stay under those licenses.
