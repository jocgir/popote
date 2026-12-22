// Reading a zip in the page (src/ui/unzip.ts): plain zips and zip64 ones, as Recipe Keeper writes its exports
// (0xFFFFFFFF in place of the sizes, the real ones in an extra field). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { zipEntries, zipRead } from '../src/ui/unzip.ts';

interface File {
  name: string;
  data: Buffer;
  deflate?: boolean;
}
/** A zip of these files; zip64: sizes and offsets in zip64 extra fields, and a zip64 end record. */
function makeZip(files: File[], zip64: boolean): Blob {
  const parts: Buffer[] = [],
    central: Buffer[] = [];
  let at = 0;
  for (const f of files) {
    const body = f.deflate ? deflateRawSync(f.data) : f.data;
    const name = Buffer.from(f.name);
    const extra = zip64 ? Buffer.alloc(28) : Buffer.alloc(0);
    if (zip64) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(f.data.length), 4);
      extra.writeBigUInt64LE(BigInt(body.length), 12);
      extra.writeBigUInt64LE(BigInt(at), 20);
    }
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(f.deflate ? 8 : 0, 8);
    local.writeUInt32LE(zip64 ? 0xffffffff : body.length, 18);
    local.writeUInt32LE(zip64 ? 0xffffffff : f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(f.deflate ? 8 : 0, 10);
    cd.writeUInt32LE(zip64 ? 0xffffffff : body.length, 20);
    cd.writeUInt32LE(zip64 ? 0xffffffff : f.data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(extra.length, 30);
    cd.writeUInt32LE(zip64 ? 0xffffffff : at, 42);
    parts.push(local, name, body);
    central.push(cd, name, extra);
    at += 30 + name.length + body.length;
  }
  const dir = Buffer.concat(central),
    tail: Buffer[] = [];
  if (zip64) {
    const z = Buffer.alloc(56);
    z.writeUInt32LE(0x06064b50, 0);
    z.writeBigUInt64LE(44n, 4);
    z.writeBigUInt64LE(BigInt(files.length), 24);
    z.writeBigUInt64LE(BigInt(files.length), 32);
    z.writeBigUInt64LE(BigInt(dir.length), 40);
    z.writeBigUInt64LE(BigInt(at), 48);
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0);
    loc.writeBigUInt64LE(BigInt(at + dir.length), 8);
    loc.writeUInt32LE(1, 16);
    tail.push(z, loc);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : files.length, 8);
  end.writeUInt16LE(zip64 ? 0xffff : files.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : dir.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : at, 16);
  return new Blob([...parts, dir, ...tail, end].map(b => new Uint8Array(b)));
}

const PAGE = Buffer.from('<html>' + 'Tarte au sucre inventée. '.repeat(200) + '</html>');
const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
const FILES: File[] = [
  { name: 'recipes.html', data: PAGE, deflate: true },
  { name: 'images/a_0.jpg', data: PHOTO },
  { name: 'images/', data: Buffer.alloc(0) },
];

for (const zip64 of [false, true])
  test(`a ${zip64 ? 'zip64' : 'plain'} zip: its files, deflated or stored, nothing past their end`, async () => {
    const zip = makeZip(FILES, zip64);
    const entries = await zipEntries(zip);
    assert.deepEqual([...entries.keys()], ['recipes.html', 'images/a_0.jpg'], 'folders left out');
    assert.equal(await (await zipRead(zip, entries.get('recipes.html')!)).text(), PAGE.toString());
    assert.deepEqual(Buffer.from(await (await zipRead(zip, entries.get('images/a_0.jpg')!)).arrayBuffer()), PHOTO);
  });

test('not a zip', async () => {
  await assert.rejects(zipEntries(new Blob(['<html>not a zip</html>'])));
});
