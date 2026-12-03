import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { scanZip } from "../scripts/scan.mjs";
import { zipBytes } from "./zips.mjs";

const run = promisify(execFile);
const gunzipAsync = promisify(gunzip);
const SCRIPT = join(import.meta.dirname, "../scripts/scan.mjs");

const HEADER = "HHHHHT        APS1        ISSUE - 760106\r\n";
const MEMBER = "pftaps19760106_wk01.txt";

/**
 * @param {string} wku
 * @returns {string} a minimal APS document
 */
const doc = (wku) => `PATN\r\nWKU  ${wku}\r\nISD  19760106\r\n`;

/**
 * @param {{ zip: string, index: number, offset: number, number: string, sourceNumber: string,
 *   sha256: string }} opts
 * @returns {import("../scripts/scan.mjs").IdLine} the id line for a `doc()` in `MEMBER`
 */
const idLine = ({ zip, index, offset, number, sourceNumber, sha256 }) => ({
  zip,
  member: MEMBER,
  index,
  offset,
  length: 37,
  type: "grant",
  id: `US${number}`,
  number,
  sourceNumber,
  kind: null,
  date: "1976-01-06",
  part: "patent",
  sha256,
});

const SHA_RE28671 = "6559f397ac43db1b146f6b960f045d60fdfd76b63381cad912022d666e3a6add";
const SHA_RE28672 = "fa3439c8fae49ef6d3e0c63edb69060caabd302446f01761a355957eea072c38";

describe("scanZip", () => {
  /** @type {string} */
  let dir;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "scan-test-"));
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /**
   * @param {{ name: string, entries: { name: string, data: string }[], ids?: boolean }} opts
   * @returns {ReturnType<typeof scanZip>}
   */
  const scan = async ({ name, entries, ids }) => {
    const path = join(dir, name);
    await writeFile(path, await zipBytes({ entries }));

    return scanZip({ path, zip: name, ids });
  };

  test("ids: one line per document with its sha256", async () => {
    const data = HEADER + doc("RE0286710") + doc("RE0286729");
    const { ids } = await scan({ name: "ids.zip", entries: [{ name: MEMBER, data }], ids: true });

    assert.deepEqual(ids, [
      idLine({
        zip: "ids.zip",
        index: 0,
        offset: 42,
        number: "RE28671",
        sourceNumber: "RE0286710",
        sha256: SHA_RE28671,
      }),
      idLine({
        zip: "ids.zip",
        index: 1,
        offset: 79,
        number: "RE28672",
        sourceNumber: "RE0286729",
        sha256: SHA_RE28672,
      }),
    ]);
  });

  test("ids: empty unless asked for", async () => {
    const data = HEADER + doc("RE0286710");
    const { ids } = await scan({ name: "no-ids.zip", entries: [{ name: MEMBER, data }] });

    assert.deepEqual(ids, []);
  });

  test("a clean zip has counts, formats, and no gaps", async () => {
    const data = HEADER + doc("RE0286710") + doc("RE0286729");
    const { lines } = await scan({ name: "clean.zip", entries: [{ name: MEMBER, data }] });

    assert.deepEqual(
      lines.map((line) => ({ ...line, seconds: 0 })),
      [
        {
          kind: "zip",
          zip: "clean.zip",
          formats: ["aps"],
          members: 1,
          documents: 2,
          sequences: 0,
          warned: 0,
          duplicateIds: 0,
          emptyMembers: [],
          gaps: [],
          bytes: 74,
          seconds: 0,
          error: null,
          unscanned: false,
        },
      ],
    );
  });

  test("a member with no documents is listed with its size", async () => {
    const { lines } = await scan({
      name: "empty.zip",
      entries: [
        { name: MEMBER, data: HEADER + doc("RE0286710") },
        { name: "pftaps19760113_wk02.txt", data: HEADER },
      ],
    });
    const last = lines.at(-1);

    assert.equal(last?.kind, "zip");
    assert.deepEqual(last?.kind === "zip" && last.emptyMembers, [
      { member: "pftaps19760113_wk02.txt", size: 42 },
    ]);
    assert.deepEqual(last?.kind === "zip" && last.gaps, []);
  });

  test("a document with a warning gets a warning line", async () => {
    const { lines } = await scan({
      name: "warn.zip",
      entries: [{ name: MEMBER, data: HEADER + doc("RE0286729") + doc("RE0286711") }],
    });

    assert.deepEqual(lines[0], {
      kind: "warning",
      zip: "warn.zip",
      member: MEMBER,
      index: 1,
      offset: 42 + doc("RE0286710").length,
      id: "USRE28671",
      sourceNumber: "RE0286711",
      warnings: ["WKU check digit: expected 0, got 1"],
    });
    assert.equal(lines[1]?.kind, "zip");
    assert.equal(lines[1]?.kind === "zip" && lines[1].warned, 1);
  });

  test("a duplicate id gets a duplicate line", async () => {
    const { lines } = await scan({
      name: "dup.zip",
      entries: [{ name: MEMBER, data: HEADER + doc("RE0286710") + doc("RE0286710") }],
    });

    assert.deepEqual(lines[0], {
      kind: "duplicate",
      zip: "dup.zip",
      member: MEMBER,
      index: 1,
      offset: 42 + doc("RE0286710").length,
      id: "USRE28671",
    });
    assert.equal(lines[1]?.kind === "zip" && lines[1].duplicateIds, 1);
  });

  test("an identity error mid-zip is recorded and the zip is marked unscanned", async () => {
    const { lines } = await scan({
      name: "identity.zip",
      entries: [{ name: MEMBER, data: `${HEADER}${doc("RE0286710")}PATN\r\nISD  19760106\r\n` }],
    });
    const [found, last] = lines;

    assert.equal(lines.length, 2);
    assert.deepEqual(found, {
      kind: "identity-error",
      zip: "identity.zip",
      member: MEMBER,
      index: 1,
      offset: 42 + doc("RE0286710").length,
      warnings: ["WKU missing"],
      message: `${MEMBER}: document 1 at offset ${42 + doc("RE0286710").length} has no id (WKU missing)`,
    });
    assert.equal(last?.kind, "zip");
    assert.equal(last?.kind === "zip" && last.error?.startsWith("IdentityError: "), true);
    assert.equal(last?.kind === "zip" && last.unscanned, true);
    assert.equal(last?.kind === "zip" && last.documents, 1);
  });

  test("a member with an unknown name is a UsageError in the zip line", async () => {
    const { lines } = await scan({
      name: "unknown.zip",
      entries: [{ name: "other.dat", data: "x" }],
    });
    const [last] = lines;

    assert.equal(lines.length, 1);
    assert.equal(last?.kind === "zip" && last.error?.startsWith("UsageError: "), true);
    assert.equal(last?.kind === "zip" && last.unscanned, true);
  });

  test("a damaged zip never throws", async () => {
    const path = join(dir, "bad.zip");
    await writeFile(path, "not a zip");
    const { lines } = await scanZip({ path, zip: "bad.zip" });

    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.kind === "zip" && lines[0].error?.startsWith("ZipError: "), true);
  });

  test("a system error is thrown, not recorded", async () => {
    await assert.rejects(scanZip({ path: join(dir, "missing.zip"), zip: "missing.zip" }), {
      code: "ENOENT",
    });
  });
});

