import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { Readable } from "node:stream";
import { join } from "node:path";

import { splitAtLines } from "../lib/boundaries.mjs";
import { ipa } from "../lib/formats/ipa.mjs";
import { ipg } from "../lib/formats/ipg.mjs";
import { pa } from "../lib/formats/pa.mjs";
import { pg } from "../lib/formats/pg.mjs";
import { field, frontMatter } from "../lib/formats/xml.mjs";

/**
 * Each document: offset, number, sourceNumber, kind, date, id, part, warnings.
 *
 * @typedef {[number, string, string, string, string, string, "patent" | "sequence", string[]]} Row
 */

/** @type {[string, import("../lib/formats/format.mjs").Format, Row[]][]} */
const FIXTURES = [
  [
    "pg020101-excerpt.xml",
    pg,
    [
      [0, "D452743", "D0452743", "S1", "2002-01-01", "USD452743S1", "patent", []],
      [3840, "D452744", "D0452744", "S1", "2002-01-01", "USD452744S1", "patent", []],
    ],
  ],
  [
    "ipg050104-excerpt.xml",
    ipg,
    [
      [0, "D500561", "D0500561", "S1", "2005-01-04", "USD500561S1", "patent", []],
      [5232, "D500566", "D0500566", "S1", "2005-01-04", "USD500566S1", "patent", []],
      [11039, "6838439", "06838439", "B2", "2005-01-04", "US6838439B2-SEQLST-1", "sequence", []],
    ],
  ],
  [
    "ipg060103-excerpt.xml",
    ipg,
    [
      [0, "D513359", "D0513359", "S1", "2006-01-03", "USD513359S1", "patent", []],
      [5634, "D513434", "D0513434", "S1", "2006-01-03", "USD513434S1", "patent", []],
    ],
  ],
  [
    "ipg070102-excerpt.xml",
    ipg,
    [
      [0, "D534605", "D0534605", "S1", "2007-01-02", "USD534605S1", "patent", []],
      [5701, "D534620", "D0534620", "S1", "2007-01-02", "USD534620S1", "patent", []],
    ],
  ],
  [
    "ipg130115-excerpt.xml",
    ipg,
    [
      [0, "D674330", "D0674330", "S1", "2013-01-15", "USD674330S1", "patent", []],
      [7088, "D674460", "D0674460", "S1", "2013-01-15", "USD674460S1", "patent", []],
    ],
  ],
  [
    "ipg131008-excerpt.xml",
    ipg,
    [
      [0, "D691212", "D0691212", "S1", "2013-10-08", "USD691212S1", "patent", []],
      [5200, "D691249", "D0691249", "S1", "2013-10-08", "USD691249S1", "patent", []],
    ],
  ],
  [
    "ipg150106-excerpt.xml",
    ipg,
    [
      [0, "D720530", "D0720530", "S1", "2015-01-06", "USD720530S1", "patent", []],
      [8094, "D720889", "D0720889", "S1", "2015-01-06", "USD720889S1", "patent", []],
    ],
  ],
  [
    "ipg220104-excerpt.xml",
    ipg,
    [
      [0, "D940058", "D0940058", "S1", "2022-01-04", "USD940058S1", "patent", []],
      [7142, "D940280", "D0940280", "S1", "2022-01-04", "USD940280S1", "patent", []],
    ],
  ],
  [
    "ipg220705-excerpt.xml",
    ipg,
    [
      [0, "D956601", "D0956601", "S1", "2022-07-05", "USD956601S1", "patent", []],
      [7928, "D956935", "D0956935", "S1", "2022-07-05", "USD956935S1", "patent", []],
    ],
  ],
  [
    "pa010315-excerpt.xml",
    pa,
    [
      [0, "20010000015", "20010000015", "A1", "2001-03-15", "US20010000015A1", "patent", []],
      [31640, "20010000037", "20010000037", "A1", "2001-03-15", "US20010000037A1", "patent", []],
      [47180, "20010000044", "20010000044", "A1", "2001-03-15", "US20010000044A1", "patent", []],
    ],
  ],
  [
    "pa020103-excerpt.xml",
    pa,
    [
      [0, "20020002718", "20020002718", "P1", "2002-01-03", "US20020002718P1", "patent", []],
      [7510, "20020002724", "20020002724", "P1", "2002-01-03", "US20020002724P1", "patent", []],
    ],
  ],
  [
    "ipa050106-excerpt.xml",
    ipa,
    [
      [0, "20050002872", "20050002872", "A1", "2005-01-06", "US20050002872A1", "patent", []],
      [
        5773,
        "20050003505",
        "20050003505",
        "A1",
        "2005-01-06",
        "US20050003505A1-SEQLST-1",
        "sequence",
        [],
      ],
      [6407, "20050003714", "20050003714", "A1", "2005-01-06", "US20050003714A1", "patent", []],
    ],
  ],
  [
    "ipa060105-excerpt.xml",
    ipa,
    [
      [0, "20060000730", "20060000730", "A1", "2006-01-05", "US20060000730A1", "patent", []],
      [5379, "20060003665", "20060003665", "A1", "2006-01-05", "US20060003665A1", "patent", []],
    ],
  ],
  [
    "ipa070104-excerpt.xml",
    ipa,
    [
      [0, "20070000795", "20070000795", "A1", "2007-01-04", "US20070000795A1", "patent", []],
      [6908, "20070001824", "20070001824", "A1", "2007-01-04", "US20070001824A1", "patent", []],
    ],
  ],
  [
    "ipa130117-excerpt.xml",
    ipa,
    [
      [0, "20130015278", "20130015278", "A1", "2013-01-17", "US20130015278A1", "patent", []],
      [9034, "20130015688", "20130015688", "A1", "2013-01-17", "US20130015688A1", "patent", []],
    ],
  ],
  [
    "ipa150101-excerpt.xml",
    ipa,
    [
      [0, "20150002282", "20150002282", "A1", "2015-01-01", "US20150002282A1", "patent", []],
      [7090, "20150005787", "20150005787", "A1", "2015-01-01", "US20150005787A1", "patent", []],
    ],
  ],
  [
    "ipa220106-excerpt.xml",
    ipa,
    [
      [0, "20220000126", "20220000126", "A1", "2022-01-06", "US20220000126A1", "patent", []],
      [9934, "20220006413", "20220006413", "A1", "2022-01-06", "US20220006413A1", "patent", []],
    ],
  ],
  [
    "ipa220707-excerpt.xml",
    ipa,
    [
      [0, "20220215976", "20220215976", "A1", "2022-07-07", "US20220215976A1", "patent", []],
      [10179, "20220216485", "20220216485", "A1", "2022-07-07", "US20220216485A1", "patent", []],
    ],
  ],
];

