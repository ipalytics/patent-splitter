# Patent Splitter ✂️

Split bulk patent files into individual documents.

A USPTO weekly full-text zip holds one large file with thousands of patents in it.
`patent-splitter` streams it and emits each document exactly as it appears in the source, byte for
byte, using memory bounded by the largest document.

## Install

Needs Node.js 20.11+, or 21.2 and later.

```sh
npm install --global patent-splitter
patent-splitter --help

# Or run it without installing
npx patent-splitter --help

# Or as a library
npm install patent-splitter
```

## Formats

The format comes from the member name inside the zip, or `--format`.

| Bulk product, years | Member in the zip  | Format | Output file (CLI)                      |
| ------------------- | ------------------ | ------ | -------------------------------------- |
| `ptgraps` 1976-2001 | `pftaps*_wkNN.txt` | `aps`  | `pftaps19760106_wk01/USRE28671.txt.gz` |
| `ptgrxml` 2002-04   | `pg*.xml`          | `pg`   | `pg020101/USD452599S1.xml.gz`          |
| `ptgrxml` 2005-     | `ipg*.xml`         | `ipg`  | `ipg251230/USD1107373S1.xml.gz`        |
| `appxml` 2001-04    | `pa*.xml`          | `pa`   | `pa010315/US20010000001A1.xml.gz`      |
| `appxml` 2005-      | `ipa*.xml`         | `ipa`  | `ipa251225/US20250386756A1.xml.gz`     |

`ipg` and `ipa` members also hold sequence listings (`sequence-cwu`) as separate documents, with ids
like `US6838079B2-SEQLST-1` and `part: "sequence"`.

`.sgm` members are skipped: the `.xml` in the same zip has the same documents in a later DTD.

## CLI

```sh
patent-splitter pftaps19760106_wk01.zip --out split/
# 1379 documents from 1 members to split/
```

This writes one gzipped document per file, `split/<zip name>/<id>.<ext>.gz`, plus
`split/manifest.jsonl`. A repeated `id` within a run gets `-<index>` appended. A document with no
readable number stops the run with an error. `--skip-sequences` writes no files for sequence
listings; the manifest still lists them, with a `null` `path`. `--out` must be empty or absent;
`--force` writes into a non-empty one (old files stay, the manifest is rewritten).

### Revisions and repeated ids

The output folder is named for the zip, not the member inside it. A revision zip restates its week
in a member with the original's name, and both copies are kept:

```
ipg230509.zip     → split/ipg230509/US11641973B2.xml.gz      (sha256 f348935f…)
ipg230509_r1.zip  → split/ipg230509_r1/US11641973B2.xml.gz   (sha256 00ce6516…)
```

The splitter keeps every copy and never picks one. Across the corpus (2026-11-21 scan), 415,881
ids appear in more than one zip:

- **Revisions** (`_r1`, `_r2`): 415,860 ids. 391,754 are byte-identical copies; 24,106 differ
  (22,917 applications, 1,189 grants).
- **APS:** 21 grants that a later week reprints with their original issue date, such as
  `US4703433` in `pftaps19871027_wk43` and `pftaps19871110_wk45`. 18 of the 21 differ.

Kind codes keep A2 and A9 republications distinct, and no zip repeats an id.

## Library

```js
import { fileSource, split } from "patent-splitter";

const source = await fileSource("pftaps19760106_wk01.zip");

for await (const doc of split({ source })) {
  // doc.bytes is a Buffer of the exact document bytes.
  console.log(doc.id, doc.date, doc.bytes.length); // USRE28671 1976-01-06 24068
}
```

`split` streams: it holds one document at a time, not the zip's contents.

## Manifest

One JSON line per document (examples from the 1976 week above, except `kind`):

- `source`: `pftaps19760106_wk01.zip`. The zip path as given.
- `sourceSha256`: `8581fea5…`. SHA-256 of the zip. Taken from patent-fetch's `.zip.json` sidecar
  when present.
- `member`: `pftaps19760106_wk01.txt`. The file inside the zip.
- `index`: `0`. The document's position in its member, from 0.
- `offset`: `42`. Where the document starts in the unzipped member, in bytes.
- `length`: `24068`. The document's size in bytes.
- `sha256`: `aea29b2b…`. SHA-256 of the document bytes.
- `type`: `grant`. `grant` or `application`.
- `number`: `RE28671`. The canonical USPTO number: type prefix (`D`, `PP`, `RE`, `H`, `T`, or none)
  plus digits without leading zeros. Applications use the 11-digit publication number.
- `sourceNumber`: `RE0286710`. The number field as written in the source (APS `WKU`, with its
  check digit).
- `kind`: `B2`, `A1`, …. The USPTO kind code. Always `null` for APS, which doesn't record one.
- `date`: `1976-01-06`. Issue or publication date.
- `id`: `USRE28671`. `US` + `number` + `kind`. This is the common search form (Google Patents and
  Espacenet write `USD452599S1`), but it isn't an official registry ID. APS ids have no kind, so
  they read `US3930275`, not `US3930275A`.
- `part`: `patent`, or `sequence` for a sequence listing.
- `path`: `pftaps19760106_wk01/USRE28671.txt.gz`. The output file, relative to `--out`. `null`
  for a sequence listing skipped with `--skip-sequences`.
- `warnings`: `["WKU check digit: expected &, got 1"]`. Only present when there are any.

A member with bytes before its first document (the APS header line), or with a header and no
documents at all, also gets one line with `source`, `sourceSha256`, `member`, and `headerLength`,
so the member can be rebuilt exactly. Lines follow member order.

## Development

```sh
nvm use
npm install
npm run check
PATENT_DATA=<dir> npm run test:real  # opt-in: splits one real week per format
```

`PATENT_DATA` is a [patent-fetch](https://github.com/ipalytics/patent-fetch) disk store, which keeps
each zip at `uspto/<product>/<year>/<zip>`.

### Releasing

Releases use [Changesets](https://github.com/changesets/changesets) and
[release.yml](.github/workflows/release.yml), which publishes to npm with trusted publishing (no tokens).

1. In any PR that changes what ships, add a changeset with `npx changeset` (needs the Node version in
   [.nvmrc](.nvmrc)).
2. Merging to `main` opens or updates the "Version Packages" PR.
3. Merging that PR publishes. If its CI is waiting, click "Approve and run" first.

For a canary of the unreleased changesets on `main`, run Actions → Release → Run workflow, then
install with `npm i patent-splitter@canary`.

### Full-corpus scan

`scripts/scan.mjs` splits every zip under `--root` and writes no documents. Its JSONL report has a line per warning, repeated id within a zip, and identity error,
and a closing line per zip. That line checks that each member's header plus its documents add up
to the member's unzipped size, so nothing is dropped. Reruns skip zips already reported, and
`--shard K/N` splits the work across processes:

```sh
for k in 1 2 3; do node scripts/scan.mjs --root <dir> --shard $k/3 --ids tmp-scan/ids & done; wait
```

`--ids DIR` also writes each document's identity and sha256 to `DIR/<zip path>.jsonl.gz`, for
finding the same id across zips. The whole corpus (about 4,000 zips, 1.8 TB unzipped) takes about
half an hour on an M2 in three shards.

[AGENTS.md](AGENTS.md) has the code rules and the full command list.