describe("scan CLI", () => {
  /** @type {string} */
  let dir;
  /** @type {string} */
  let report;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "scan-cli-test-"));
    report = join(dir, "out", "report.jsonl");
    const data = HEADER + doc("RE0286710");
    await writeFile(join(dir, "a.zip"), await zipBytes({ entries: [{ name: MEMBER, data }] }));
    await writeFile(join(dir, "b.zip"), await zipBytes({ entries: [{ name: MEMBER, data }] }));
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /**
   * @param {string[]} args
   * @returns {Promise<{ stdout: string, stderr: string, code: number }>}
   */
  const scan = async (args) => {
    try {
      const { stdout, stderr } = await run(process.execPath, [SCRIPT, ...args]);

      return { stdout, stderr, code: 0 };
    } catch (err) {
      const {
        stdout = "",
        stderr = "",
        code = 1,
      } = /** @type {{ stdout?: string, stderr?: string, code?: number }} */ (err);

      return { stdout, stderr, code };
    }
  };

  /** @returns {Promise<string[]>} the zips in the report's zip lines */
  const reported = async () =>
    (await readFile(report, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((line) => line.kind === "zip")
      .map((line) => line.zip);

  test("scans every zip, then skips them on a rerun", async () => {
    const first = await scan(["--root", dir, "--report", report]);

    assert.equal(first.code, 0);
    assert.match(first.stdout, /^\[1\/2\] a\.zip 1 docs [\d.]+s\n\[2\/2\] b\.zip 1 docs /);
    assert.match(first.stdout, /scanned 2 zips, 2 documents, 0 zips with errors\n$/);
    assert.deepEqual(await reported(), ["a.zip", "b.zip"]);

    const second = await scan(["--root", dir, "--report", report]);

    assert.equal(second.stdout, "scanned 0 zips, 0 documents, 0 zips with errors\n");
    assert.deepEqual(await reported(), ["a.zip", "b.zip"]);
  });

  test("a rerun drops an interrupted zip's lines and redoes it", async () => {
    const torn = join(dir, "torn", "report.jsonl");
    await mkdir(join(dir, "torn"));
    const zipA = JSON.stringify({ kind: "zip", zip: "a.zip" });
    const warning = JSON.stringify({ kind: "warning", zip: "b.zip" });
    await writeFile(torn, `${zipA}\n${warning}\n{"kind":"zip","zip":"b.z`);

    const { stdout, code } = await scan(["--root", dir, "--report", torn]);
    const lines = (await readFile(torn, "utf8")).split("\n");

    assert.equal(code, 0);
    assert.match(stdout, /^dropped 57 bytes of an interrupted zip from .*\n\[1\/1\] b\.zip /);
    assert.equal(lines[0], zipA);
    assert.equal(JSON.parse(lines[1] ?? "").zip, "b.zip");
    assert.equal(JSON.parse(lines[1] ?? "").kind, "zip");
    assert.deepEqual(lines.slice(2), [""]);
  });

  test("a malformed line before the last zip line is an error", async () => {
    const bad = join(dir, "bad.jsonl");
    await writeFile(bad, `nope\n${JSON.stringify({ kind: "zip", zip: "a.zip" })}\n`);

    const { stderr, code } = await scan(["--root", dir, "--report", bad]);

    assert.equal(code, 1);
    assert.equal(stderr, `scan: unexpected error: ${bad}: line 1 is not JSON\n`);
  });

  test("--shard 2/2 picks the second zip", async () => {
    const shardReport = join(dir, "shard.jsonl");
    const { stdout, code } = await scan(["--root", dir, "--report", shardReport, "--shard", "2/2"]);

    assert.equal(code, 0);
    assert.match(stdout, /^\[1\/1\] b\.zip /);
    assert.deepEqual(
      (await readFile(shardReport, "utf8"))
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line).zip),
      ["b.zip"],
    );
  });

  test("the default report is per shard", async () => {
    const cwd = join(dir, "defaults");
    await mkdir(cwd);
    await run(process.execPath, [SCRIPT, "--root", dir], { cwd });
    await run(process.execPath, [SCRIPT, "--root", dir, "--shard", "2/2"], { cwd });

    assert.deepEqual((await readdir(join(cwd, "tmp-scan"))).toSorted(), [
      "report-2-of-2.jsonl",
      "report.jsonl",
    ]);
  });

  test("--ids writes one gzipped file per zip, under the zip's path", async () => {
    const idsReport = join(dir, "ids", "report.jsonl");
    const idsDir = join(dir, "ids", "ids");
    const { code } = await scan(["--root", dir, "--report", idsReport, "--ids", idsDir]);

    assert.equal(code, 0);
    assert.deepEqual((await readdir(idsDir)).toSorted(), ["a.jsonl.gz", "b.jsonl.gz"]);
    const text = (await gunzipAsync(await readFile(join(idsDir, "a.jsonl.gz")))).toString("utf8");
    assert.deepEqual(
      text
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line)),
      [
        idLine({
          zip: "a.zip",
          index: 0,
          offset: 42,
          number: "RE28671",
          sourceNumber: "RE0286710",
          sha256: SHA_RE28671,
        }),
      ],
    );
  });

  test("--ids with a report that covers zips with no id file is an error", async () => {
    const plain = join(dir, "plain.jsonl");
    await scan(["--root", dir, "--report", plain]);
    const { stderr, code } = await scan([
      "--root",
      dir,
      "--report",
      plain,
      "--ids",
      join(dir, "x"),
    ]);

    assert.equal(code, 1);
    assert.equal(
      stderr,
      `scan: --ids: ${plain} already covers 2 zips with no id file; start a new report\n`,
    );
  });

  test("no --root is a usage error", async () => {
    const { stderr, code } = await scan(["--report", report]);

    assert.equal(code, 1);
    assert.equal(stderr, "scan: --root: required\n");
  });

  test("--shard 3/2 is a usage error", async () => {
    const { stderr, code } = await scan(["--root", dir, "--report", report, "--shard", "3/2"]);

    assert.equal(code, 1);
    assert.equal(stderr, "scan: --shard: expected K/N with 1 <= K <= N, got 3/2\n");
  });
});
