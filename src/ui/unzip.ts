// Reading a zip file in the page (a Recipe Keeper export), with the browser's own DecompressionStream: the files
// listed in its central directory, stored or deflated. Zip64 too: Recipe Keeper writes its exports that way, with
// 0xFFFFFFFF in place of the sizes and the real ones in an extra field. No encryption.

export interface ZipEntry {
  name: string;
  method: number;
  size: number;
  offset: number;
}

const u16 = (v: DataView, at: number): number => v.getUint16(at, true);
const u32 = (v: DataView, at: number): number => v.getUint32(at, true);

const MAX32 = 0xffffffff;
const u64 = (v: DataView, at: number): number => u32(v, at) + u32(v, at + 4) * 2 ** 32;

/** The files of a zip, by name (folders left out). Throws when it is not a zip. */
export async function zipEntries(file: Blob): Promise<Map<string, ZipEntry>> {
  // The end of central directory record: in the last 22 bytes, or before a comment of up to 64 KB.
  const skip = Math.max(0, file.size - 65557);
  const tail = new DataView(await file.slice(skip).arrayBuffer());
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--)
    if (u32(tail, i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Error('not a zip');
  let count = u16(tail, end + 10),
    size = u32(tail, end + 12),
    start = u32(tail, end + 16);
  // Zip64: a locator just before that record points to the zip64 end record, which has the real values.
  if ((count === 0xffff || size === MAX32 || start === MAX32) && end >= 20 && u32(tail, end - 20) === 0x07064b50) {
    const at = u64(tail, end - 20 + 8);
    const z = new DataView(await file.slice(at, at + 56).arrayBuffer());
    if (u32(z, 0) !== 0x06064b50) throw new Error('not a zip');
    count = u64(z, 32);
    size = u64(z, 40);
    start = u64(z, 48);
  }
  const dir = new DataView(await file.slice(start, start + size).arrayBuffer());
  const names = new TextDecoder();
  const out = new Map<string, ZipEntry>();
  for (let i = 0, at = 0; i < count && at + 46 <= dir.byteLength; i++) {
    if (u32(dir, at) !== 0x02014b50) throw new Error('not a zip');
    const nameLen = u16(dir, at + 28),
      extraLen = u16(dir, at + 30),
      commentLen = u16(dir, at + 32);
    const name = names.decode(new Uint8Array(dir.buffer, dir.byteOffset + at + 46, nameLen)).replace(/\\/g, '/');
    let full = u32(dir, at + 24),
      packed = u32(dir, at + 20),
      offset = u32(dir, at + 42);
    // Zip64 extra field (id 1): the values written as 0xFFFFFFFF, in this order, 8 bytes each.
    for (let x = at + 46 + nameLen, stop = x + extraLen; x + 4 <= stop; ) {
      const id = u16(dir, x),
        len = u16(dir, x + 2);
      if (id === 1) {
        let y = x + 4;
        if (full === MAX32) {
          full = u64(dir, y);
          y += 8;
        }
        if (packed === MAX32) {
          packed = u64(dir, y);
          y += 8;
        }
        if (offset === MAX32) offset = u64(dir, y);
      }
      x += 4 + len;
    }
    if (!name.endsWith('/')) out.set(name, { name, method: u16(dir, at + 10), size: packed, offset });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** A file's content, as bytes. */
export async function zipRead(file: Blob, e: ZipEntry): Promise<Blob> {
  const head = new DataView(await file.slice(e.offset, e.offset + 30).arrayBuffer());
  if (u32(head, 0) !== 0x04034b50) throw new Error('not a zip');
  const from = e.offset + 30 + u16(head, 26) + u16(head, 28);
  const data = file.slice(from, from + e.size);
  if (e.method === 0) return data;
  if (e.method !== 8) throw new Error('unsupported compression');
  return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
}
