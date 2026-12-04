import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import pkg from "../package.json" with { type: "json" };
import { zipBytes } from "./zips.mjs";

const run = promisify(execFile);
const gunzipAsync = promisify(gunzip);

const BIN = join(import.meta.dirname, "../bin/patent-splitter.mjs");

/**
 * Run the CLI and capture its result without throwing on a nonzero exit.
 *
 * @param {...string} args
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
const cli = async (...args) => {
  try {
    const { stdout, stderr } = await run(process.execPath, [BIN, ...args], {
      env: { PATH: process.env.PATH },
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const { code, stdout, stderr } =
      /** @type {{ code: number, stdout: string, stderr: string }} */ (err);
    return { code, stdout, stderr };
  }
};

describe("cli: help and usage", () => {
  test("--help prints usage to stdout and exits 0", async () => {
    const { code, stdout, stderr } = await cli("--help");
    assert.equal(code, 0);
    assert.match(stdout, /^Usage: patent-splitter /);
    assert.equal(stderr, "");
  });

  test("no arguments prints usage to stderr and exits 1", async () => {
    const { code, stdout, stderr } = await cli();
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /^Usage: patent-splitter /);
  });

  test("an unknown flag is one error line and exits 1", async () => {
    const { code, stdout, stderr } = await cli("--nope");
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "patent-splitter: --nope: unknown option\n");
  });

  test("a flag missing its value is one error line naming the flag", async () => {
    const { code, stdout, stderr } = await cli("x.zip", "--out");
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "patent-splitter: --out: missing or invalid value\n");
  });

  test("a value on a boolean flag names its long form", async () => {
    for (const { arg, flag } of [
      { arg: "--help=1", flag: "--help" },
      { arg: "--force=1", flag: "--force" },
      { arg: "--version=1", flag: "--version" },
    ]) {
      const { code, stdout, stderr } = await cli("x.zip", arg);
      assert.equal(code, 1);
      assert.equal(stdout, "");
      assert.equal(stderr, `patent-splitter: ${flag}: doesn't take a value\n`);
    }
  });

  test("--version prints the package version to stdout and exits 0", async () => {
    const { code, stdout, stderr } = await cli("--version");
    assert.equal(code, 0);
    assert.equal(stderr, "");
    assert.equal(stdout, `${pkg.version}\n`);
  });
});

