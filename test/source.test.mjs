import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";

import { fileSource } from "../lib/source.mjs";

const FIXTURE = join(import.meta.dirname, "fixtures/small.zip");

describe("fileSource", () => {
  test("reports the file size", async () => {
    const source = await fileSource(FIXTURE);
    assert.equal(source.size, 337);
  });

  test("reads [start, end) and starts with the zip signature", async () => {
    const source = await fileSource(FIXTURE);
    assert.deepEqual([...(await source.read({ start: 0, end: 4 }))], [0x50, 0x4b, 0x03, 0x04]);
  });

  test("throws when the range runs past the end", async () => {
    const source = await fileSource(FIXTURE);
    await assert.rejects(source.read({ start: 330, end: 400 }), /short read/);
  });
});
