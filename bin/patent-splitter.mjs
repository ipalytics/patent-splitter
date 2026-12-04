#!/usr/bin/env node

/* oxlint-disable no-console -- the CLI writes results to stdout and messages to stderr */

import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseArgs, promisify } from "node:util";
import { gzip } from "node:zlib";

import { UsageError } from "../lib/errors.mjs";
import { formatFor } from "../lib/formats/index.mjs";
import { sourceSha256 } from "../lib/source-hash.mjs";
import { fileSource } from "../lib/source.mjs";
import { split } from "../lib/split.mjs";
import { listEntries } from "../lib/zip.mjs";

const gzipAsync = promisify(gzip);

const USAGE = `Usage: patent-splitter <zip> --out <dir> [--format NAME] [--skip-sequences] [--force]

Split a bulk patent zip into individual documents, byte for byte. Writes
<dir>/<zip name>/<id>.<ext>.gz for each document and <dir>/manifest.jsonl.

Options:
  --out <dir>      Output directory (required); must be empty or absent
  --force          Write into a non-empty --out; files from an earlier run stay
  --format <name>  Document format, overriding detection from member names
                   (known: aps, pg, ipg, pa, ipa)
  --skip-sequences Don't write sequence listings (ipg, ipa); the manifest
                   still lists them, with a null path
  --version        Show the installed version
  -h, --help       Show this help`;

/** @returns {Promise<string>} the version in this package's `package.json` */
const packageVersion = async () => {
  const pkg = JSON.parse(await readFile(join(import.meta.dirname, "../package.json"), "utf8"));

  return String(pkg.version);
};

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
 * The output folder for a zip's documents. It's named for the zip, not its member: a revision
 * (`ipg230509_r1.zip`) holds a member with the original's name (`ipg230509.xml`), and both must
 * keep their copies.
 *
 * @param {string} zip a zip path
 * @returns {string} its basename without a `.zip` extension
 */
const zipStem = (zip) => basename(zip).replace(/\.zip$/i, "");

/**
 * @param {{ out: string, force: boolean }} opts `force` allows a directory with things in it
 * @returns {Promise<void>}
 * @throws {UsageError} when `out` is a file, or a directory with anything in it without `force`
 */
const checkOut = async ({ out, force }) => {
  /** @type {import("node:fs").Stats} */
  let info;
  try {
    info = await stat(out);
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") {
      return;
    }

    throw err;
  }

  if (!info.isDirectory()) {
    throw new UsageError(`--out: ${out} is not a directory`);
  }

  if (!force && (await readdir(out)).length > 0) {
    throw new UsageError(`--out: ${out} is not empty; pass --force to write into it`);
  }
};

/**
 * @param {{ zip: string, out: string, format?: string, skipSequences?: boolean, force?: boolean }} opts
 * @returns {Promise<string>} the summary line
 */
const run = async ({ zip, out, format, skipSequences = false, force = false }) => {
  await checkOut({ out, force });

  const source = await fileSource(zip);
  // Members split will read, in order; one with bytes but no documents is all header.
  const splittable = (await listEntries({ source })).filter(
    ({ name }) => formatFor({ member: name, format }) !== null,
  );
  const sha = await sourceSha256({ path: zip });
  await mkdir(out, { recursive: true });

  const manifest = createWriteStream(join(out, "manifest.jsonl"));
  const folder = zipStem(zip);
  /** @type {Set<string>} names used so far in `folder` */
  const used = new Set();
  const members = new Set();
  let documents = 0;
  let warned = 0;
  let skipped = 0;
  let next = 0;

  /**
   * Write header lines for members with no documents, up to `stop` (or all that remain).
   *
   * @param {{ stop?: string }} opts
   * @returns {Promise<void>}
   */
  const headerOnly = async ({ stop }) => {
    for (let entry = splittable[next]; entry; entry = splittable[next]) {
      next++;
      if (entry.name === stop) {
        return;
      }

      if (entry.size > 0) {
        const line = {
          source: zip,
          sourceSha256: sha,
          member: entry.name,
          headerLength: entry.size,
        };
        await writeLine({ stream: manifest, line: JSON.stringify(line) });
      }
    }
  };

  try {
    for await (const doc of split({ source, format })) {
      members.add(doc.member);

      // Index 0 starts a member, even one whose name repeats an earlier member's.
      if (doc.index === 0) {
        await headerOnly({ stop: doc.member });
      }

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
        const name = used.has(doc.id) ? `${doc.id}-${doc.index}` : doc.id;
        used.add(name);

        path = `${folder}/${name}.${doc.ext}.gz`;
        await mkdir(join(out, folder), { recursive: true });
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

    await headerOnly({});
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
 * Restate a `parseArgs` error so it starts with the flag, as a `UsageError` does.
 *
 * @param {TypeError} err
 * @returns {string} such as `--nope: unknown option`
 */
const parseArgsMessage = (err) => {
  // Node quotes the option as `--nope`, `--out <value>`, or, with a short alias, `-h, --help`.
  const quoted = /'([^']+)'/.exec(err.message)?.[1] ?? "";
  const flag = /--[\w-]+/.exec(quoted)?.[0] ?? /^-\S+/.exec(quoted)?.[0];
  const code = "code" in err ? err.code : undefined;
  const problem =
    code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
      ? "unknown option"
      : code !== "ERR_PARSE_ARGS_INVALID_OPTION_VALUE"
        ? undefined
        : err.message.includes("does not take an argument")
          ? "doesn't take a value"
          : "missing or invalid value";

  return flag && problem ? `${flag}: ${problem}` : err.message;
};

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
        version: { type: "boolean" },
        out: { type: "string" },
        format: { type: "string" },
        "skip-sequences": { type: "boolean" },
        force: { type: "boolean" },
      },
      allowPositionals: true,
      strict: true,
    });
    if (values.help) {
      console.log(USAGE);
      return 0;
    }

    if (values.version) {
      console.log(await packageVersion());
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
        force: values.force,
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
  const text =
    err instanceof TypeError && isParseArgsError(err)
      ? parseArgsMessage(err)
      : err instanceof Error
        ? err.message
        : String(err);
  const message = text.split("\n")[0];
  console.error(`patent-splitter: ${usage ? "" : "unexpected error: "}${message}`);

  return 1;
};

// Run only as the script Node started. `argv[1]` is resolved because npm starts bins through a
// symlink; `import.meta.main` would do this, but needs Node 22.18.
if (process.argv[1] !== undefined && (await realpath(process.argv[1])) === import.meta.filename) {
  main({ argv: process.argv.slice(2) })
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      // main prints its own errors; this catches only a failure while printing one.
      process.exitCode = printError({ err });
    });
}
