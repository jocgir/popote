// Reading a zip file in the page (a Recipe Keeper export), with the browser's own DecompressionStream: the files
// listed in its central directory, stored or deflated. Enough for an app's export; no zip64, no encryption.

export interface ZipEntry { name: string; method: number; size: number; offset: number }

const u16 = (v: DataView, at: number): number => v.getUint16(at, true);
const u32 = (v: DataView, at: number): number => v.getUint32(at, true);

/** The files of a zip, by name (folders left out). Throws when it is not a zip. */
export async function zipEntries(file: Blob): Promise<Map<string, ZipEntry>> {
  // The end of central directory record: in the last 22 bytes, or before a comment of up to 64 KB.
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip');
  const count = u16(tail, end + 10), size = u32(tail, end + 12), start = u32(tail, end + 16);
  const dir = new DataView(await file.slice(start, start + size).arrayBuffer());
  const names = new TextDecoder();
  const out = new Map<string, ZipEntry>();
  for (let i = 0, at = 0; i < count && at + 46 <= dir.byteLength; i++) {
    if (u32(dir, at) !== 0x02014b50) throw new Error('not a zip');
    const nameLen = u16(dir, at + 28), extraLen = u16(dir, at + 30), commentLen = u16(dir, at + 32);
    const name = names.decode(new Uint8Array(dir.buffer, dir.byteOffset + at + 46, nameLen)).replace(/\\/g, '/');
    if (!name.endsWith('/')) out.set(name, { name, method: u16(dir, at + 10), size: u32(dir, at + 20), offset: u32(dir, at + 42) });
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
