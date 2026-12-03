import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";

import { fileSource } from "../lib/source.mjs";
import { split } from "../lib/split.mjs";

// Opt-in: set PATENT_DATA to a patent-fetch disk store, which keeps zips at
// `uspto/<product>/<year>/<zip>` (see `npm run test:real`).
const data = process.env.PATENT_DATA;

describe("real 1976 week 01", { skip: data ? false : "PATENT_DATA is not set" }, () => {
  test("splits into 1,379 documents that account for the whole member", async () => {
    const zip = join(data ?? "", "uspto/ptgraps/1976/pftaps19760106_wk01.zip");
    let count = 0;
    let total = 0;
    let firstOffset = -1;
    let firstId = null;
    let missingId = 0;

    for await (const doc of split({ source: await fileSource(zip) })) {
      if (doc.index === 0) {
        firstOffset = doc.offset;
        firstId = doc.id;
      }

      if (doc.id === null) {
        missingId++;
      }

      count++;
      total += doc.bytes.length;
    }

    assert.equal(count, 1379);
    assert.equal(firstOffset, 42);
    assert.equal(firstId, "USRE28671");
    assert.equal(missingId, 0);
    assert.equal(firstOffset + total, 47364083);
  });
});

/**
 * @param {{ zip: string, count: number, first: string, sequences: number }} opts
 */
const assertWeek = async ({ zip, count: expected, first, sequences: expectedSequences }) => {
  let count = 0;
  let firstId = null;
  let sequences = 0;
  let warned = 0;

  for await (const doc of split({ source: await fileSource(join(data ?? "", zip)) })) {
    if (doc.index === 0) {
      firstId = doc.id;
    }

    if (doc.id.includes("-SEQLST")) {
      sequences++;
    }

    if (doc.warnings.length > 0) {
      warned++;
    }

    count++;
  }

  assert.equal(count, expected);
  assert.equal(firstId, first);
  assert.equal(sequences, expectedSequences);
  assert.equal(warned, 0);
};

describe("real pg020101", { skip: data ? false : "PATENT_DATA is not set" }, () => {
  test("splits into 2,188 documents without warnings", async () => {
    await assertWeek({
      zip: "uspto/ptgrxml/2002/pg020101.zip",
      count: 2188,
      first: "USD452599S1",
      sequences: 0,
    });
  });
});

describe("real ipg050104", { skip: data ? false : "PATENT_DATA is not set" }, () => {
  test("splits into 3,261 documents, 66 of them sequence listings", async () => {
    await assertWeek({
      zip: "uspto/ptgrxml/2005/ipg050104.zip",
      count: 3261,
      first: "USD500396S1",
      sequences: 66,
    });
  });
});

describe("real pa010315", { skip: data ? false : "PATENT_DATA is not set" }, () => {
  test("splits into 47 documents without warnings", async () => {
    await assertWeek({
      zip: "uspto/appxml/2001/pa010315.zip",
      count: 47,
      first: "US20010000001A1",
      sequences: 0,
    });
  });
});

describe("real ipa050106", { skip: data ? false : "PATENT_DATA is not set" }, () => {
  test("splits into 5,586 documents, 254 of them sequence listings", async () => {
    await assertWeek({
      zip: "uspto/appxml/2005/ipa050106.zip",
      count: 5586,
      first: "US20050000001A1",
      sequences: 254,
    });
  });
});
