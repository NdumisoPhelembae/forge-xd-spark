// Minimal zip reader for the browser: lists entries and inflates them with
// DecompressionStream. Handles ZIP64 records and zips with data in front of
// them, which some export services produce.

export type ZipEntry = { name: string; read: () => Promise<string> };

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const MAX32 = 0xffffffff;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function isZip(bytes: Uint8Array): boolean {
  if (bytes.length < 22) return false;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return true;
  }
  // Some zips start with other data; look for the end record instead.
  return findEnd(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)) >= 0;
}

function findEnd(view: DataView): number {
  for (let i = view.byteLength - 22; i >= Math.max(0, view.byteLength - 65557); i -= 1) {
    if (view.getUint32(i, true) === END) return i;
  }
  return -1;
}

function u64(view: DataView, at: number): number {
  return Number(view.getBigUint64(at, true));
}

export function readZip(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);

  const end = findEnd(view);
  if (end < 0) throw new Error("Not a valid zip file.");
  let count = u16(end + 10);
  let cdSize = u32(end + 12);
  let cdOffset = u32(end + 16);
  let cdEnd = end;

  // ZIP64: the real values live in the ZIP64 end record.
  const locator = end - 20;
  if (locator >= 0 && u32(locator) === LOCATOR64) {
    const at64 = u64(view, locator + 8);
    const record =
      at64 < bytes.length && u32(at64) === END64 ? at64 : findBackwards(END64, locator);
    if (record >= 0) {
      count = u64(view, record + 32);
      cdSize = u64(view, record + 40);
      cdOffset = u64(view, record + 48);
      cdEnd = record;
    }
  }

  // Offsets are relative to the start of the zip; correct for data in front.
  const shift = cdEnd - cdSize - cdOffset;
  let at = cdOffset + (shift > 0 ? shift : 0);
  if (at < 0 || at >= bytes.length || u32(at) !== CENTRAL) {
    at = findForwards(CENTRAL, 0, cdEnd);
  }
  const base = shift > 0 ? shift : 0;

  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count && at >= 0 && at + 46 <= bytes.length; n += 1) {
    if (u32(at) !== CENTRAL) break;
    const method = u16(at + 10);
    let compressedSize = u32(at + 20);
    const uncompressedSize = u32(at + 24);
    const nameLength = u16(at + 28);
    const extraLength = u16(at + 30);
    const commentLength = u16(at + 32);
    let localOffset = u32(at + 42);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));

    // ZIP64 extra field: values that are 0xFFFFFFFF above appear here in order.
    let extra = at + 46 + nameLength;
    const extraEnd = extra + extraLength;
    while (extra + 4 <= extraEnd) {
      const id = u16(extra);
      const size = u16(extra + 2);
      if (id === 0x0001) {
        let p = extra + 4;
        if (uncompressedSize === MAX32) p += 8;
        if (compressedSize === MAX32) {
          compressedSize = u64(view, p);
          p += 8;
        }
        if (localOffset === MAX32) localOffset = u64(view, p);
      }
      extra += 4 + size;
    }

    const local = localOffset + base;
    entries.push({
      name,
      read: async () => {
        if (u32(local) !== LOCAL) throw new Error("Damaged zip entry.");
        const start = local + 30 + u16(local + 26) + u16(local + 28);
        const raw = bytes.subarray(start, start + compressedSize);
        if (method === 0) return decoder.decode(raw);
        if (method === 8) return decoder.decode(await inflateRaw(raw));
        throw new Error("Unsupported zip compression.");
      },
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;

  function findBackwards(signature: number, from: number): number {
    for (let i = from; i >= 0; i -= 1) if (u32(i) === signature) return i;
    return -1;
  }
  function findForwards(signature: number, from: number, to: number): number {
    for (let i = from; i + 4 <= to; i += 1) if (u32(i) === signature) return i;
    return -1;
  }
}
