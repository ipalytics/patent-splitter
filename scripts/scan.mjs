#!/usr/bin/env node

/* oxlint-disable no-console -- the script writes progress to stdout and errors to stderr */

import { createHash } from "node:crypto";
import {
  access,
  appendFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  truncate,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { gzip } from "node:zlib";

import { UsageError } from "../lib/errors.mjs";
import { formatFor } from "../lib/formats/index.mjs";
import { fileSource } from "../lib/source.mjs";
import { IdentityError, split } from "../lib/split.mjs";
import { listEntries } from "../lib/zip.mjs";

const gzipAsync = promisify(gzip);

const USAGE = `Usage: node scripts/scan.mjs --root DIR [--report FILE] [--shard K/N] [--ids DIR]

Split every zip under --root without writing documents, and append one JSON
line per finding and per zip to --report. Reruns skip zips already reported,
including ones that failed; to rescan everything, start a new report. A system
error (a missing file, a disk I/O error) stops the run, and a rerun redoes it.

Options:
  --root DIR      Corpus root (required): a directory of bulk zips, searched
                  recursively
  --report FILE   Report file (default tmp-scan/report.jsonl, or
                  tmp-scan/report-K-of-N.jsonl with --shard). Shards run at
                  the same time each need their own report.
  --shard K/N     Scan every Nth zip, starting at the Kth (1 <= K <= N)
  --ids DIR       Also write one line per document (id, identity, sha256) to
                  DIR/<zip path>.jsonl.gz, one gzipped file per zip. Use a new
                  report: one that already covers zips with no id file is an
                  error.
  -h, --help      Show this help`;

/**
 * @typedef {{ kind: "warning", zip: string, member: string, index: number, offset: number,
 *   id: string, sourceNumber: string | null, warnings: string[] }} WarningLine
 * @typedef {{ kind: "duplicate", zip: string, member: string, index: number, offset: number,
 *   id: string }} DuplicateLine
 * @typedef {{ kind: "identity-error", zip: string, member: string, index: number, offset: number,
 *   warnings: string[], message: string }} IdentityErrorLine
 * @typedef {{ kind: "zip", zip: string, formats: string[], members: number, documents: number,
 *   sequences: number, warned: number, duplicateIds: number,
 *   emptyMembers: { member: string, size: number }[],
 *   gaps: { member: string, expected: number, got: number }[], bytes: number, seconds: number,
 *   error: string | null, unscanned: boolean }} ZipLine
 * @typedef {WarningLine | DuplicateLine | IdentityErrorLine | ZipLine} ReportLine
 */

/**
 * One document's identity, for finding the same id across zips. `sha256` tells identical copies
 * from different ones.
 *
 * @typedef {{ zip: string, member: string, index: number, offset: number, length: number,
 *   type: "grant" | "application", id: string, number: string, sourceNumber: string | null,
 *   kind: string | null, date: string | null, part: "patent" | "sequence", sha256: string }} IdLine
 */

/**
 * Scan one zip with the library, writing nothing. A failure in the zip's content lands in the zip
 * line; a system error is thrown, so no zip line records a zip that was never read.
 *
 * @param {{ path: string, zip: string, ids?: boolean }} opts `path` is what to open, `zip` the
 *   name to record. `ids` also hashes each document and returns its `IdLine`.
 * @returns {Promise<{ lines: ReportLine[], ids: IdLine[] }>} the report lines, the `zip` line
 *   last; `ids` is empty unless asked for, and stops where an error stopped the scan
 * @throws {Error} a system error (one with a `syscall`, such as ENOENT or EIO)
 */
export const scanZip = async ({ path, zip, ids: withIds = false }) => {
  const started = performance.now();
  /** @type {ReportLine[]} */
  const lines = [];
  /** @type {IdLine[]} */
  const idLines = [];
  const formats = new Set();
  const ids = new Set();
  /** @type {Map<string, { header: number, total: number }>} */
  const members = new Map();
  let documents = 0;
  let sequences = 0;
  let warned = 0;
  let duplicateIds = 0;
  let bytes = 0;
  /** @type {string | null} */
  let error = null;
  /** @type {import("../lib/zip.mjs").Entry[]} */
  let entries = [];

  try {
    const source = await fileSource(path);
    entries = await listEntries({ source });

    for await (const doc of split({ source })) {
      const { member, index, offset, id, sourceNumber, warnings, part, format } = doc;
      formats.add(format);
      if (withIds) {
        const { type, number, kind, date, bytes: body } = doc;
        const sha256 = createHash("sha256").update(body).digest("hex");
        const length = body.length;
        idLines.push({
          zip,
          member,
          index,
          offset,
          length,
          type,
          id,
          number,
          sourceNumber,
          kind,
          date,
          part,
          sha256,
        });
      }

      if (part === "patent") {
        documents++;
      } else if (part === "sequence") {
        sequences++;
      }

      if (warnings.length > 0) {
        warned++;
        lines.push({ kind: "warning", zip, member, index, offset, id, sourceNumber, warnings });
      }

      if (ids.has(id)) {
        duplicateIds++;
        lines.push({ kind: "duplicate", zip, member, index, offset, id });
      }
      ids.add(id);

      const seen = members.get(member) ?? { header: offset, total: 0 };
      seen.total += doc.bytes.length;
      members.set(member, seen);
      bytes += doc.bytes.length;
    }
  } catch (err) {
    if (err instanceof Error && "syscall" in err) {
      throw err;
    }

    if (err instanceof IdentityError) {
      const { member, index, offset, warnings, message } = err;
      lines.push({ kind: "identity-error", zip, member, index, offset, warnings, message });
      error = `IdentityError: ${message}`;
    } else if (err instanceof Error) {
      error = `${err.name}: ${err.message}`;
    } else {
      error = `Error: ${String(err)}`;
    }
  }

  /** @type {{ member: string, size: number }[]} members with no documents: all header */
  const emptyMembers = [];
  /** @type {{ member: string, expected: number, got: number }[]} */
  const gaps = [];

  if (error === null) {
    for (const entry of entries) {
      let applicable = false;
      try {
        applicable = formatFor({ member: entry.name }) !== null;
      } catch {
        // split would have failed already; nothing to compare
      }

      if (!applicable) {
        continue;
      }

      const seen = members.get(entry.name);
      if (!seen) {
        emptyMembers.push({ member: entry.name, size: entry.size });
        continue;
      }

      const got = seen.header + seen.total;
      if (got !== entry.size) {
        gaps.push({ member: entry.name, expected: entry.size, got });
      }
    }
  }

  lines.push({
    kind: "zip",
    zip,
    formats: [...formats].toSorted(),
    members: members.size,
    documents,
    sequences,
    warned,
    duplicateIds,
    emptyMembers,
    gaps,
    bytes,
    seconds: Math.round((performance.now() - started) / 100) / 10,
    error,
    unscanned: error !== null,
  });

  return { lines, ids: idLines };
};

/**
 * @param {string} value
 * @returns {{ k: number, n: number }}
 * @throws {UsageError}
 */
const parseShard = (value) => {
  const match = /^(\d+)\/(\d+)$/.exec(value);
  const k = Number(match?.[1]);
  const n = Number(match?.[2]);
  if (!match || k < 1 || k > n) {
    throw new UsageError(`--shard: expected K/N with 1 <= K <= N, got ${value}`);
  }

  return { k, n };
};

/**
 * Read the zips already done, and cut the report back to its last `zip` line. A zip's lines are
 * appended in one write, so anything after that line is an interrupted zip (possibly a torn
 * line) that a rerun redoes.
 *
 * @param {string} report
 * @returns {Promise<Set<string>>} zips with a `zip` line; empty when the report doesn't exist
 * @throws {Error} for a malformed line before the last `zip` line
 */
const doneZips = async (report) => {
  const done = new Set();
  /** @type {Buffer} */
  let bytes;
  try {
    bytes = await readFile(report);
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") {
      return done;
    }

    throw err;
  }

  let keep = 0;
  /** @type {number | null} 1-based number of the first malformed line */
  let malformed = null;
  for (let start = 0, number = 1; start < bytes.length; number++) {
    const newline = bytes.indexOf(0x0a, start);
    const end = newline === -1 ? bytes.length : newline + 1;
    const text = bytes.subarray(start, end).toString("utf8").trim();
    start = end;
    if (text === "") {
      continue;
    }

    /** @type {unknown} */
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      malformed ??= number;
      continue;
    }

    const line = /** @type {{ kind?: unknown, zip?: unknown } | null} */ (parsed);
    if (newline !== -1 && line?.kind === "zip" && typeof line.zip === "string") {
      if (malformed !== null) {
        throw new Error(`${report}: line ${malformed} is not JSON`);
      }

      done.add(line.zip);
      keep = end;
    }
  }

  if (keep < bytes.length) {
    await truncate(report, keep);
    console.log(`dropped ${bytes.length - keep} bytes of an interrupted zip from ${report}`);
  }

  return done;
};

