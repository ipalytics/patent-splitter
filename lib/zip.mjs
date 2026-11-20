// Reads zips through a `Source`: the entry list from the central directory, and one entry's
// inflated bytes as a stream. Reads are ranged, since real files can be gigabytes.

import { pipeline, Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";

/** @typedef {import("./source.mjs").Source} Source */

/**
 * @typedef {object} Entry
 * @property {string} name
 * @property {number} method
 * @property {number} flags
 * @property {number} compressedSize
 * @property {number} size
 * @property {number} offset local header offset
 */

const EOCD_SIG = 0x06054b50;
const EOCD_LEN = 22;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_LOCATOR_LEN = 20;
const ZIP64_EOCD_SIG = 0x06064b50;
const ZIP64_EOCD_LEN = 56;
const CENTRAL_SIG = 0x02014b50;
const CENTRAL_LEN = 46;
const LOCAL_SIG = 0x04034b50;
const LOCAL_LEN = 30;
const MAX_COMMENT = 0xffff;
const MAX16 = 0xffff;
const MAX32 = 0xffffffff;

/** A damaged or unsupported zip. The message says what. */
export class ZipError extends Error {
  name = "ZipError";
}

/**
 * @param {{ source: Source, start: number, length: number, detail: string }} opts
 * @returns {Promise<Buffer>} exactly `length` bytes
 * @throws {ZipError} `detail` when the range is out of bounds or comes back short
 */
const readAt = async ({ source, start, length, detail }) => {
  if (start < 0 || start + length > source.size) {
    throw new ZipError(detail);
  }

  const buffer = await source.read({ start, end: start + length });

  if (buffer.length < length) {
    throw new ZipError(detail);
  }

  return buffer;
};

/**
 * @param {Buffer} buf
 * @param {number} at
 * @returns {number} the 8-byte little-endian value at `at`
 */
const u64 = (buf, at) => Number(buf.readBigUInt64LE(at));

/**
 * The entries and where the central directory starts, from the end of the source.
 *
 * @param {{ source: Source }} opts
 * @returns {Promise<{ entries: Entry[], limit: number }>} `limit` is the central directory offset
 * @throws {ZipError} when the structure is damaged
 */
const readEntries = async ({ source }) => {
  const { size } = source;

  if (size === 0) {
    throw new ZipError("empty file");
  }

  const tailLength = Math.min(size, EOCD_LEN + MAX_COMMENT);
  const tailStart = size - tailLength;
  const tail = await readAt({
    source,
    start: tailStart,
    length: tailLength,
    detail: "no end of central directory record",
  });
  const eocdAt = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));

  if (eocdAt < 0 || eocdAt + EOCD_LEN > tail.length || tail.readUInt32LE(eocdAt) !== EOCD_SIG) {
    throw new ZipError("no end of central directory record");
  }

  const eocdOffset = tailStart + eocdAt;
  let count = tail.readUInt16LE(eocdAt + 10);
  let directorySize = tail.readUInt32LE(eocdAt + 12);
  let directoryOffset = tail.readUInt32LE(eocdAt + 16);

  if (count === MAX16 || directorySize === MAX32 || directoryOffset === MAX32) {
    const detail = "bad Zip64 end of central directory record";
    const locator = await readAt({
      source,
      start: eocdOffset - ZIP64_LOCATOR_LEN,
      length: ZIP64_LOCATOR_LEN,
      detail,
    });

    if (locator.readUInt32LE(0) !== ZIP64_LOCATOR_SIG) {
      throw new ZipError(detail);
    }

    const record = await readAt({
      source,
      start: u64(locator, 8),
      length: ZIP64_EOCD_LEN,
      detail,
    });

    if (record.readUInt32LE(0) !== ZIP64_EOCD_SIG) {
      throw new ZipError(detail);
    }

    count = u64(record, 32);
    directorySize = u64(record, 40);
    directoryOffset = u64(record, 48);
  }

  if (directoryOffset + directorySize > eocdOffset) {
    throw new ZipError("central directory out of bounds");
  }

  const directory = await readAt({
    source,
    start: directoryOffset,
    length: directorySize,
    detail: "central directory out of bounds",
  });

  return {
    entries: parseDirectory({ directory, count, limit: directoryOffset }),
    limit: directoryOffset,
  };
};

/**
 * @param {{ directory: Buffer, count: number, limit: number }} opts `limit` is where entry data must
 *   end by
 * @returns {Entry[]}
 * @throws {ZipError} when an entry is malformed or doesn't fit before `limit`
 */