describe("cli: split", () => {
  /** @type {string} */
  let dir;
  /** @type {Buffer} */
  let fixture;
  /** @type {string} */
  let zip;
  /** @type {string} */
  let dupZip;

  const ZIP_SHA = "c5cd8f79b78a14d3991cbb0c7b7176f1be0fbb7470a9c905c8a692bb737002bd";
  const DUP_SHA = "dbc608ea41bd7058472d743ef72028fc7121522949341febb357d27266684fa1";

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "cli-test-"));
    fixture = await readFile(
      join(import.meta.dirname, "fixtures/aps/pftaps19760106_wk01-excerpt.txt"),
    );
    // Stored (method 0), so the zip's bytes, and so its sha256, are the same on every Node.
    zip = join(dir, "pftaps19760106_wk01.zip");
    await writeFile(
      zip,
      await zipBytes({
        entries: [{ name: "./PGPUBprod/pftaps19760106_wk01.txt", data: fixture }],
      }),
    );
    // The first document, twice.
    dupZip = join(dir, "pftaps_dup.zip");
    await writeFile(
      dupZip,
      await zipBytes({
        entries: [
          {
            name: "pftaps_dup.txt",
            data: Buffer.concat([fixture.subarray(0, 24110), fixture.subarray(42, 24110)]),
          },
        ],
      }),
    );
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("writes gzipped documents and a manifest", async () => {
    const out = join(dir, "out");
    const { code, stdout, stderr } = await cli(zip, "--out", out);
    assert.equal(stderr, "");
    assert.equal(code, 0);
    assert.equal(stdout, `3 documents from 1 members to ${out}\n`);

    const doc = (/** @type {number} */ index) => ({
      source: zip,
      sourceSha256: ZIP_SHA,
      member: "./PGPUBprod/pftaps19760106_wk01.txt",
      index,
      type: "grant",
      kind: null,
      date: "1976-01-06",
      part: "patent",
    });
    const lines = (await readFile(join(out, "manifest.jsonl"), "utf8")).trimEnd().split("\n");
    assert.deepEqual(
      lines.map((line) => JSON.parse(line)),
      [
        {
          source: zip,
          sourceSha256: ZIP_SHA,
          member: "./PGPUBprod/pftaps19760106_wk01.txt",
          headerLength: 42,
        },
        {
          ...doc(0),
          offset: 42,
          length: 24068,
          sha256: "aea29b2bdd2364fa45940f630538cc4ca54e7613959aa4dc352acc0845a3e9d9",
          number: "RE28671",
          sourceNumber: "RE0286710",
          id: "USRE28671",
          path: "pftaps19760106_wk01/USRE28671.txt.gz",
        },
        {
          ...doc(1),
          offset: 24110,
          length: 44260,
          sha256: "d007b9cd97f5a9b3934d282b0c844ef4cb857ff6b016a7a1bf4a380169f0efa2",
          number: "RE28672",
          sourceNumber: "RE0286729",
          id: "USRE28672",
          path: "pftaps19760106_wk01/USRE28672.txt.gz",
        },
        {
          ...doc(2),
          offset: 68370,
          length: 11434,
          sha256: "d1dcff69377ff2be17449853130d4468d5e49fbc922e982ea78e3211752fa42e",
          number: "RE28673",
          sourceNumber: "RE0286737",
          id: "USRE28673",
          path: "pftaps19760106_wk01/USRE28673.txt.gz",
        },
      ],
    );
    assert.deepEqual(Object.keys(JSON.parse(lines[1] ?? "")), [
      "source",
      "sourceSha256",
      "member",
      "index",
      "offset",
      "length",
      "sha256",
      "type",
      "number",
      "sourceNumber",
      "kind",
      "date",
      "id",
      "part",
      "path",
    ]);

    /** @type {[string, Buffer][]} */
    const slices = [
      ["USRE28671", fixture.subarray(42, 24110)],
      ["USRE28672", fixture.subarray(24110, 68370)],
      ["USRE28673", fixture.subarray(68370)],
    ];
    for (const [id, bytes] of slices) {
      const gz = await readFile(join(out, `pftaps19760106_wk01/${id}.txt.gz`));
      assert.ok(bytes.equals(await gunzipAsync(gz)));
    }
  });

  test("a repeated id gets -<index> and nothing is overwritten", async () => {
    const out = join(dir, "dup-out");
    const { code, stdout } = await cli(dupZip, "--out", out, "--format", "aps");
    assert.equal(code, 0);
    assert.equal(stdout, `2 documents from 1 members to ${out}\n`);

    const lines = (await readFile(join(out, "manifest.jsonl"), "utf8")).trimEnd().split("\n");
    const entries = lines.map((line) => JSON.parse(line));
    assert.deepEqual(
      entries.map(({ sourceSha256, id, path, index }) => ({ sourceSha256, id, path, index })),
      [
        { sourceSha256: DUP_SHA, id: undefined, path: undefined, index: undefined },
        { sourceSha256: DUP_SHA, id: "USRE28671", path: "pftaps_dup/USRE28671.txt.gz", index: 0 },
        { sourceSha256: DUP_SHA, id: "USRE28671", path: "pftaps_dup/USRE28671-1.txt.gz", index: 1 },
      ],
    );

    const first = await gunzipAsync(await readFile(join(out, "pftaps_dup/USRE28671.txt.gz")));
    const second = await gunzipAsync(await readFile(join(out, "pftaps_dup/USRE28671-1.txt.gz")));
    assert.ok(first.equals(fixture.subarray(42, 24110)));
    assert.ok(second.equals(fixture.subarray(42, 24110)));
  });

  test("usage errors are one line", async () => {
    const out = join(dir, "never");
    assert.deepEqual(await cli(zip), {
      code: 1,
      stdout: "",
      stderr: "patent-splitter: --out: required\n",
    });
    assert.deepEqual(await cli("--out", out), {
      code: 1,
      stdout: "",
      stderr: "patent-splitter: <zip>: required\n",
    });
    assert.deepEqual(await cli(zip, zip, "--out", out), {
      code: 1,
      stdout: "",
      stderr: "patent-splitter: <zip>: expected one file, got 2\n",
    });
    assert.deepEqual(await cli(zip, "--out", out, "--format", "nope"), {
      code: 1,
      stdout: "",
      stderr: "patent-splitter: --format: unknown format nope (known: aps, pg, ipg, pa, ipa)\n",
    });
  });

  test("a missing zip is an unexpected error", async () => {
    const { code, stdout, stderr } = await cli(join(dir, "none.zip"), "--out", join(dir, "o2"));
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /^patent-splitter: unexpected error: ENOENT/);
  });
});

