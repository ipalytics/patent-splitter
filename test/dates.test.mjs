import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isoDate } from "../lib/dates.mjs";

describe("isoDate", () => {
  test("formats a real calendar day", () => {
    assert.equal(isoDate("20050104"), "2005-01-04");
    assert.equal(isoDate("20240229"), "2024-02-29");
  });

  test("rejects anything else", () => {
    assert.equal(isoDate("20230229"), null);
    assert.equal(isoDate("20011301"), null);
    assert.equal(isoDate("2005-01-04"), null);
    assert.equal(isoDate("2005010"), null);
    assert.equal(isoDate(""), null);
  });
});
