#!/usr/bin/env node

/* oxlint-disable no-console -- the CLI writes results to stdout and messages to stderr */

import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseArgs, promisify } from "node:util";
import { gzip } from "node:zlib";

import { UsageError } from "../lib/errors.mjs";
import { sourceSha256 } from "../lib/source-hash.mjs";
import { fileSource } from "../lib/source.mjs";
import { split } from "../lib/split.mjs";

const gzipAsync = promisify(gzip);

const USAGE = `Usage: patent-splitter <zip> --out <dir> [--format NAME] [--skip-sequences]

Split a bulk patent zip into individual documents, byte for byte. Writes
<dir>/<member>/<id>.<ext>.gz for each document and <dir>/manifest.jsonl.

Options:
  --out <dir>      Output directory (required)
  --format <name>  Document format, overriding detection from member names
                   (known: aps, pg, ipg, pa, ipa)
  --skip-sequences Don't write sequence listings (ipg, ipa); the manifest
                   still lists them, with a null path
  -h, --help       Show this help`;

/**
 * @param {{ stream: import("node:fs").WriteStream, line: string }} opts
 * @returns {Promise<void>} once the line is flushed to the stream
 */
const writeLine = ({ stream, line }) =>
  new Promise((resolve, reject) => {
    stream.write(`${line}\n`, (err) => (err ? reject(err) : resolve()));
  });

/**
 * @param {{ stream: import("node:fs").WriteStream }} opts
 * @returns {Promise<void>}
 */
const closeStream = ({ stream }) =>
  new Promise((resolve, reject) => {
    stream.on("error", reject);
    stream.end(resolve);
  });

/**
 * @param {string} member a zip member name
 * @returns {string} its basename without the extension
 */
const memberStem = (member) => {
  const name = basename(member);
  const dot = name.lastIndexOf(".");

  return dot > 0 ? name.slice(0, dot) : name;
};

/**
 * @param {{ zip: string, out: string, format?: string, skipSequences?: boolean }} opts
 * @returns {Promise<string>} the summary line
 */
const run = async ({ zip, out, format, skipSequences = false }) => {
  const source = await fileSource(zip);
  const sha = await sourceSha256({ path: zip });
  await mkdir(out, { recursive: true });

  const manifest = createWriteStream(join(out, "manifest.jsonl"));
  /** @type {Map<string, Set<string>>} names used so far, per member directory */
  const names = new Map();
  const members = new Set();
  let documents = 0;
  let warned = 0;
  let skipped = 0;

  try {
    for await (const doc of split({ source, format })) {
      const stem = memberStem(doc.member);
      members.add(doc.member);

      // Known gap: a member with a header but zero documents gets no header line.
      if (doc.index === 0 && doc.offset > 0) {
        const line = {
          source: zip,
          sourceSha256: sha,
          member: doc.member,
          headerLength: doc.offset,
        };
        await writeLine({ stream: manifest, line: JSON.stringify(line) });
      }

      /** @type {string | null} */
      let path = null;
      if (skipSequences && doc.part === "sequence") {
        skipped++;
      } else {
        const used = names.get(stem) ?? new Set();
        names.set(stem, used);
        const name = used.has(doc.id) ? `${doc.id}-${doc.index}` : doc.id;
        used.add(name);

        path = `${stem}/${name}.${doc.ext}.gz`;
        await mkdir(join(out, stem), { recursive: true });
        await writeFile(join(out, path), await gzipAsync(doc.bytes));
      }

      const line = {
        source: zip,
        sourceSha256: sha,
        member: doc.member,
        index: doc.index,
        offset: doc.offset,
        length: doc.bytes.length,
        sha256: createHash("sha256").update(doc.bytes).digest("hex"),
        type: doc.type,
        number: doc.number,
        sourceNumber: doc.sourceNumber,
        kind: doc.kind,
        date: doc.date,
        id: doc.id,
        part: doc.part,
        path,
        ...(doc.warnings.length > 0 && { warnings: doc.warnings }),
      };
      await writeLine({ stream: manifest, line: JSON.stringify(line) });

      if (path !== null) {
        documents++;
      }

      if (doc.warnings.length > 0) {
        warned++;
      }
    }
  } finally {
    await closeStream({ stream: manifest });
  }

  const notes = [
    ...(warned > 0 ? [`${warned} with warnings`] : []),
    ...(skipped > 0 ? [`${skipped} sequence listings skipped`] : []),
  ];

  return [`${documents} documents from ${members.size} members to ${out}`, ...notes].join(", ");
};

/**
 * @param {unknown} err
 * @returns {boolean}
 */
const isParseArgsError = (err) =>
  err instanceof TypeError && "code" in err && String(err.code).startsWith("ERR_PARSE_ARGS_");

/**
 * @param {{ argv: string[] }} opts
 * @returns {Promise<number>} exit code
 */
const main = async ({ argv }) => {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: {
        help: { type: "boolean", short: "h" },
        out: { type: "string" },
        format: { type: "string" },
        "skip-sequences": { type: "boolean" },
      },
      allowPositionals: true,
      strict: true,
    });
    if (values.help) {
      console.log(USAGE);
      return 0;
    }

    if (argv.length === 0) {
      console.error(USAGE);
      return 1;
    }

    const [zip, ...extra] = positionals;
    if (zip === undefined) {
      throw new UsageError("<zip>: required");
    }

    if (extra.length > 0) {
      throw new UsageError(`<zip>: expected one file, got ${positionals.length}`);
    }

    if (values.out === undefined) {
      throw new UsageError("--out: required");
    }

    console.log(
      await run({
        zip,
        out: values.out,
        format: values.format,
        skipSequences: values["skip-sequences"],
      }),
    );
    return 0;
  } catch (err) {
    return printError({ err });
  }
};

/**
 * Print an error as one stderr line.
 *
 * @param {{ err: unknown }} opts
 * @returns {number} the exit code
 */
const printError = ({ err }) => {
  const usage = err instanceof UsageError || isParseArgsError(err);
  const message = (err instanceof Error ? err.message : String(err)).split("\n")[0];
  console.error(`patent-splitter: ${usage ? "" : "unexpected error: "}${message}`);

  return 1;
};

if (import.meta.main) {
  main({ argv: process.argv.slice(2) })
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      // main prints its own errors; this catches only a failure while printing one.
      process.exitCode = printError({ err });
    });
}
