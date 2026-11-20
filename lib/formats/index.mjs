import { UsageError } from "../errors.mjs";

import { aps } from "./aps.mjs";
import { ipa } from "./ipa.mjs";
import { ipg } from "./ipg.mjs";
import { pa } from "./pa.mjs";
import { pg } from "./pg.mjs";

/** Formats by name. */
export const FORMATS = { aps, pg, ipg, pa, ipa };

/** Member-name rules keyed by source family, matched on the member's basename, not the zip name. */
export const RULES = {
  uspto: [
    { pattern: /^pftaps.*\.txt$/i, format: "aps" },
    { pattern: /^pg\d{6}.*\.xml$/i, format: "pg" },
    { pattern: /^ipg\d{6}.*\.xml$/i, format: "ipg" },
    { pattern: /^pa\d{6}.*\.xml$/i, format: "pa" },
    { pattern: /^ipa\d{6}.*\.xml$/i, format: "ipa" },
  ],
};

/** Members never split. A `.sgm` member's `.xml` sibling in the same zip holds the same documents. */
export const SKIP = [/\.sgm$/i];

/**
 * @param {string} member
 * @returns {string} the name after the last slash
 */
const basename = (member) => member.slice(member.lastIndexOf("/") + 1);

/**
 * @param {{ member: string, format?: string }} opts `format` is a name that overrides detection
 * @returns {import("./format.mjs").Format | null} null when the member is skipped
 * @throws {UsageError} for an unknown `format`, or when nothing says what the format is
 */
export const formatFor = ({ member, format }) => {
  const name = basename(member);
  if (name === "" || SKIP.some((pattern) => pattern.test(name))) {
    return null;
  }

  if (format !== undefined) {
    const found = Object.entries(FORMATS).find(([key]) => key === format)?.[1];
    if (!found) {
      throw new UsageError(
        `--format: unknown format ${format} (known: ${Object.keys(FORMATS).join(", ")})`,
      );
    }

    return found;
  }

  const rule = Object.values(RULES)
    .flat()
    .find(({ pattern }) => pattern.test(name));
  const found = Object.entries(FORMATS).find(([key]) => key === rule?.format)?.[1];
  if (!found) {
    throw new UsageError(`--format: can't tell the format of member ${member}; pass --format`);
  }

  return found;
};