/**
 * @param {{ idsDir: string, zip: string }} opts
 * @returns {string} where a zip's id file goes: its path under `idsDir`, ending `.jsonl.gz`
 */
const idsPath = ({ idsDir, zip }) => join(idsDir, zip.replace(/\.zip$/i, ".jsonl.gz"));

/**
 * Write a zip's id lines, gzipped, through a temporary file, so a reader never sees a partial one.
 *
 * @param {{ path: string, ids: IdLine[] }} opts
 */
const writeIds = async ({ path, ids }) => {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  await writeFile(temp, await gzipAsync(ids.map((line) => `${JSON.stringify(line)}\n`).join("")));
  await rename(temp, path);
};

/**
 * @param {string} path
 * @returns {Promise<boolean>}
 */
const exists = async (path) => {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
};

/**
 * @param {string[]} argv
 * @returns {Promise<void>}
 */
const main = async (argv) => {
  const { values } = parseArgs({
    args: argv,
    options: {
      root: { type: "string" },
      report: { type: "string" },
      shard: { type: "string", default: "1/1" },
      ids: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  if (values.root === undefined) {
    throw new UsageError("--root: required");
  }

  const { k, n } = parseShard(values.shard);
  const root = resolve(values.root);
  // A shard gets its own default report: doneZips cuts the report back, which would tear another
  // shard's write.
  const report = resolve(
    values.report ?? (n === 1 ? "tmp-scan/report.jsonl" : `tmp-scan/report-${k}-of-${n}.jsonl`),
  );

  const found = (await readdir(root, { recursive: true }))
    .filter((name) => name.toLowerCase().endsWith(".zip"))
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .filter((_, i) => i % n === k - 1);

  await mkdir(dirname(report), { recursive: true });
  const done = await doneZips(report);
  const idsDir = values.ids === undefined ? undefined : resolve(values.ids);
  if (idsDir !== undefined) {
    let missing = 0;
    for (const zip of done) {
      if (!(await exists(idsPath({ idsDir, zip })))) {
        missing++;
      }
    }

    if (missing > 0) {
      throw new UsageError(
        `--ids: ${report} already covers ${missing} zips with no id file; start a new report`,
      );
    }
  }

  const todo = found.filter((zip) => !done.has(zip));

  let scanned = 0;
  let documents = 0;
  let failed = 0;

  for (const [i, zip] of todo.entries()) {
    const { lines, ids } = await scanZip({ path: join(root, zip), zip, ids: idsDir !== undefined });
    // Ids first: the report's zip line marks the zip done, so a crash between the two redoes it.
    if (idsDir !== undefined) {
      await writeIds({ path: idsPath({ idsDir, zip }), ids });
    }
    await appendFile(report, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));

    const last = lines.at(-1);
    if (last?.kind !== "zip") {
      throw new Error(`scanZip returned no zip line for ${zip}`);
    }

    scanned++;
    documents += last.documents;
    if (last.error !== null) {
      failed++;
    }

    const extra =
      (last.warned > 0 ? ` warned=${last.warned}` : "") +
      (last.duplicateIds > 0 ? ` dup=${last.duplicateIds}` : "") +
      (last.emptyMembers.length > 0 ? ` empty=${last.emptyMembers.length}` : "") +
      (last.error !== null ? ` ERROR ${last.error}` : "");
    console.log(`[${i + 1}/${todo.length}] ${zip} ${last.documents} docs ${last.seconds}s${extra}`);
  }

  console.log(`scanned ${scanned} zips, ${documents} documents, ${failed} zips with errors`);
};

// Run only as the script Node started. `argv[1]` is resolved because npm starts bins through a
// symlink; `import.meta.main` would do this, but needs Node 22.18.
if (process.argv[1] !== undefined && (await realpath(process.argv[1])) === import.meta.filename) {
  main(process.argv.slice(2))
    .then(() => {})
    .catch((err) => {
      if (err instanceof UsageError) {
        console.error(`scan: ${err.message}`);
      } else if (
        err instanceof TypeError &&
        "code" in err &&
        String(err.code).startsWith("ERR_PARSE_ARGS_")
      ) {
        console.error(`scan: ${err.message}`);
      } else {
        console.error(`scan: unexpected error: ${err instanceof Error ? err.message : err}`);
      }
      process.exitCode = 1;
    });
}
