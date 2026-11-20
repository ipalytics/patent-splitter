import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { apsWku, grantNumber } from "../lib/numbers.mjs";

describe("grantNumber", () => {
  test("strips leading zeros and keeps the prefix", () => {
    assert.equal(grantNumber("06502268"), "6502268");
    assert.equal(grantNumber("D0468073"), "D468073");
    assert.equal(grantNumber("D1056398"), "D1056398");
    assert.equal(grantNumber("RE028671"), "RE28671");
    assert.equal(grantNumber("PP012345"), "PP12345");
  });

  test("rejects anything else", () => {
    assert.equal(grantNumber(""), null);
    assert.equal(grantNumber("0000"), null);
    assert.equal(grantNumber("X123"), null);
    assert.equal(grantNumber("12a"), null);
  });
});

describe("apsWku", () => {
  test("accepts a valid check digit", () => {
    assert.deepEqual(apsWku("RE0286710"), { number: "RE28671", warnings: [] });
    assert.deepEqual(apsWku("D02778041"), { number: "D277804", warnings: [] });
    assert.deepEqual(apsWku("D02771586"), { number: "D277158", warnings: [] });
  });

  test("accepts 0 or & where the rule gives 10", () => {
    assert.deepEqual(apsWku("039302750"), { number: "3930275", warnings: [] });
    assert.deepEqual(apsWku("03930275&"), { number: "3930275", warnings: [] });
  });

  test("keeps the number and warns on a wrong check digit", () => {
    assert.deepEqual(apsWku("039302751"), {
      number: "3930275",
      warnings: ["WKU check digit: expected &, got 1"],
    });
    assert.deepEqual(apsWku("D02771587"), {
      number: "D277158",
      warnings: ["WKU check digit: expected 6, got 7"],
    });
  });

  test("fixes up a known-bad value", () => {
    assert.deepEqual(apsWku("05918876\xff"), {
      number: "5918876",
      warnings: ['WKU fixed up: "05918876\\xff"'],
    });
  });

  test("returns null with a warning for garbage", () => {
    assert.deepEqual(apsWku("garbage"), { number: null, warnings: ['WKU invalid: "garbage"'] });
    assert.deepEqual(apsWku("12345"), { number: null, warnings: ['WKU invalid: "12345"'] });
    assert.deepEqual(apsWku("X00000010"), {
      number: null,
      warnings: ['WKU invalid: "X00000010"'],
    });
  });
});