/**
 * @param {{ name: string, format: import("../lib/formats/format.mjs").Format, rows: Row[] }} opts
 */
const assertFixture = async ({ name, format, rows }) => {
  const path = join(import.meta.dirname, "fixtures", "xml", name);
  const chunks = /** @type {AsyncIterable<Buffer>} */ (
    createReadStream(path, { highWaterMark: 64 })
  );
  const pieces = [];
  for await (const piece of splitAtLines({ chunks, marker: format.marker })) {
    pieces.push(piece);
  }

  const file = await readFile(path);
  // These excerpts start at a document, so there is no header.
  assert.ok(pieces.every((piece) => piece.kind === "document"));
  assert.deepEqual(
    pieces.map((piece) => {
      const { number, sourceNumber, kind, date, id, part, warnings } = format.identify(piece.bytes);

      return [piece.offset, number, sourceNumber, kind, date, id, part, warnings];
    }),
    rows,
  );
  assert.ok(Buffer.concat(pieces.map((piece) => piece.bytes)).equals(file));
};

describe("xml formats", () => {
  test("have their constants", () => {
    assert.deepEqual(
      [pg, ipg, pa, ipa].map(({ name, type, marker, ext }) => ({ name, type, marker, ext })),
      [
        { name: "pg", type: "grant", marker: "<?xml", ext: "xml" },
        { name: "ipg", type: "grant", marker: "<?xml", ext: "xml" },
        { name: "pa", type: "application", marker: "<?xml", ext: "xml" },
        { name: "ipa", type: "application", marker: "<?xml", ext: "xml" },
      ],
    );
  });
});

