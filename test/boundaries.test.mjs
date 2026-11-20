import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { splitAtLines } from "../lib/boundaries.mjs";

/**
 * Feed `input` in chunks of `size` bytes, with an empty chunk between each, and collect the pieces
 * with their bytes as latin1 text.
 *
 * @param {{ input: string, marker: string, size: number, follows?: (byte: number) => boolean }} opts
 * @returns {Promise<{ kind: string, offset: number, text: string }[]>}
 */
const split = async ({ input, marker, size, follows }) => {
  const bytes = Buffer.from(input, "latin1");
  const chunks = async function* () {
    for (let at = 0; at < bytes.length; at += size) {
      yield bytes.subarray(at, at + size);
      yield Buffer.alloc(0);
    }
  };

  const out = [];
  for await (const { kind, offset, bytes: piece } of splitAtLines({
    chunks: chunks(),
    marker,
    ...(follows ? { follows } : {}),
  })) {
    out.push({ kind, offset, text: piece.toString("latin1") });
  }

  return out;
};

/**
 * Assert the same pieces for every chunk size from 1 byte to the whole input.
 *
 * @param {{ input: string, marker: string, expected: { kind: string, offset: number, text: string }[], follows?: (byte: number) => boolean }} opts
 */
const assertEverySize = async ({ input, marker, expected, follows }) => {
  for (let size = 1; size <= input.length; size++) {
    assert.deepEqual(await split({ input, marker, size, follows }), expected, `chunk size ${size}`);
  }
};

describe("splitAtLines: APS-style CRLF text", () => {
  test("splits at PATN lines, keeps the header, and ignores PATN elsewhere", async () => {
    const header = "HHHHHT        APS1        ISSUE - 760106\r\n";
    const doc1 = "PATN\r\nWKU  039302750\r\nABST\r\nPAL  see PATN below xPATN\r\n";
    const doc2 = "PATN \r\nWKU  D02778041\r\nPATNX not a boundary\r\n";
    const doc3 = "PATN\r\nWKU  RE0286710\r\n";

    await assertEverySize({
      input: header + doc1 + doc2 + doc3,
      marker: "PATN",
      expected: [
        { kind: "header", offset: 0, text: header },
        { kind: "document", offset: 42, text: doc1 },
        { kind: "document", offset: 97, text: doc2 },
        { kind: "document", offset: 142, text: doc3 },
      ],
    });
  });

  test("matches PATN padded to 80 columns, as in 2001", async () => {
    const pad = (line = "") => `${line.padEnd(80)}\r\n`;
    const doc1 = pad("PATN") + pad("WKU  RE0371230");
    const doc2 = pad("PATN") + pad("WKU  062518902");

    await assertEverySize({
      input: doc1 + doc2,
      marker: "PATN",
      expected: [
        { kind: "document", offset: 0, text: doc1 },
        { kind: "document", offset: 164, text: doc2 },
      ],
    });
  });

  test("passes bytes that aren't UTF-8 through untouched", async () => {
    const doc1 = "PATN\r\nWKU  05918876\xff\r\n";
    const doc2 = "PATN\r\nPAL  \x9b\x9b\r\n";
    const out = await split({ input: doc1 + doc2, marker: "PATN", size: 3 });

    assert.deepEqual(out, [
      { kind: "document", offset: 0, text: doc1 },
      { kind: "document", offset: 22, text: doc2 },
    ]);
  });
});

describe("splitAtLines: XML-style LF text", () => {
  test("splits at <?xml plus whitespace, not at <?xml-stylesheet", async () => {
    const doc1 = '<?xml version="1.0"?>\n<a>1</a>\n';
    const doc2 =
      '<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet href="x.xsl"?>\n<b>2</b>\n';
    const doc3 = '<?xml\tversion="1.0"?>\n<c><?xml not at line start?></c>\n';

    await assertEverySize({
      input: doc1 + doc2 + doc3,
      marker: "<?xml",
      expected: [
        { kind: "document", offset: 0, text: doc1 },
        { kind: "document", offset: 31, text: doc2 },
        { kind: "document", offset: 111, text: doc3 },
      ],
    });
  });

  test("handles LF and CRLF documents in one stream", async () => {
    const doc1 = "<?xml v?>\r\n<a/>\r\n";
    const doc2 = "<?xml v?>\n<b/>\n";

    await assertEverySize({
      input: doc1 + doc2,
      marker: "<?xml",
      expected: [
        { kind: "document", offset: 0, text: doc1 },
        { kind: "document", offset: 17, text: doc2 },
      ],
    });
  });
});

describe("splitAtLines: edges", () => {
  test("a stream with no boundary is all header", async () => {
    await assertEverySize({
      input: "no markers\r\nhere PATN\r\n",
      marker: "PATN",
      expected: [{ kind: "header", offset: 0, text: "no markers\r\nhere PATN\r\n" }],
    });
  });

  test("an empty stream yields nothing", async () => {
    assert.deepEqual(await split({ input: "", marker: "PATN", size: 1 }), []);
  });

  test("a marker at the very end, with no byte after it, isn't a boundary", async () => {
    await assertEverySize({
      input: "PATN\r\nx\r\nPATN",
      marker: "PATN",
      expected: [{ kind: "document", offset: 0, text: "PATN\r\nx\r\nPATN" }],
    });
  });

  test("a document of only the marker line, and the last line without an EOL", async () => {
    await assertEverySize({
      input: "PATN\r\nPATN\r\nWKU",
      marker: "PATN",
      expected: [
        { kind: "document", offset: 0, text: "PATN\r\n" },
        { kind: "document", offset: 6, text: "PATN\r\nWKU" },
      ],
    });
  });

  test("a custom follows check", async () => {
    await assertEverySize({
      input: "#1 a\n#2 b\n#x c\n",
      marker: "#",
      follows: (byte) => byte >= 0x30 && byte <= 0x39,
      expected: [
        { kind: "document", offset: 0, text: "#1 a\n" },
        { kind: "document", offset: 5, text: "#2 b\n#x c\n" },
      ],
    });
  });

  test("an empty marker is an error", async () => {
    await assert.rejects(split({ input: "x", marker: "", size: 1 }), {
      name: "TypeError",
      message: "marker: must not be empty",
    });
  });
});