describe("cli: sequence listings", () => {
  /** @type {string} */
  let dir;
  /** @type {string} */
  let zip;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "cli-seq-test-"));
    // Two design patents, then a sequence listing.
    const xml = await readFile(join(import.meta.dirname, "fixtures/xml/ipg050104-excerpt.xml"));
    zip = join(dir, "ipg050104.zip");
    await writeFile(zip, await zipBytes({ entries: [{ name: "ipg050104.xml", data: xml }] }));
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /**
   * @param {string} out
   * @returns {Promise<{ id: string, part: string, path: string | null }[]>}
   */
  const manifest = async (out) =>
    (await readFile(join(out, "manifest.jsonl"), "utf8"))
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line))
      .map(({ id, part, path }) => ({ id, part, path }));

  test("writes them by default, with part sequence", async () => {
    const out = join(dir, "all");
    const { code, stdout } = await cli(zip, "--out", out);
    assert.equal(code, 0);
    assert.equal(stdout, `3 documents from 1 members to ${out}\n`);
    assert.deepEqual(await manifest(out), [
      { id: "USD500561S1", part: "patent", path: "ipg050104/USD500561S1.xml.gz" },
      { id: "USD500566S1", part: "patent", path: "ipg050104/USD500566S1.xml.gz" },
      {
        id: "US6838439B2-SEQLST-1",
        part: "sequence",
        path: "ipg050104/US6838439B2-SEQLST-1.xml.gz",
      },
    ]);
  });

  test("--skip-sequences lists them with a null path and writes no file", async () => {
    const out = join(dir, "skip");
    const { code, stdout } = await cli(zip, "--out", out, "--skip-sequences");
    assert.equal(code, 0);
    assert.equal(stdout, `2 documents from 1 members to ${out}, 1 sequence listings skipped\n`);
    assert.deepEqual(await manifest(out), [
      { id: "USD500561S1", part: "patent", path: "ipg050104/USD500561S1.xml.gz" },
      { id: "USD500566S1", part: "patent", path: "ipg050104/USD500566S1.xml.gz" },
      { id: "US6838439B2-SEQLST-1", part: "sequence", path: null },
    ]);
    await assert.rejects(readFile(join(out, "ipg050104/US6838439B2-SEQLST-1.xml.gz")), {
      code: "ENOENT",
    });
  });
});

describe("cli: header-only members", () => {
  /** @type {string} */
  let dir;
  /** @type {Buffer} */
  let fixture;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "cli-header-test-"));
    fixture = await readFile(
      join(import.meta.dirname, "fixtures/aps/pftaps19760106_wk01-excerpt.txt"),
    );
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /**
   * @param {string} out
   * @returns {Promise<{ member: string, headerLength?: number, index?: number }[]>}
   */
  const manifest = async (out) =>
    (await readFile(join(out, "manifest.jsonl"), "utf8"))
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line))
      .map(({ member, headerLength, index }) => ({ member, headerLength, index }));

  test("a member with only a header gets its header line", async () => {
    const zip = join(dir, "only.zip");
    await writeFile(
      zip,
      await zipBytes({ entries: [{ name: "pftaps_a.txt", data: fixture.subarray(0, 42) }] }),
    );
    const out = join(dir, "only-out");
    const { code, stdout, stderr } = await cli(zip, "--out", out);
    assert.equal(stderr, "");
    assert.equal(code, 0);
    assert.equal(stdout, `0 documents from 0 members to ${out}\n`);
    assert.deepEqual(await manifest(out), [
      { member: "pftaps_a.txt", headerLength: 42, index: undefined },
    ]);
  });

  test("lines follow member order around an empty member", async () => {
    const zip = join(dir, "three.zip");
    const doc = fixture.subarray(0, 24110);
    await writeFile(
      zip,
      await zipBytes({
        entries: [
          { name: "pftaps_a.txt", data: doc },
          { name: "pftaps_b.txt", data: fixture.subarray(0, 42) },
          { name: "pftaps_c.txt", data: doc },
          { name: "pftaps_d.txt", data: fixture.subarray(0, 42) },
        ],
      }),
    );
    const out = join(dir, "three-out");
    const { code, stdout } = await cli(zip, "--out", out);
    assert.equal(code, 0);
    assert.equal(stdout, `2 documents from 2 members to ${out}\n`);
    assert.deepEqual(await manifest(out), [
      { member: "pftaps_a.txt", headerLength: 42, index: undefined },
      { member: "pftaps_a.txt", headerLength: undefined, index: 0 },
      { member: "pftaps_b.txt", headerLength: 42, index: undefined },
      { member: "pftaps_c.txt", headerLength: 42, index: undefined },
      { member: "pftaps_c.txt", headerLength: undefined, index: 0 },
      { member: "pftaps_d.txt", headerLength: 42, index: undefined },
    ]);
  });

  test("a repeated member name gets no false header-only line", async () => {
    const zip = join(dir, "repeat.zip");
    const doc = fixture.subarray(0, 24110);
    await writeFile(
      zip,
      await zipBytes({
        entries: [
          { name: "pftaps_a.txt", data: doc },
          { name: "pftaps_a.txt", data: doc },
        ],
      }),
    );
    const out = join(dir, "repeat-out");
    const { code, stdout } = await cli(zip, "--out", out);
    assert.equal(code, 0);
    assert.equal(stdout, `2 documents from 1 members to ${out}\n`);
    assert.deepEqual(await manifest(out), [
      { member: "pftaps_a.txt", headerLength: 42, index: undefined },
      { member: "pftaps_a.txt", headerLength: undefined, index: 0 },
      { member: "pftaps_a.txt", headerLength: 42, index: undefined },
      { member: "pftaps_a.txt", headerLength: undefined, index: 0 },
    ]);
  });
});

