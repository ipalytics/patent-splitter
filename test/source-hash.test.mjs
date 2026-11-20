import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { sourceSha256 } from "../lib/source-hash.mjs";

const HELLO = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

describe("sourceSha256", () => {
  /** @type {string} */
  let dir;
  /** @type {string} */
  let path;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hash-test-"));
    path = join(dir, "a.zip");
    await writeFile(path, "hello");
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("hashes the file when there is no sidecar", async () => {
    assert.equal(await sourceSha256({ path }), HELLO);
  });

  test("uses the sidecar when its filesize matches", async () => {
    await writeFile(`${path}.json`, JSON.stringify({ sha256: "abc", filesize: 5 }));
    assert.equal(await sourceSha256({ path }), "abc");
  });

  test("ignores a sidecar with a different filesize or bad JSON", async () => {
    await writeFile(`${path}.json`, JSON.stringify({ sha256: "abc", filesize: 6 }));
    assert.equal(await sourceSha256({ path }), HELLO);

    await writeFile(`${path}.json`, "{");
    assert.equal(await sourceSha256({ path }), HELLO);
  });
});
