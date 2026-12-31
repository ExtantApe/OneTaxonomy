# OneTaxonomy Instructor

Lead a live class on a tree. The instructor runs the app; students open a page in any browser on the same network, type a short code (or scan the QR code), follow the scenes and answer by choosing. Phase 1: OneTaxonomy only, not yet released, and **not yet tried on a real Mac or in a real classroom**.

## What it does

1. Opens a `.onetaxonomy` bundle that includes its dataset and at least one lesson.
2. Starts a class and shows the address, a six-character code and a QR code.
3. Students follow the instructor's scene and step. The instructor can let them fold and unfold the tree on their own screens.
4. Is-clade and common-ancestor questions from the lesson's worksheets, counted live. The right answer is computed from the data and shown only when the instructor asks.
5. Ending the class drops every answer. **Save counts** writes counts per question and choice, and nothing else.

Studio can't write lessons yet. For a lesson to try, run `pnpm build`, then `node examples/make-sample-lesson.mjs sample.onetaxonomy`.

## Safety and privacy

Students may be children. The rules are enforced by the server ([`server/`](server)), not by the page.

- No accounts, names, email, cookies, analytics or internet use. No free text is accepted: open questions are left out.
- The server listens only on a private network address and answers only local peers, under its own address (so a web page elsewhere can't reach it by another host name).
- A student gets a random tag, kept in that browser tab. The instructor sees counts, never tags.
- Wrong codes are limited per device, the room holds 60, one device can join three times, and the instructor can lock the room.
- Teacher notes, model answers and author names are not sent to students.
- **Traffic is plain HTTP.** Someone else on the same network could read it, including the code. Locking the room stops new joins.

## Limits

- Many school networks block device-to-device traffic. A phone or laptop hotspot may be needed. Untested.
- If a network puts several students behind one address, only three of them can join.
- macOS may ask whether to allow incoming connections. The app isn't signed or notarized.
- Students follow scenes and steps, not the instructor's pan or zoom.
- No screen reader has been tried. The list view of the tree is the keyboard path (ADR 0010).

## Develop

```bash
pnpm build                                   # from the repo root
pnpm --filter onetaxonomy-instructor test    # session logic, instructor window, student page
cargo test --manifest-path apps/instructor/server/Cargo.toml
cd apps/instructor && pnpm app:dev           # needs Rust and Tauri's system libraries
```

## License

AGPL 3.0 only (AGPL-3.0-only). Copyright (C) 2026 EXTANT APE. See [LICENSE](../../LICENSE) and [NOTICE](../../NOTICE).
