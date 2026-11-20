import { open, stat } from "node:fs/promises";

/**
 * @typedef {object} Source
 * @property {number} size total bytes
 * @property {(range: { start: number, end: number }) => Promise<Buffer>} read bytes
 *   [start, end), end exclusive; throws if fewer bytes come back
 */

/**
 * A source over a local file. Each `read` opens and closes the file, so nothing leaks.
 *
 * @param {string} path
 * @returns {Promise<Source>}
 */
export const fileSource = async (path) => {
  const { size } = await stat(path);

  return {
    size,
    read: async ({ start, end }) => {
      const length = end - start;
      const handle = await open(path, "r");

      try {
        const { bytesRead, buffer } = await handle.read(Buffer.alloc(length), 0, length, start);

        if (bytesRead < length) {
          throw new Error(`short read of ${path}: ${bytesRead} of ${length} bytes at ${start}`);
        }

        return buffer;
      } finally {
        await handle.close();
      }
    },
  };
};