describe("xml fixtures", () => {
  for (const [name, format, rows] of FIXTURES) {
    test(`${name} splits at <?xml and identifies each document`, async () => {
      await assertFixture({ name, format, rows });
    });
  }
});

describe("xml-stylesheet lines", () => {
  test("don't start a document", async () => {
    const data = Buffer.from(
      '<?xml version="1.0"?>\n<?xml-stylesheet href="a.xsl"?>\n<a/>\n<?xml version="1.0"?>\n<b/>\n',
    );
    const pieces = [];
    for await (const piece of splitAtLines({ chunks: Readable.from([data]), marker: "<?xml" })) {
      pieces.push(piece.offset);
    }

    assert.deepEqual(pieces, [0, 59]);
  });
});

describe("frontMatter", () => {
  test("ends at the end tag, inclusive", () => {
    assert.equal(frontMatter({ bytes: Buffer.from("<a></b>tail</b>"), end: "</b>" }), "<a></b>");
  });

  test("without an end tag, reads at most 65536 bytes", () => {
    assert.equal(frontMatter({ bytes: Buffer.from("<a>"), end: "</b>" }), "<a>");
    assert.equal(frontMatter({ bytes: Buffer.alloc(70000, "x"), end: "</b>" }).length, 65536);
  });
});

describe("field", () => {
  test("reads the first element, with or without attributes", () => {
    assert.equal(field({ head: "<a>1</a><a>2</a>", tag: "a" }), "1");
    assert.equal(field({ head: '<a x="y"> 2 </a>', tag: "a" }), " 2 ");
  });

  test("is null when absent or nested", () => {
    assert.equal(field({ head: "<ab>1</ab>", tag: "a" }), null);
    assert.equal(field({ head: "<a><b/></a>", tag: "a" }), null);
  });
});

const PG = (/** @type {string} */ b110, /** @type {string} */ b130, /** @type {string} */ b140) =>
  Buffer.from(
    `<?xml version="1.0"?>\n<PATDOC DTD="2.5">\n<SDOBI>\n<B100>\n${b110}\n${b130}\n${b140}\n</B100>\n</SDOBI>\n`,
  );
const B110 = "<B110><DNUM><PDAT>D0452599</PDAT></DNUM></B110>";
const B130 = "<B130><PDAT>S1</PDAT></B130>";
const B140 = "<B140><DATE><PDAT>20020101</PDAT></DATE></B140>";

describe("pg identify", () => {
  test("reads a document", () => {
    assert.deepEqual(pg.identify(PG(B110, B130, B140)), {
      number: "D452599",
      sourceNumber: "D0452599",
      kind: "S1",
      date: "2002-01-01",
      id: "USD452599S1",
      part: "patent",
      warnings: [],
    });
  });

  test("warns for missing fields, in order", () => {
    assert.deepEqual(pg.identify(PG("", "", "")), {
      number: null,
      sourceNumber: null,
      kind: null,
      date: null,
      id: null,
      part: "patent",
      warnings: ["B110 missing", "B130 missing", "B140 missing"],
    });
  });

  test("warns for invalid fields, keeping the id without a kind", () => {
    const bytes = PG(
      "<B110><DNUM><PDAT>X12</PDAT></DNUM></B110>",
      "<B130><PDAT>zz</PDAT></B130>",
      "<B140><DATE><PDAT>20020230</PDAT></DATE></B140>",
    );

    assert.deepEqual(pg.identify(bytes), {
      number: null,
      sourceNumber: "X12",
      kind: null,
      date: null,
      id: null,
      part: "patent",
      warnings: ['B110 invalid: "X12"', 'B130 invalid: "zz"', 'B140 invalid: "20020230"'],
    });
    assert.equal(pg.identify(PG(B110, "<B130><PDAT>zz</PDAT></B130>", B140)).id, "USD452599");
  });

  test("keeps the raw number untrimmed and canonicalizes the trimmed one", () => {
    const bytes = PG("<B110><DNUM><PDAT> 06335324 </PDAT></DNUM></B110>", B130, B140);

    assert.equal(pg.identify(bytes).sourceNumber, " 06335324 ");
    assert.equal(pg.identify(bytes).number, "6335324");
  });

  test("reads front matter without an end tag", () => {
    const bytes = Buffer.from(`<?xml version="1.0"?>\n<PATDOC>\n${B110}\n${B130}\n${B140}\n`);

    assert.equal(pg.identify(bytes).id, "USD452599S1");
  });
});

