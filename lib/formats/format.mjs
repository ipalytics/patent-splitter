/**
 * What the splitter knows about one document: the minimal parse, nothing more.
 *
 * @typedef {object} Identity
 * @property {string | null} number canonical
 * @property {string | null} sourceNumber the raw number field (WKU, B110, doc-number), latin1; APS
 *   trims trailing spaces, XML keeps the text as written
 * @property {string | null} kind e.g. "B2"; always null for APS
 * @property {string | null} date YYYY-MM-DD
 * @property {string | null} id "US" + number (+ kind when non-null); null when number is null
 * @property {"patent" | "sequence"} part `sequence` for a sequence listing (`sequence-cwu`), which
 *   is its own document with its patent's number, kind, and date
 * @property {string[]} warnings
 */

/**
 * @typedef {object} Format
 * @property {string} name e.g. "aps"
 * @property {"grant" | "application"} type
 * @property {string} marker the line prefix that starts a document
 * @property {string} ext file extension for emitted documents
 * @property {(bytes: Buffer) => Identity} identify reads the front matter only and never throws
 */

export {};
