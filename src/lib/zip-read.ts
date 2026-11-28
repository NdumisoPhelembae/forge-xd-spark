// Minimal zip reader for the browser: lists entries and inflates them with
// DecompressionStream. Enough for the zip file Search Console exports.

export type ZipEntry = { name: string; read: () => Promise<string> };

function u16(view: DataView, at: number) {
  return view.getUint16(at, true);
}
function u32(view: DataView, at: number) {
  return view.getUint32(at, true);
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function readZip(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Find the end of central directory record, searching backwards.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (u32(view, i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Not a valid zip file.");
  const count = u16(view, end + 10);
  let at = u32(view, end + 16);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n += 1) {
    if (u32(view, at) !== 0x02014b50) break;
    const method = u16(view, at + 10);
    const compressedSize = u32(view, at + 20);
    const nameLength = u16(view, at + 28);
    const extraLength = u16(view, at + 30);
    const commentLength = u16(view, at + 32);
    const localOffset = u32(view, at + 42);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({
      name,
      read: async () => {
        const localName = u16(view, localOffset + 26);
        const localExtra = u16(view, localOffset + 28);
        const start = localOffset + 30 + localName + localExtra;
        const raw = bytes.subarray(start, start + compressedSize);
        if (method === 0) return decoder.decode(raw);
        if (method === 8) return decoder.decode(await inflateRaw(raw));
        throw new Error("Unsupported zip compression.");
      },
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
