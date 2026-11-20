import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";

/**
 * @param {string} path a zip
 * @returns {Promise<string | null>} the sha256 from `<path>.json` when it matches the file's size
 */
const fromSidecar = async (path) => {
  try {
    const [text, { size }] = await Promise.all([readFile(`${path}.json`, "utf8"), stat(path)]);
    const sidecar = JSON.parse(text);

    return typeof sidecar?.sha256 === "string" && sidecar.filesize === size ? sidecar.sha256 : null;
  } catch {
    return null;
  }
};

/**
 * The sha256 (hex) of a file: free from patent-fetch's `<path>.json` sidecar when it parses and
 * its `filesize` matches, otherwise one streamed read pass.
 *
 * @param {{ path: string }} opts
 * @returns {Promise<string>}
 */
export const sourceSha256 = async ({ path }) => {
  const known = await fromSidecar(path);
  if (known !== null) {
    return known;
  }

  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }

  return hash.digest("hex");
};
