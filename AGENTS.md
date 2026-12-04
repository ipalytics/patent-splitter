# AGENTS.md

Notes for AI agents (and humans) working in this repo.

## Write short, in US English

Applies to this file, the README, and chat replies: start with the point, and **tighten what you
edit instead of appending to it**. Use US English everywhere: code, docs, and replies.

## Local notes (optional)

If `tmp-AGENTS.md` exists in the repo root (gitignored, often a symlink), read it and follow it as
extra local context. Work briefs and handoffs also go in gitignored `tmp-*.md` files.

## What this is

`patent-splitter` streams a bulk patent file (a USPTO weekly zip, to start) and emits its individual
documents, byte for byte. The CLI ([bin/patent-splitter.mjs](bin/patent-splitter.mjs)) and the
library ([lib/](lib/)) are both products. The README documents `fileSource` and `split`; the
other exports in [lib/index.mjs](lib/index.mjs) are public but undocumented. Don't build `.d.ts`
output or `types` exports.

- **Bytes are exact.** No text decoding, no line-ending changes. APS text isn't valid UTF-8.
- **Memory is bounded** by the largest document, never the bulk file.
- **Formats are pluggable.** USPTO formats first, with room for others.
- **No parsing beyond the split:** a document's ID and kind, and nothing else. Field parsing is
  out of scope here; it belongs in a separate project.

## Code style

Same rules as [patent-fetch](https://github.com/ipalytics/patent-fetch):

- **Modern ESM JavaScript** (`.mjs`), developed on the Node version in [.nvmrc](.nvmrc). `lib/` and
  `bin/` run on every version in `package.json` `engines`, and CI tests each line: feature-detect
  newer built-ins, or write the few lines instead. Built-ins first.
  Import them with the `node:` prefix.
- **Async only.** No `*Sync` APIs, even in the CLI or tests.
- **Pure JS, JSDoc-typed, strictly checked** by `tsc` (TypeScript 7) with `checkJs` and `strict`.
  No `.ts` source. No `any`, `@ts-ignore`, or `@ts-expect-error` without a comment saying why.
  `noUncheckedIndexedAccess` is on, so guard indexed reads.
- **One object argument** (`split({ path, format })`). A function with one obvious argument may
  take it bare.
- **Arrow functions**, except where an arrow can't work (generators, `this`).
- **Imports:** `node:` built-ins, a blank line, then local files.
- **Tests** use `node:test` in `describe` suites, one per function or behavior, and assert literal
  expected values.
- **Paths next to a module:** `join(import.meta.dirname, "...")`.
- **Entry points** run behind `if (process.argv[1] !== undefined && (await realpath(process.argv[1])) ===
  import.meta.filename)`. Resolving `argv[1]` matches npm's bin symlinks; `import.meta.main` needs
  Node 22.18. They set `process.exitCode` and disable `no-console` per file with a
  reason.
- **CLI errors are one stderr line** starting `patent-splitter: `; unexpected ones add
  `unexpected error: `. `UsageError` messages start with the flag they're about.

## Dependencies

None at runtime, for now. A built-in or ~20 lines of our own code beats a package. Dev tooling
follows the same rule.

## Commands

```
npm run check        # lint + check:types + format + test (run before calling work done)
npm run check:types  # tsc / tsgo (JSDoc type check, no emit)
npm run lint         # oxlint
npm run format       # oxfmt --check
npm test             # node --test test/
npm run check:fix    # lint + format autofix
```

## Git

Don't commit or stage. The user reviews and commits. A PR that changes what ships (`bin/`,
`lib/`, or `package.json` fields users get, such as `dependencies`, `engines`, or `exports`) adds a
changeset (`npx changeset`). Dev-only tooling doesn't.

## Tuning these instructions

When the user corrects a pattern, or a mistake keeps coming back that a rule here would have
prevented, propose a short edit to this file. Tightening a rule beats adding one.
