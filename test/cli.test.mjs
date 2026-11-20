import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { describe, test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);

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
    assert.equal(stderr, "patent-splitter: Unknown option '--nope'\n");
  });
});