/**
 * @param {{ root: string, attrs?: string, number?: string, kind?: string, date?: string }} opts
 */
const v4 = ({ root, attrs = "", number = "D0500396", kind = "S1", date = "20050104" }) =>
  Buffer.from(
    `<?xml version="1.0"?>\n<!DOCTYPE ${root} SYSTEM "x.dtd" [ ]>\n<${root}${attrs}>\n<bib>\n` +
      `<publication-reference>\n<document-id>\n<country>US</country>\n` +
      `${number === "" ? "" : `<doc-number>${number}</doc-number>\n`}` +
      `${kind === "" ? "" : `<kind>${kind}</kind>\n`}` +
      `${date === "" ? "" : `<date>${date}</date>\n`}` +
      `</document-id>\n</publication-reference>\n`,
  );

describe("ipg identify", () => {
  test("reads a document", () => {
    assert.deepEqual(ipg.identify(v4({ root: "us-patent-grant" })), {
      number: "D500396",
      sourceNumber: "D0500396",
      kind: "S1",
      date: "2005-01-04",
      id: "USD500396S1",
      part: "patent",
      warnings: [],
    });
  });

  test("reads a sequence listing with its id as a suffix", () => {
    assert.deepEqual(
      ipg.identify(
        v4({ root: "sequence-cwu", attrs: ' id="SEQLST-1"', number: "06838079", kind: "B2" }),
      ),
      {
        number: "6838079",
        sourceNumber: "06838079",
        kind: "B2",
        date: "2005-01-04",
        id: "US6838079B2-SEQLST-1",
        part: "sequence",
        warnings: [],
      },
    );
  });

  test("warns for a missing or invalid sequence id and uses -SEQLST", () => {
    const missing = ipg.identify(v4({ root: "sequence-cwu", number: "06838079", kind: "B2" }));
    const invalid = ipg.identify(
      v4({ root: "sequence-cwu", attrs: ' id="A B"', number: "06838079", kind: "B2" }),
    );

    assert.equal(missing.id, "US6838079B2-SEQLST");
    assert.deepEqual(missing.warnings, ["sequence-cwu id missing"]);
    assert.equal(invalid.id, "US6838079B2-SEQLST");
    assert.deepEqual(invalid.warnings, ['sequence-cwu id invalid: "A B"']);
  });

  test("warns for an unexpected root and carries on", () => {
    const identity = ipg.identify(v4({ root: "us-patent-application" }));

    assert.equal(identity.id, "USD500396S1");
    assert.deepEqual(identity.warnings, ['root unexpected: "us-patent-application"']);
  });

  test("warns when there is no root, and no publication reference", () => {
    assert.deepEqual(ipg.identify(Buffer.from('<?xml version="1.0"?>\n')), {
      number: null,
      sourceNumber: null,
      kind: null,
      date: null,
      id: null,
      part: "patent",
      warnings: ["doc-number missing", "kind missing", "date missing", "root missing"],
    });
  });

  test("warns for missing and invalid fields, then for the root", () => {
    const identity = ipg.identify(v4({ root: "other", number: "", kind: "s", date: "2005-01-04" }));

    assert.equal(identity.id, null);
    assert.deepEqual(identity.warnings, [
      "doc-number missing",
      'kind invalid: "s"',
      'date invalid: "2005-01-04"',
      'root unexpected: "other"',
    ]);
  });

  test("reads front matter without an end tag", () => {
    const bytes = Buffer.from(
      "<us-patent-grant><publication-reference><doc-number>D0500396</doc-number><kind>S1</kind><date>20050104</date>",
    );

    assert.equal(ipg.identify(bytes).id, "USD500396S1");
  });
});

