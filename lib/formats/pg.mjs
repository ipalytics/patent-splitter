import { buildIdentity, frontMatter } from "./xml.mjs";

/**
 * @param {Buffer} bytes one PATDOC document
 * @returns {import("./format.mjs").Identity}
 */
const identify = (bytes) => {
  const head = frontMatter({ bytes, end: "</B100>" });

  return buildIdentity({
    type: "grant",
    raw: {
      number:
        /<B110\b[^>]*>\s*<DNUM\b[^>]*>\s*<PDAT\b[^>]*>([^<]*)<\/PDAT>/.exec(head)?.[1] ?? null,
      kind: /<B130\b[^>]*>\s*<PDAT\b[^>]*>([^<]*)<\/PDAT>/.exec(head)?.[1] ?? null,
      date: /<B140\b[^>]*>\s*<DATE\b[^>]*>\s*<PDAT\b[^>]*>([^<]*)<\/PDAT>/.exec(head)?.[1] ?? null,
    },
    tags: { number: "B110", kind: "B130", date: "B140" },
  });
};

/** @satisfies {import("./format.mjs").Format} */
export const pg = {
  name: "pg",
  type: "grant",
  marker: "<?xml",
  ext: "xml",
  identify,
};
