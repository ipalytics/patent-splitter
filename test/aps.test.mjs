import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { join } from "node:path";

import { aps } from "../lib/formats/aps.mjs";
import { splitAtLines } from "../lib/boundaries.mjs";

const fixture = (/** @type {string} */ name) => join(import.meta.dirname, "fixtures", "aps", name);

/**
 * @param {string} name
 * @returns {Promise<{ file: Buffer, pieces: import("../lib/boundaries.mjs").Piece[] }>}
 */
const split = async (name) => {
  const path = fixture(name);
  const chunks = /** @type {AsyncIterable<Buffer>} */ (
    createReadStream(path, { highWaterMark: 64 })
  );
  const pieces = [];
  for await (const piece of splitAtLines({ chunks, marker: aps.marker })) {
    pieces.push(piece);
  }

  return { file: await readFile(path), pieces };
};

/**
 * @param {string} name
 * @param {{ headerLength: number, documents: { offset: number, identity: import("../lib/formats/format.mjs").Identity }[] }} expected
 */
const assertFixture = async (name, { headerLength, documents }) => {
  const { file, pieces } = await split(name);
  const [header, ...docs] = pieces;

  assert.equal(header?.kind, "header");
  assert.equal(header?.bytes.length, headerLength);
  assert.equal(docs.length, documents.length);
  assert.deepEqual(
    docs.map((doc) => ({ offset: doc.offset, identity: aps.identify(doc.bytes) })),
    documents,
  );
  assert.ok(Buffer.concat(pieces.map((piece) => piece.bytes)).equals(file));
};

describe("aps format", () => {
  test("has its constants", () => {
    assert.equal(aps.name, "aps");
    assert.equal(aps.type, "grant");
    assert.equal(aps.marker, "PATN");
    assert.equal(aps.ext, "txt");
  });
});

describe("aps fixtures", () => {
  test("1976 week 1: reissues", async () => {
    await assertFixture("pftaps19760106_wk01-excerpt.txt", {
      headerLength: 42,
      documents: [
        {
          offset: 42,
          identity: {
            number: "RE28671",
            sourceNumber: "RE0286710",
            kind: null,
            date: "1976-01-06",
            id: "USRE28671",
            part: "patent",
            warnings: [],
          },
        },
        {
          offset: 24110,
          identity: {
            number: "RE28672",
            sourceNumber: "RE0286729",
            kind: null,
            date: "1976-01-06",
            id: "USRE28672",
            part: "patent",
            warnings: [],
          },
        },
        {
          offset: 68370,
          identity: {
            number: "RE28673",
            sourceNumber: "RE0286737",
            kind: null,
            date: "1976-01-06",
            id: "USRE28673",
            part: "patent",
            warnings: [],
          },
        },
      ],
    });
  });

  test("1985 week 3: design, reissue, utility", async () => {
    await assertFixture("pftaps19850115_wk03-mixed-excerpt.txt", {
      headerLength: 42,
      documents: [
        {
          offset: 42,
          identity: {
            number: "D277158",
            sourceNumber: "D02771586",
            kind: null,
            date: "1985-01-15",
            id: "USD277158",
            part: "patent",
            warnings: [],
          },
        },
        {
          offset: 874,
          identity: {
            number: "RE31799",
            sourceNumber: "RE0317993",
            kind: null,
            date: "1985-01-15",
            id: "USRE31799",
            part: "patent",
            warnings: [],
          },
        },
        {
          offset: 17398,
          identity: {
            number: "4493285",
            sourceNumber: "044932855",
            kind: null,
            date: "1985-01-15",
            id: "US4493285",
            part: "patent",
            warnings: [],
          },
        },
      ],
    });
  });

  test("2001 week 1: lines padded to 80 columns", async () => {
    await assertFixture("pftaps20010102_wk01-excerpt.txt", {
      headerLength: 82,
      documents: [
        {
          offset: 82,
          identity: {
            number: "D435713",
            sourceNumber: "D04357132",
            kind: null,
            date: "2001-01-02",
            id: "USD435713",
            part: "patent",
            warnings: [],
          },
        },
        {
          offset: 7052,
          identity: {
            number: "D435714",
            sourceNumber: "D04357140",
            kind: null,
            date: "2001-01-02",
            id: "USD435714",
            part: "patent",
            warnings: [],
          },
        },
      ],
    });
  });
});

describe("aps identify", () => {
  const identify = (/** @type {string} */ text) => aps.identify(Buffer.from(text, "latin1"));

  test("reports a missing WKU", () => {
    assert.deepEqual(identify("PATN\r\nISD  19760106\r\n"), {
      number: null,
      sourceNumber: null,
      kind: null,
      date: "1976-01-06",
      id: null,
      part: "patent",
      warnings: ["WKU missing"],
    });
  });

  test("reports a missing ISD", () => {
    assert.deepEqual(identify("PATN\r\nWKU  RE0286710\r\n"), {
      number: "RE28671",
      sourceNumber: "RE0286710",
      kind: null,
      date: null,
      id: "USRE28671",
      part: "patent",
      warnings: ["ISD missing"],
    });
  });

  test("reports a bad ISD", () => {
    assert.deepEqual(identify("PATN\r\nWKU  RE0286710\r\nISD  19761340\r\n").warnings, [
      'ISD invalid: "19761340"',
    ]);
    assert.deepEqual(identify("PATN\r\nWKU  RE0286710\r\nISD  1976\r\n").warnings, [
      'ISD invalid: "1976"',
    ]);
  });

  test("a short WKU is invalid, not missing", () => {
    assert.deepEqual(identify("PATN\r\nWKU  0393027\r\nISD  19760106\r\n").warnings, [
      'WKU invalid: "0393027"',
    ]);
  });

  test("keeps a bad WKU's raw field and warns", () => {
    assert.deepEqual(identify("PATN\r\nWKU  garbage!!\r\nISD  19760106\r\n"), {
      number: null,
      sourceNumber: "garbage!!",
      kind: null,
      date: "1976-01-06",
      id: null,
      part: "patent",
      warnings: ['WKU invalid: "garbage!!"'],
    });
  });

  test("never throws on empty input", () => {
    assert.deepEqual(aps.identify(Buffer.alloc(0)).warnings, ["WKU missing", "ISD missing"]);
  });
});