describe("ipa identify", () => {
  test("reads a document", () => {
    assert.deepEqual(
      ipa.identify(v4({ root: "us-patent-application", number: "20050002872", kind: "A1" })),
      {
        number: "20050002872",
        sourceNumber: "20050002872",
        kind: "A1",
        date: "2005-01-04",
        id: "US20050002872A1",
        part: "patent",
        warnings: [],
      },
    );
  });

  test("requires 11 digits", () => {
    const identity = ipa.identify(v4({ root: "us-patent-application", number: "2005000287" }));

    assert.equal(identity.number, null);
    assert.deepEqual(identity.warnings, ['doc-number invalid: "2005000287"']);
  });

  test("splits a kind code glued to the number; the suffix wins", () => {
    assert.deepEqual(
      ipa.identify(v4({ root: "us-patent-application", number: "20230088108A1", kind: "P1" })),
      {
        number: "20230088108",
        sourceNumber: "20230088108A1",
        kind: "A1",
        date: "2005-01-04",
        id: "US20230088108A1",
        part: "patent",
        warnings: ['doc-number fixed up: "20230088108A1" (kind A1; kind says P1)'],
      },
    );
  });

  test("a glued kind that agrees with the kind field still warns", () => {
    const identity = ipa.identify(
      v4({ root: "us-patent-application", number: "20230088108A1", kind: "A1" }),
    );

    assert.equal(identity.id, "US20230088108A1");
    assert.deepEqual(identity.warnings, ['doc-number fixed up: "20230088108A1" (kind A1)']);
  });

  test("a glued kind folds a missing kind field into one warning", () => {
    const identity = ipa.identify(
      v4({ root: "us-patent-application", number: "20230088108A1", kind: "" }),
    );

    assert.equal(identity.id, "US20230088108A1");
    assert.deepEqual(identity.warnings, [
      'doc-number fixed up: "20230088108A1" (kind A1; kind missing)',
    ]);
  });

  test("a glued kind folds an invalid kind field into one warning", () => {
    const identity = ipa.identify(
      v4({ root: "us-patent-application", number: "20230088108A1", kind: "a1" }),
    );

    assert.equal(identity.id, "US20230088108A1");
    assert.deepEqual(identity.warnings, [
      'doc-number fixed up: "20230088108A1" (kind A1; kind invalid: "a1")',
    ]);
  });

  test("reads a sequence listing", () => {
    const identity = ipa.identify(
      v4({ root: "sequence-cwu", attrs: ' id="SEQLST-1"', number: "20050003505", kind: "A1" }),
    );

    assert.equal(identity.id, "US20050003505A1-SEQLST-1");
    assert.equal(identity.part, "sequence");
  });
});

describe("pa identify", () => {
  const doc = (/** @type {string} */ ids) =>
    Buffer.from(
      `<?xml version="1.0"?>\n<!DOCTYPE patent-application-publication SYSTEM "x.dtd" []>\n` +
        `<patent-application-publication>\n<subdoc-bibliographic-information>\n<document-id>\n${ids}</document-id>\n`,
    );

  test("reads a document", () => {
    assert.deepEqual(
      pa.identify(
        doc(
          "<doc-number>20010000001</doc-number>\n<kind-code>A1</kind-code>\n<document-date>20010315</document-date>",
        ),
      ),
      {
        number: "20010000001",
        sourceNumber: "20010000001",
        kind: "A1",
        date: "2001-03-15",
        id: "US20010000001A1",
        part: "patent",
        warnings: [],
      },
    );
  });

  test("warns for missing and invalid fields", () => {
    assert.deepEqual(pa.identify(doc("")).warnings, [
      "doc-number missing",
      "kind-code missing",
      "document-date missing",
    ]);
    assert.deepEqual(
      pa.identify(
        doc(
          "<doc-number>1</doc-number><kind-code>a1</kind-code><document-date>20011301</document-date>",
        ),
      ).warnings,
      ['doc-number invalid: "1"', 'kind-code invalid: "a1"', 'document-date invalid: "20011301"'],
    );
  });
});