const parseDirectory = ({ directory, count, limit }) => {
  /** @type {Entry[]} */
  const entries = [];
  let at = 0;

  for (let i = 0; i < count; i++) {
    if (at + CENTRAL_LEN > directory.length || directory.readUInt32LE(at) !== CENTRAL_SIG) {
      throw new ZipError("bad central directory entry");
    }

    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    const next = at + CENTRAL_LEN + nameLength + extraLength + commentLength;

    if (next > directory.length) {
      throw new ZipError("bad central directory entry");
    }

    const extraAt = at + CENTRAL_LEN + nameLength;
    const entry = {
      name: directory.toString("utf8", at + CENTRAL_LEN, extraAt),
      flags: directory.readUInt16LE(at + 8),
      method: directory.readUInt16LE(at + 10),
      compressedSize: directory.readUInt32LE(at + 20),
      size: directory.readUInt32LE(at + 24),
      offset: directory.readUInt32LE(at + 42),
    };

    applyZip64({ entry, extra: directory.subarray(extraAt, extraAt + extraLength) });

    if (entry.offset + LOCAL_LEN + entry.compressedSize > limit) {
      throw new ZipError("entry out of bounds");
    }

    entries.push(entry);
    at = next;
  }

  return entries;
};

/**
 * Replace the fields that are 0xFFFFFFFF with the Zip64 extra field's values, which come in the
 * order uncompressed size, compressed size, offset, only for those fields.
 *
 * @param {{ entry: Entry, extra: Buffer }} opts
 * @throws {ZipError} when the extra field is missing or short
 */
const applyZip64 = ({ entry, extra }) => {
  const wanted = /** @type {const} */ (["size", "compressedSize", "offset"]).filter(
    (key) => entry[key] === MAX32,
  );

  if (wanted.length === 0) {
    return;
  }

  let at = 0;

  while (at + 4 <= extra.length) {
    const id = extra.readUInt16LE(at);
    const length = extra.readUInt16LE(at + 2);

    if (id === 1) {
      if (length < wanted.length * 8 || at + 4 + length > extra.length) {
        break;
      }

      wanted.forEach((key, i) => {
        entry[key] = u64(extra, at + 4 + i * 8);
      });

      return;
    }

    at += 4 + length;
  }

  throw new ZipError("bad central directory entry");
};

/**
 * @param {{ source: Source }} opts
 * @returns {Promise<Entry[]>} the files in the zip, in directory order, without directories
 * @throws {ZipError} when the zip is damaged
 */
export const listEntries = async ({ source }) => {
  const { entries } = await readEntries({ source });

  return entries.filter((entry) => !entry.name.endsWith("/"));
};

/**
 * @param {{ source: Source, start: number, end: number, chunkSize: number }} opts
 * @returns {AsyncGenerator<Buffer>} the range in slices of at most `chunkSize`
 */
async function* slices({ source, start, end, chunkSize }) {
  for (let at = start; at < end; at += chunkSize) {
    yield await source.read({ start: at, end: Math.min(at + chunkSize, end) });
  }
}

/**
 * Stream one entry's inflated bytes, holding about `chunkSize` of the entry in memory at a time.
 *
 * @param {{ source: Source, entry: Entry, chunkSize?: number }} opts
 * @returns {AsyncGenerator<Buffer>}
 * @throws {ZipError} for encryption, an unsupported method, or damaged data
 */
export async function* readEntry({ source, entry, chunkSize = 1 << 20 }) {
  const { name, method, flags } = entry;

  if (flags & 1) {
    throw new ZipError(`encrypted entry ${name}`);
  }

  if (method !== 0 && method !== 8) {
    throw new ZipError(`unsupported method ${method} in ${name}`);
  }

  const detail = `bad local header in ${name}`;
  const local = await readAt({ source, start: entry.offset, length: LOCAL_LEN, detail });

  if (local.readUInt32LE(0) !== LOCAL_SIG) {
    throw new ZipError(detail);
  }

  const start = entry.offset + LOCAL_LEN + local.readUInt16LE(26) + local.readUInt16LE(28);
  const end = start + entry.compressedSize;

  if (end > source.size) {
    throw new ZipError("entry out of bounds");
  }

  const chunks = slices({ source, start, end, chunkSize });

  if (method === 0) {
    yield* chunks;

    return;
  }

  const inflate = createInflateRaw();

  // Backpressure and cleanup come from pipeline: it destroys both streams on an error or an early
  // exit from the loop below.
  pipeline(Readable.from(chunks), inflate, () => {});

  try {
    yield* inflate;
  } catch (err) {
    if (isZlibError(err)) {
      throw new ZipError(`corrupt deflate data in ${name}`);
    }

    throw err;
  }
}

/**
 * @param {unknown} err
 * @returns {boolean} whether `err` came from zlib, which means bad compressed data
 */
const isZlibError = (err) =>
  err instanceof Error &&
  "code" in err &&
  typeof err.code === "string" &&
  err.code.startsWith("Z_");
