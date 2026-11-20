/**
 * A slice of the stream: the `header` before the first boundary, or a `document` from one boundary
 * up to the next (or the end). Concatenated in order, the pieces are the input, byte for byte.
 *
 * @typedef {object} Piece
 * @property {"header" | "document"} kind
 * @property {number} offset where the piece starts in the stream
 * @property {Buffer} bytes
 */

const LF = 0x0a;

/** @param {number} byte */
const isSpace = (byte) => byte === 0x20 || byte === 0x09 || byte === 0x0d || byte === LF;

/**
 * Split a byte stream into documents at lines that start with `marker` followed by a byte that
 * `follows` accepts (by default a space, tab, CR, or LF). A line starts at the stream start or
 * after an LF, so CRLF and LF both work. A marker at the very end, with no byte after it, isn't a
 * boundary. Bytes are never decoded, and memory holds one piece plus the current chunk. Pieces
 * share memory with the input chunks, so a producer must not reuse its buffers.
 *
 * @param {{
 *   chunks: AsyncIterable<Buffer>,
 *   marker: string,
 *   follows?: (byte: number) => boolean,
 * }} opts `marker` is matched as latin1 bytes
 * @returns {AsyncGenerator<Piece>} a header first when there are bytes before the first boundary
 */
export async function* splitAtLines({ chunks, marker, follows = isSpace }) {
  const needle = Buffer.from(marker, "latin1");
  const m = needle.length;
  if (m === 0) {
    throw new TypeError("marker: must not be empty");
  }

  /** @type {Buffer[]} bytes of the current piece so far */
  let parts = [];
  let pieceOffset = 0;
  let seenBoundary = false;
  /** @type {Buffer} undecided bytes: a marker starting here may not have its follow byte yet */
  let tail = Buffer.alloc(0);
  /** Stream offset of `tail[0]`. */
  let tailOffset = 0;
  /** Whether `tail[0]` starts a line. */
  let tailAtLineStart = true;

  /** @returns {Piece | null} the finished piece, or null when it's empty */
  const finish = () => {
    const bytes = Buffer.concat(parts);
    const kind = seenBoundary ? "document" : "header";
    parts = [];

    return bytes.length > 0 ? { kind, offset: pieceOffset, bytes } : null;
  };

  /**
   * Find the boundaries in `buf` that are decidable before `limit`, finishing a piece at each.
   *
   * @param {{ buf: Buffer, limit: number }} opts
   * @returns {{ pieces: Piece[], start: number }} `start` is where the open piece begins in `buf`
   */
  const scan = ({ buf, limit }) => {
    /** @type {Piece[]} */
    const pieces = [];
    let start = 0;
    let at = buf.indexOf(needle, 0);

    while (at !== -1 && at < limit) {
      const lineStart = at === 0 ? tailAtLineStart : buf[at - 1] === LF;
      const next = buf[at + m];

      if (lineStart && next !== undefined && follows(next)) {
        parts.push(buf.subarray(start, at));
        const piece = finish();
        if (piece) {
          pieces.push(piece);
        }

        seenBoundary = true;
        pieceOffset = tailOffset + at;
        start = at;
      }

      at = buf.indexOf(needle, at + 1);
    }

    return { pieces, start };
  };

  for await (const chunk of chunks) {
    if (chunk.length === 0) {
      continue;
    }

    const buf = tail.length > 0 ? Buffer.concat([tail, chunk]) : chunk;
    // A marker at `keep` or later may lack its follow byte, so it waits for the next chunk.
    const keep = Math.max(0, buf.length - m);
    const { pieces, start } = scan({ buf, limit: keep });
    yield* pieces;

    // Boundaries are found only before `keep`, so the open piece starts at or before it.
    parts.push(buf.subarray(start, keep));
    if (keep > 0) {
      tailAtLineStart = buf[keep - 1] === LF;
    }

    tail = buf.subarray(keep);
    tailOffset += keep;
  }

  const { pieces, start } = scan({ buf: tail, limit: tail.length });
  yield* pieces;

  parts.push(tail.subarray(start));
  const last = finish();
  if (last) {
    yield last;
  }
}
