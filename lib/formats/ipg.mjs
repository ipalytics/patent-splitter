import { identifyV4 } from "./xml.mjs";

/** @satisfies {import("./format.mjs").Format} */
export const ipg = {
  name: "ipg",
  type: "grant",
  marker: "<?xml",
  ext: "xml",
  identify: identifyV4({ type: "grant", root: "us-patent-grant" }),
};
