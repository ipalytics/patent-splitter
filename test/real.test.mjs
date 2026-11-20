import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";

import { fileSource } from "../lib/source.mjs";
import { split } from "../lib/split.mjs";

// Opt-in: set PATENT_DATA to a patent-data directory (see `npm run test:real`).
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
