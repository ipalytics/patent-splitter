import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { formatFor, FORMATS } from "../lib/formats/index.mjs";
import { fileSource } from "../lib/source.mjs";
import { split } from "../lib/split.mjs";
import { zipBytes } from "./zips.mjs";

describe("formatFor", () => {
  test("detects aps from the member's basename", () => {
    assert.equal(formatFor({ member: "pftaps19760106_wk01.txt" })?.name, "aps");
    assert.equal(formatFor({ member: "dir/PFTAPS19760106_WK01.TXT" })?.name, "aps");
  });

  test("detects the XML formats from the member's basename", () => {
    assert.equal(formatFor({ member: "pg020101.xml" })?.name, "pg");
    assert.equal(formatFor({ member: "pg020108.XML" })?.name, "pg");
    assert.equal(formatFor({ member: "ipg050104.xml" })?.name, "ipg");
    assert.equal(formatFor({ member: "./PGPUBprod/pa010315.xml" })?.name, "pa");
    assert.equal(formatFor({ member: "pa020103.xml" })?.name, "pa");
    assert.equal(formatFor({ member: "ipa050106.xml" })?.name, "ipa");
  });

  test("an override applies to every member", () => {
    assert.equal(formatFor({ member: "download.dat", format: "aps" }), FORMATS.aps);
  });

  test("an unknown override is a usage error", () => {
    assert.throws(() => formatFor({ member: "a.txt", format: "nope" }), {
      name: "UsageError",
      message: "--format: unknown format nope (known: aps, pg, ipg, pa, ipa)",
    });
  });

  test("no rule and no override is a usage error", () => {
    assert.throws(() => formatFor({ member: "readme.txt" }), {
      name: "UsageError",
      message: "--format: can't tell the format of member readme.txt; pass --format",
    });
  });

  test("skips .sgm members and directories, even with an override", () => {
    assert.equal(formatFor({ member: "pa010315.sgm" }), null);
    assert.equal(formatFor({ member: "pg020101.sgm" }), null);
    assert.equal(formatFor({ member: "x/pa010315.SGM", format: "aps" }), null);
    assert.equal(formatFor({ member: "dir/" }), null);
  });
});

describe("split", () => {
  /** @type {string} */
  let dir;
  /** @type {Buffer} */
  let fixture;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "split-test-"));
    fixture = await readFile(
      join(import.meta.dirname, "fixtures/aps/pftaps19760106_wk01-excerpt.txt"),
    );
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("yields each document with its identity; the header is document 0's offset", async () => {
    const zip = join(dir, "a.zip");
    await writeFile(
      zip,
      await zipBytes({
        entries: [
          { name: "pftaps19760106_wk01.txt", data: fixture, method: 8 },
          { name: "pa010315.sgm", data: "not split" },
        ],
      }),
    );

    const docs = [];
    for await (const { bytes, warnings, ...rest } of split({ source: await fileSource(zip) })) {
      docs.push({
        ...rest,
        length: bytes.length,
        same: bytes.equals(fixture.subarray(rest.offset, rest.offset + bytes.length)),
        warnings,
      });
    }

    assert.deepEqual(docs, [
      {
        number: "RE28671",
        sourceNumber: "RE0286710",
        kind: null,
        date: "1976-01-06",
        id: "USRE28671",
        member: "pftaps19760106_wk01.txt",
        format: "aps",
        ext: "txt",
        type: "grant",
        index: 0,
        offset: 42,
        length: 24068,
        same: true,
        part: "patent",
        warnings: [],
      },
      {
        number: "RE28672",
        sourceNumber: "RE0286729",
        kind: null,
        date: "1976-01-06",
        id: "USRE28672",
        member: "pftaps19760106_wk01.txt",
        format: "aps",
        ext: "txt",
        type: "grant",
        index: 1,
        offset: 24110,
        length: 44260,
        same: true,
        part: "patent",
        warnings: [],
      },
      {
        number: "RE28673",
        sourceNumber: "RE0286737",
        kind: null,
        date: "1976-01-06",
        id: "USRE28673",
        member: "pftaps19760106_wk01.txt",
        format: "aps",
        ext: "txt",
        type: "grant",
        index: 2,
        offset: 68370,
        length: 11434,
        same: true,
        part: "patent",
        warnings: [],
      },
    ]);
  });

  test("skips a .sgm member and splits its .xml sibling", async () => {
    const xml = await readFile(join(import.meta.dirname, "fixtures/xml/pg020101-excerpt.xml"));
    const zip = join(dir, "d.zip");
    await writeFile(
      zip,
      await zipBytes({
        entries: [
          { name: "pg020101.sgm", data: "not split" },
          { name: "pg020101.xml", data: xml, method: 8 },
        ],
      }),
    );

    const docs = [];
    for await (const { id, member, format, ext, offset } of split({
      source: await fileSource(zip),
    })) {
      docs.push({ id, member, format, ext, offset });
    }

    assert.deepEqual(docs, [
      { id: "USD452743S1", member: "pg020101.xml", format: "pg", ext: "xml", offset: 0 },
      { id: "USD452744S1", member: "pg020101.xml", format: "pg", ext: "xml", offset: 3840 },
    ]);
  });

  test("throws at a document with no id", async () => {
    const zip = join(dir, "c.zip");
    const data = "HHHHHT        APS1        ISSUE - 760106\r\nPATN\r\nISD  19760106\r\n";
    await writeFile(zip, await zipBytes({ entries: [{ name: "pftaps19760106_wk01.txt", data }] }));

    await assert.rejects(split({ source: await fileSource(zip) }).next(), {
      name: "IdentityError",
      message: "pftaps19760106_wk01.txt: document 0 at offset 42 has no id (WKU missing)",
      member: "pftaps19760106_wk01.txt",
      index: 0,
      offset: 42,
      warnings: ["WKU missing"],
    });
  });

  test("fails on an undetectable member before yielding anything", async () => {
    const zip = join(dir, "b.zip");
    await writeFile(
      zip,
      await zipBytes({
        entries: [
          { name: "pftaps19760106_wk01.txt", data: fixture },
          { name: "other.dat", data: "x" },
        ],
      }),
    );

    const iterator = split({ source: await fileSource(zip) });
    await assert.rejects(iterator.next(), {
      name: "UsageError",
      message: "--format: can't tell the format of member other.dat; pass --format",
    });
  });
});
