import { splitAtLines } from "./boundaries.mjs";
import { formatFor } from "./formats/index.mjs";
import { listEntries, readEntry } from "./zip.mjs";

/**
 * One document, byte for byte. A member's header (the bytes before document 0) isn't yielded; its
 * length is document 0's `offset`.
 *
 * @typedef {Omit<import("./formats/format.mjs").Identity, "number" | "id"> & {
 *   number: string, id: string,
 *   member: string, format: string, ext: string, type: "grant" | "application",
 *   index: number, offset: number, bytes: Buffer }} Document
 */

/** A document whose identity can't be read, so it has no `id`. */
export class IdentityError extends Error {
  name = "IdentityError";

  /** @type {string} */
  member;
  /** @type {number} */
  index;
  /** @type {number} */
  offset;
  /** @type {string[]} */
  warnings;

  /**
   * @param {string} message
   * @param {{ member: string, index: number, offset: number, warnings: string[] }} where
   */
  constructor(message, { member, index, offset, warnings }) {
    super(message);
    this.member = member;
    this.index = index;
    this.offset = offset;
    this.warnings = warnings;
  }
}

/**
 * Split every member of a zip into documents, in member order.
 *
 * @param {{ source: import("./source.mjs").Source, format?: string }} opts `format` is a name that
 *   overrides detection
 * @returns {AsyncGenerator<Document>}
 * @throws {import("./errors.mjs").UsageError} before the first document, when a member's format
 *   can't be determined
 * @throws {import("./zip.mjs").ZipError} when the zip is damaged
 * @throws {IdentityError} at a document with no number, so it can be assessed rather than guessed
 */
export async function* split({ source, format }) {
  const entries = await listEntries({ source });
  // Resolve every format first, so a bad `format` fails before anything is yielded.
  const members = entries.flatMap((entry) => {
    const fmt = formatFor({ member: entry.name, format });

    return fmt ? [{ entry, fmt }] : [];
  });

  for (const { entry, fmt } of members) {
    const pieces = splitAtLines({
      chunks: readEntry({ source, entry }),
      marker: fmt.marker,
    });
    let index = 0;

    for await (const { kind, offset, bytes } of pieces) {
      if (kind === "header") {
        continue;
      }

      const { number, id, ...identity } = fmt.identify(bytes);
      if (number === null || id === null) {
        const why = identity.warnings.join("; ");
        throw new IdentityError(
          `${entry.name}: document ${index} at offset ${offset} has no id (${why})`,
          { member: entry.name, index, offset, warnings: identity.warnings },
        );
      }

      yield {
        ...identity,
        number,
        id,
        member: entry.name,
        format: fmt.name,
        ext: fmt.ext,
        type: fmt.type,
        index: index++,
        offset,
        bytes,
      };
    }
  }
}
