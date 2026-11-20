import { identifyV4 } from "./xml.mjs";

/** @satisfies {import("./format.mjs").Format} */
export const ipa = {
  name: "ipa",
  type: "application",
  marker: "<?xml",
  ext: "xml",
  identify: identifyV4({ type: "application", root: "us-patent-application" }),
};