describe("cli: --out must be empty", () => {
  /** @type {string} */
  let dir;
  /** @type {string} */
  let zip;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "cli-out-test-"));
    const fixture = await readFile(
      join(import.meta.dirname, "fixtures/aps/pftaps19760106_wk01-excerpt.txt"),
    );
    zip = join(dir, "week.zip");
    await writeFile(
      zip,
      await zipBytes({ entries: [{ name: "pftaps_a.txt", data: fixture.subarray(0, 24110) }] }),
    );
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("a non-empty directory fails and is left alone", async () => {
    const out = join(dir, "full");
    await mkdir(out);
    await writeFile(join(out, "old.txt"), "old");
    assert.deepEqual(await cli(zip, "--out", out), {
      code: 1,
      stdout: "",
      stderr: `patent-splitter: --out: ${out} is not empty; pass --force to write into it\n`,
    });
    assert.deepEqual(await readdir(out), ["old.txt"]);
  });

  test("--force writes into a non-empty directory", async () => {
    const out = join(dir, "forced");
    await mkdir(out);
    await writeFile(join(out, "old.txt"), "old");
    const { code, stdout } = await cli(zip, "--out", out, "--force");
    assert.equal(code, 0);
    assert.equal(stdout, `1 documents from 1 members to ${out}\n`);
    assert.deepEqual((await readdir(out)).sort(), ["manifest.jsonl", "old.txt", "week"]);
  });

  test("an empty directory is fine", async () => {
    const out = join(dir, "empty");
    await mkdir(out);
    const { code } = await cli(zip, "--out", out);
    assert.equal(code, 0);
    assert.deepEqual((await readdir(out)).sort(), ["manifest.jsonl", "week"]);
  });

  test("a file fails", async () => {
    const out = join(dir, "file");
    await writeFile(out, "x");
    assert.deepEqual(await cli(zip, "--out", out), {
      code: 1,
      stdout: "",
      stderr: `patent-splitter: --out: ${out} is not a directory\n`,
    });
  });

  test("a file fails with --force too", async () => {
    const out = join(dir, "forced-file");
    await writeFile(out, "x");
    assert.deepEqual(await cli(zip, "--out", out, "--force"), {
      code: 1,
      stdout: "",
      stderr: `patent-splitter: --out: ${out} is not a directory\n`,
    });
  });
});

describe("cli: output folders", () => {
  /** @type {string} */
  let dir;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "cli-folder-test-"));
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("are named for the zip, so a revision keeps its own copies", async () => {
    // A revision zip holds a member with the original's name.
    const xml = await readFile(join(import.meta.dirname, "fixtures/xml/ipg050104-excerpt.xml"));
    const entries = [{ name: "ipg050104.xml", data: xml }];
    const original = join(dir, "ipg050104.zip");
    const revision = join(dir, "ipg050104_r1.zip");
    await writeFile(original, await zipBytes({ entries }));
    await writeFile(revision, await zipBytes({ entries }));

    const out = join(dir, "out");
    assert.equal((await cli(original, "--out", out)).code, 0);
    assert.equal((await cli(revision, "--out", out, "--force")).code, 0);

    assert.deepEqual((await readdir(out)).toSorted(), [
      "ipg050104",
      "ipg050104_r1",
      "manifest.jsonl",
    ]);
    const files = ["US6838439B2-SEQLST-1.xml.gz", "USD500561S1.xml.gz", "USD500566S1.xml.gz"];
    assert.deepEqual((await readdir(join(out, "ipg050104"))).toSorted(), files);
    assert.deepEqual((await readdir(join(out, "ipg050104_r1"))).toSorted(), files);
  });
});
