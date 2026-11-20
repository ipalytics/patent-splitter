import { isoDate } from "../dates.mjs";
import { apsWku, quoteRaw } from "../numbers.mjs";

/** The WKU and ISD lines sit in the first ~15 lines; later ISD lines are cited references. */
const FRONT_MATTER = 4096;

/**
 * @param {Buffer} bytes one APS document
 * @returns {import("./format.mjs").Identity}
 */
const identify = (bytes) => {
  const head = bytes.subarray(0, FRONT_MATTER).toString("latin1");
  /** @type {string[]} */
  const warnings = [];

  // The whole line, trimmed of 2001's padding: apsWku rejects anything but 9 characters.
  const wkuMatch = /^WKU {2}([^\r\n]*)/m.exec(head);
  const sourceNumber = wkuMatch?.[1]?.replace(/ +$/, "") ?? null;
  /** @type {string | null} */
  let number = null;
  if (sourceNumber === null) {
    warnings.push("WKU missing");
  } else {
    const parsed = apsWku(sourceNumber);
    number = parsed.number;
    warnings.push(...parsed.warnings);
  }

  const isdMatch = /^ISD {2}([^\r\n]*)/m.exec(head);
  const isd = isdMatch?.[1]?.replace(/ +$/, "") ?? null;
  const date = isd === null ? null : isoDate(isd);
  if (isd === null) {
    warnings.push("ISD missing");
  } else if (date === null) {
    warnings.push(`ISD invalid: ${quoteRaw(isd)}`);
  }

  return {
    number,
    sourceNumber,
    kind: null,
    date,
    id: number === null ? null : `US${number}`,
    part: "patent",
    warnings,
  };
};

/** @satisfies {import("./format.mjs").Format} */
export const aps = {
  name: "aps",
  type: "grant",
  marker: "PATN",
  ext: "txt",
  identify,
};
