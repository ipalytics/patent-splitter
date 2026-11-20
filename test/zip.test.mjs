import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";

import { fileSource } from "../lib/source.mjs";
import { listEntries, readEntry, ZipError } from "../lib/zip.mjs";
import { zipBytes } from "./zips.mjs";

// test/fixtures/small.zip was built once with the `zip` CLI from three short text files:
//   zip -X -9 small.zip a.txt PGPUBprod/a.xml   (deflated)
//   zip -X -0 small.zip b.txt                   (stored)
const FIXTURE = join(import.meta.dirname, "fixtures/small.zip");

const A_TXT = "hello hello hello hello hello hello hello hello\n";
const A_XML = "<doc>xml xml xml xml xml xml xml xml xml xml</doc>\n";
const B_TXT = "stored\n";

/**
 * @param {Buffer} bytes
 * @returns {import("../lib/source.mjs").Source} an in-memory source
 */
const memorySource = (bytes) => ({
  size: bytes.length,
  read: async ({ start, end }) => bytes.subarray(start, end),
});

/**
 * @param {AsyncIterable<Buffer>} chunks
 * @returns {Promise<string>}
 */
const collect = async (chunks) => {
  /** @type {Buffer[]} */
  const parts = [];

  for await (const chunk of chunks) {
    parts.push(chunk);
  }

  return Buffer.concat(parts).toString("latin1");
};

describe("listEntries", () => {
  test("lists the files of a real zip", async () => {
    const entries = await listEntries({ source: await fileSource(FIXTURE) });
    assert.deepEqual(
      entries.map(({ name, method, size, compressedSize }) => ({
        name,
        method,
        size,
        compressedSize,
      })),
      [
        { name: "a.txt", method: 8, size: 48, compressedSize: 12 },
        { name: "PGPUBprod/a.xml", method: 8, size: 51, compressedSize: 18 },
        { name: "b.txt", method: 0, size: 7, compressedSize: 7 },
      ],
    );
  });

  test("leaves out directory entries", async () => {
    const bytes = await zipBytes({
      entries: [
        { name: "dir/", data: "" },
        { name: "dir/x.txt", data: "x" },
      ],
    });
    const entries = await listEntries({ source: memorySource(bytes) });
    assert.deepEqual(
      entries.map((e) => e.name),
      ["dir/x.txt"],
    );
  });

  test("throws ZipError on a truncated zip", async () => {
    const bytes = await zipBytes({ entries: [{ name: "a.txt", data: "abc", method: 8 }] });
    await assert.rejects(
      listEntries({ source: memorySource(bytes.subarray(0, bytes.length - 10)) }),
      new ZipError("no end of central directory record"),
    );
  });

  test("throws ZipError on an empty source", async () => {
    await assert.rejects(
      listEntries({ source: memorySource(Buffer.alloc(0)) }),
      new ZipError("empty file"),
    );
  });
});

describe("readEntry", () => {
  test("streams each member's exact bytes", async () => {
    const source = await fileSource(FIXTURE);
    const entries = await listEntries({ source });
    const texts = [];

    for (const entry of entries) {
      texts.push(await collect(readEntry({ source, entry })));
    }

    assert.deepEqual(texts, [A_TXT, A_XML, B_TXT]);
  });

  test("a small chunkSize gives the same bytes", async () => {
    const source = await fileSource(FIXTURE);
    const entries = await listEntries({ source });
    const texts = [];

    for (const entry of entries) {
      texts.push(await collect(readEntry({ source, entry, chunkSize: 7 })));
    }

    assert.deepEqual(texts, [A_TXT, A_XML, B_TXT]);
  });

  test("reads at most chunkSize bytes at a time", async () => {
    const bytes = await readFixture();
    /** @type {number[]} */
    const lengths = [];
    const source = {
      size: bytes.length,
      read: async (/** @type {{ start: number, end: number }} */ { start, end }) => {
        lengths.push(end - start);

        return bytes.subarray(start, end);
      },
    };
    const entries = await listEntries({ source });
    const entry = entries[1];
    assert.ok(entry);
    lengths.length = 0;
    await collect(readEntry({ source, entry, chunkSize: 7 }));
    assert.deepEqual(lengths, [30, 7, 7, 4]);
  });

  test("works over a fake in-memory source", async () => {
    const source = memorySource(
      await zipBytes({
        entries: [
          { name: "a.txt", data: "deflated deflated deflated", method: 8 },
          { name: "b.txt", data: "stored" },
        ],
      }),
    );
    const entries = await listEntries({ source });
    const texts = [];

    for (const entry of entries) {
      texts.push(await collect(readEntry({ source, entry, chunkSize: 5 })));
    }

    assert.deepEqual(texts, ["deflated deflated deflated", "stored"]);
  });

  test("reads Zip64 zips", async () => {
    const source = memorySource(
      await zipBytes({ entries: [{ name: "a.txt", data: "zip64 data", method: 8 }], zip64: true }),
    );
    const [entry] = await listEntries({ source });
    assert.ok(entry);
    assert.equal(entry.size, 10);
    assert.equal(await collect(readEntry({ source, entry })), "zip64 data");
  });

  test("throws ZipError on corrupt deflate data", async () => {
    const bytes = await zipBytes({
      entries: [{ name: "a.txt", data: "abc abc abc abc abc abc", method: 8 }],
    });
    // The data starts after the 30-byte local header and the 5-byte name.
    bytes.fill(0xff, 35, 40);
    const source = memorySource(bytes);
    const [entry] = await listEntries({ source });
    assert.ok(entry);
    await assert.rejects(
      collect(readEntry({ source, entry })),
      new ZipError("corrupt deflate data in a.txt"),
    );
  });

  test("throws ZipError on an unsupported method", async () => {
    const source = memorySource(
      await zipBytes({ entries: [{ name: "a.txt", data: "x", method: 9 }] }),
    );
    const [entry] = await listEntries({ source });
    assert.ok(entry);
    await assert.rejects(
      collect(readEntry({ source, entry })),
      new ZipError("unsupported method 9 in a.txt"),
    );
  });

  test("throws ZipError on an encrypted entry", async () => {
    const source = memorySource(await zipBytes({ entries: [{ name: "a.txt", data: "x" }] }));
    const [entry] = await listEntries({ source });
    assert.ok(entry);
    await assert.rejects(
      collect(readEntry({ source, entry: { ...entry, flags: 1 } })),
      new ZipError("encrypted entry a.txt"),
    );
  });
});

/** @returns {Promise<Buffer>} the fixture's bytes */
const readFixture = async () => {
  const source = await fileSource(FIXTURE);

  return source.read({ start: 0, end: source.size });
};
