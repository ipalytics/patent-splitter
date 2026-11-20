import { buildIdentity, field, frontMatter } from "./xml.mjs";

/**
 * @param {Buffer} bytes one patent-application-publication document
 * @returns {import("./format.mjs").Identity}
 */
const identify = (bytes) => {
  const head = frontMatter({ bytes, end: "</document-id>" });

  return buildIdentity({
    type: "application",
    raw: {
      number: field({ head, tag: "doc-number" }),
      kind: field({ head, tag: "kind-code" }),
      date: field({ head, tag: "document-date" }),
    },
    tags: { number: "doc-number", kind: "kind-code", date: "document-date" },
  });
};

/** @satisfies {import("./format.mjs").Format} */
export const pa = {
  name: "pa",
  type: "application",
  marker: "<?xml",
  ext: "xml",
  identify,
};
