import { isoDate } from "../dates.mjs";
import { grantNumber, quoteRaw } from "../numbers.mjs";

/** Read this far when a document has no end tag for its front matter. */
const FALLBACK = 65536;

/**
 * The front matter as latin1 text, up to and including the first `end`. Never decodes the whole
 * document.
 *
 * @param {{ bytes: Buffer, end: string }} opts
 * @returns {string}
 */
export const frontMatter = ({ bytes, end }) => {
  const at = bytes.indexOf(end, 0, "latin1");

  return bytes
    .subarray(0, at === -1 ? Math.min(bytes.length, FALLBACK) : at + end.length)
    .toString("latin1");
};

/**
 * @param {{ head: string, tag: string }} opts
 * @returns {string | null} the raw text of the first `<tag>` element, or null
 */
export const field = ({ head, tag }) =>
  new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`).exec(head)?.[1] ?? null;

/**
 * @typedef {object} Tags
 * @property {string} number
 * @property {string} kind
 * @property {string} date
 */

/**
 * Build an identity from the raw number, kind, and date fields.
 *
 * @param {{
 *   type: "grant" | "application",
 *   raw: { number: string | null, kind: string | null, date: string | null },
 *   tags: Tags,
 *   suffix?: string,
 *   part?: "patent" | "sequence",
 *   warnings?: string[],
 * }} opts `suffix` is added to the id; `warnings` come after the field warnings
 * @returns {import("./format.mjs").Identity}
 */
export const buildIdentity = ({ type, raw, tags, suffix = "", part = "patent", warnings = [] }) => {
  /** @type {string[]} */
  const found = [];

  /** @type {string | null} */
  let number = null;
  /** @type {string | null} a kind code found glued to an application number */
  let numberKind = null;
  if (raw.number === null) {
    found.push(`${tags.number} missing`);
  } else {
    const text = raw.number.trim();
    // Seen once: `20230088108A1` with `<kind>P1</kind>`. USPTO's file name and its later grant
    // both cite that publication as kind A1, so the suffix wins over the kind field.
    const glued = type === "application" ? /^(\d{11})([A-Z]\d)$/.exec(text) : null;
    if (glued?.[1] !== undefined && glued[2] !== undefined) {
      number = glued[1];
      numberKind = glued[2];
    } else {
      number = type === "grant" ? grantNumber(text) : /^\d{11}$/.test(text) ? text : null;
    }

    if (number === null) {
      found.push(`${tags.number} invalid: ${quoteRaw(raw.number)}`);
    }
  }

  /** @type {string | null} */
  let kind = null;
  /** @type {string | null} what's wrong with the kind field */
  let kindProblem = null;
  if (raw.kind === null) {
    kindProblem = `${tags.kind} missing`;
  } else if (/^[A-Z]\d?$/.test(raw.kind.trim())) {
    kind = raw.kind.trim();
  } else {
    kindProblem = `${tags.kind} invalid: ${quoteRaw(raw.kind)}`;
  }

  // A kind glued to the number replaces the kind field, so the field's problem joins its warning.
  if (numberKind !== null) {
    const other = kindProblem ?? (kind === numberKind ? null : `${tags.kind} says ${kind}`);
    const note = other === null ? "" : `; ${other}`;
    found.push(
      `${tags.number} fixed up: ${quoteRaw(raw.number ?? "")} (kind ${numberKind}${note})`,
    );
    kind = numberKind;
  } else if (kindProblem !== null) {
    found.push(kindProblem);
  }

  /** @type {string | null} */
  let date = null;
  if (raw.date === null) {
    found.push(`${tags.date} missing`);
  } else {
    date = isoDate(raw.date.trim());
    if (date === null) {
      found.push(`${tags.date} invalid: ${quoteRaw(raw.date)}`);
    }
  }

  return {
    number,
    sourceNumber: raw.number,
    kind,
    date,
    id: number === null ? null : `US${number}${kind ?? ""}${suffix}`,
    part,
    warnings: [...found, ...warnings],
  };
};

/**
 * The identify function for the v4 formats (`ipg`, `ipa`), which also find `sequence-cwu`
 * documents: separate documents with the same publication reference as their patent.
 *
 * @param {{ type: "grant" | "application", root: string }} opts the expected root element
 * @returns {(bytes: Buffer) => import("./format.mjs").Identity}
 */
export const identifyV4 =
  ({ type, root }) =>
  (bytes) => {
    const head = frontMatter({ bytes, end: "</publication-reference>" });
    /** @type {string[]} */
    const warnings = [];

    const rootMatch = /<([A-Za-z][\w.-]*)(\s[^>]*)?>/.exec(head);
    const name = rootMatch?.[1];
    if (name === undefined) {
      warnings.push("root missing");
    } else if (name !== root && name !== "sequence-cwu") {
      warnings.push(`root unexpected: ${quoteRaw(name)}`);
    }

    let suffix = "";
    if (name === "sequence-cwu") {
      const id = /\sid="([^"]*)"/.exec(rootMatch?.[2] ?? "")?.[1];
      if (id !== undefined && /^[A-Za-z0-9-]+$/.test(id)) {
        suffix = `-${id}`;
      } else {
        warnings.push(
          id === undefined ? "sequence-cwu id missing" : `sequence-cwu id invalid: ${quoteRaw(id)}`,
        );
        suffix = "-SEQLST";
      }
    }

    const start = head.indexOf("<publication-reference");
    const ref = start === -1 ? "" : head.slice(start);

    return buildIdentity({
      type,
      raw: {
        number: field({ head: ref, tag: "doc-number" }),
        kind: field({ head: ref, tag: "kind" }),
        date: field({ head: ref, tag: "date" }),
      },
      tags: { number: "doc-number", kind: "kind", date: "date" },
      suffix,
      part: name === "sequence-cwu" ? "sequence" : "patent",
      warnings,
    });
  };
