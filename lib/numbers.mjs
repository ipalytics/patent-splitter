const GRANT = /^(D|PP|RE|H|T)?(\d+)$/;

/** Raw WKU values known to be corrupt, mapped to what they should be. */
const WKU_FIXUPS = new Map([["05918876\xff", "059188766"]]);

/**
 * Canonicalize a grant number: keep the type prefix, drop leading zeros.
 *
 * @param {string} raw e.g. `06502268`, `D0468073`, `RE028671`
 * @returns {string | null} e.g. `6502268`, `D468073`, `RE28671`; null when it isn't a grant number
 */
export const grantNumber = (raw) => {
  const match = GRANT.exec(raw);
  if (!match) {
    return null;
  }

  const digits = (match[2] ?? "").replace(/^0+/, "");

  return digits === "" ? null : `${match[1] ?? ""}${digits}`;
};

/**
 * Quote a raw field for a warning, escaping bytes outside printable ASCII as `\xNN`.
 *
 * @param {string} raw latin1 text
 * @returns {string}
 */
export const quoteRaw = (raw) =>
  `"${raw.replace(/[^\x20-\x7e]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`)}"`;

/**
 * The expected APS check digit (Green Book p.152): weight the digits 2, 3, 4, ... from the right,
 * then take 11 minus the sum mod 11, with 11 as `0` and 10 as `&`.
 *
 * @param {string} digits
 * @returns {string}
 */
const checkDigit = (digits) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    sum += Number(digits[digits.length - 1 - i]) * (i + 2);
  }

  const r = 11 - (sum % 11);
  if (r === 11) {
    return "0";
  }

  return r === 10 ? "&" : String(r);
};

/**
 * Read a number out of an APS `WKU` field. Pre-2001 files write `0` where the rule gives 10 (`&`),
 * so both are accepted there. Any other check digit mismatch keeps the number and warns.
 *
 * @param {string} wku the raw 9-character field, as latin1 text
 * @returns {{ number: string | null, warnings: string[] }}
 */
export const apsWku = (wku) => {
  /** @type {string[]} */
  const warnings = [];

  const fixed = WKU_FIXUPS.get(wku);
  if (fixed !== undefined) {
    warnings.push(`WKU fixed up: ${quoteRaw(wku)}`);
    wku = fixed;
  }

  const match = /^([A-Z]*)(\d+)([\d&])$/.exec(wku);
  if (wku.length !== 9 || !match) {
    return { number: null, warnings: [`WKU invalid: ${quoteRaw(wku)}`] };
  }

  const [, prefix = "", digits = "", check = ""] = match;
  const number = grantNumber(prefix + digits);
  if (number === null) {
    return { number: null, warnings: [...warnings, `WKU invalid: ${quoteRaw(wku)}`] };
  }

  const expected = checkDigit(digits);
  if (check !== expected && !(expected === "&" && check === "0")) {
    warnings.push(`WKU check digit: expected ${expected}, got ${check}`);
  }

  return { number, warnings };
};
