# XML fixtures

Real excerpts from USPTO weekly files (public domain), cut at `<?xml` boundaries with bytes kept
(CRLF, except `pa`, which is LF). Each is the listed documents only, so there is no header. One per
DTD version; each has the two smallest main documents of its member, in file order, plus any extras
noted.

| Fixture                 | Source zip                   | Member                     | Documents (id)                                                             |
| ----------------------- | ---------------------------- | -------------------------- | -------------------------------------------------------------------------- |
| `pg020101-excerpt.xml`  | `ptgrxml/2002/pg020101.zip`  | `pg020101.xml`             | USD452743S1, USD452744S1                                                   |
| `ipg050104-excerpt.xml` | `ptgrxml/2005/ipg050104.zip` | `ipg050104.xml`            | USD500561S1, USD500566S1, US6838439B2-SEQLST-1 (sequence)                  |
| `ipg060103-excerpt.xml` | `ptgrxml/2006/ipg060103.zip` | `ipg060103.xml`            | USD513359S1, USD513434S1                                                   |
| `ipg070102-excerpt.xml` | `ptgrxml/2007/ipg070102.zip` | `ipg070102.xml`            | USD534605S1, USD534620S1                                                   |
| `ipg130115-excerpt.xml` | `ptgrxml/2013/ipg130115.zip` | `ipg130115.xml`            | USD674330S1, USD674460S1                                                   |
| `ipg131008-excerpt.xml` | `ptgrxml/2013/ipg131008.zip` | `ipg131008.xml`            | USD691212S1, USD691249S1                                                   |
| `ipg150106-excerpt.xml` | `ptgrxml/2015/ipg150106.zip` | `ipg150106.xml`            | USD720530S1, USD720889S1                                                   |
| `ipg220104-excerpt.xml` | `ptgrxml/2022/ipg220104.zip` | `ipg220104.xml`            | USD940058S1, USD940280S1                                                   |
| `ipg220705-excerpt.xml` | `ptgrxml/2022/ipg220705.zip` | `ipg220705.xml`            | USD956601S1, USD956935S1                                                   |
| `pa010315-excerpt.xml`  | `appxml/2001/pa010315.zip`   | `./PGPUBprod/pa010315.xml` | US20010000015A1, US20010000037A1, US20010000044A1 (has `<?xml-stylesheet`) |
| `pa020103-excerpt.xml`  | `appxml/2002/pa020103.zip`   | `pa020103.xml`             | US20020002718P1, US20020002724P1                                           |
| `ipa050106-excerpt.xml` | `appxml/2005/ipa050106.zip`  | `ipa050106.xml`            | US20050002872A1, US20050003505A1-SEQLST-1 (sequence), US20050003714A1      |
| `ipa060105-excerpt.xml` | `appxml/2006/ipa060105.zip`  | `ipa060105.xml`            | US20060000730A1, US20060003665A1                                           |
| `ipa070104-excerpt.xml` | `appxml/2007/ipa070104.zip`  | `ipa070104.xml`            | US20070000795A1, US20070001824A1                                           |
| `ipa130117-excerpt.xml` | `appxml/2013/ipa130117.zip`  | `ipa130117.xml`            | US20130015278A1, US20130015688A1                                           |
| `ipa150101-excerpt.xml` | `appxml/2015/ipa150101.zip`  | `ipa150101.xml`            | US20150002282A1, US20150005787A1                                           |
| `ipa220106-excerpt.xml` | `appxml/2022/ipa220106.zip`  | `ipa220106.xml`            | US20220000126A1, US20220006413A1                                           |
| `ipa220707-excerpt.xml` | `appxml/2022/ipa220707.zip`  | `ipa220707.xml`            | US20220215976A1, US20220216485A1                                           |
