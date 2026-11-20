import { apsWku, quoteRaw } from "../numbers.mjs";

/** The WKU and ISD lines sit in the first ~15 lines; later ISD lines are cited references. */
const FRONT_MATTER = 4096;

/**
 * @param {string} isd the raw ISD value
 * @returns {string | null} YYYY-MM-DD, or null when it isn't a real calendar day
 */
const isoDate = (isd) => {
  if (!/^\d{8}$/.test(isd)) {
    return null;
  }

  const [year, month, day] = [isd.slice(0, 4), isd.slice(4, 6), isd.slice(6, 8)].map(Number);
  const check = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0));
  const real =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === (month ?? 0) - 1 &&
    check.getUTCDate() === day;

  return real ? `${isd.slice(0, 4)}-${isd.slice(4, 6)}-${isd.slice(6, 8)}` : null;
};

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
