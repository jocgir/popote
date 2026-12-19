// Reading a zip in the page (src/ui/unzip.ts), on zips made here: stored and deflated files, in a folder, with a comment.
// Node has the same Blob and DecompressionStream as the browser. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, crc32 } from 'node:zlib';
import { zipEntries, zipRead } from '../src/ui/unzip.ts';

/** A small zip writer: each file stored (method 0) or deflated (8). */
function zip(files: { name: string; data: Buffer; deflate?: boolean }[], comment = ''): Blob {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name), body = f.deflate ? deflateRawSync(f.data) : f.data, crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(f.deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(f.deflate ? 8 : 0, 10);
    dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(body.length, 20); dir.writeUInt32LE(f.data.length, 24); dir.writeUInt16LE(name.length, 28); dir.writeUInt32LE(offset, 42);
    locals.push(local, name, body); central.push(dir, name);
    offset += 30 + name.length + body.length;
  }
  const dirBytes = Buffer.concat(central), note = Buffer.from(comment), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dirBytes.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(note.length, 20);
  return new Blob([...locals, dirBytes, end, note].map(b => new Uint8Array(b)));
}

test('files are listed and read, stored or deflated, folders left out', async () => {
  const html = Buffer.from('<div class="recipe-details"><h2 itemprop="name">Crêpes</h2></div>'.repeat(50));
  const photo = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  const file = zip([{ name: 'export/', data: Buffer.alloc(0) }, { name: 'export/recipes.html', data: html, deflate: true }, { name: 'export/images/a_0.jpg', data: photo }], 'Recipe Keeper');
  const entries = await zipEntries(file);
  assert.deepEqual([...entries.keys()], ['export/recipes.html', 'export/images/a_0.jpg']);
  assert.equal(await (await zipRead(file, entries.get('export/recipes.html')!)).text(), html.toString());
  assert.deepEqual(Buffer.from(await (await zipRead(file, entries.get('export/images/a_0.jpg')!)).arrayBuffer()), photo);
});

test('a file that is not a zip is refused', async () => {
  await assert.rejects(zipEntries(new Blob(['<html>not a zip</html>'])), /not a zip/);
  await assert.rejects(zipEntries(new Blob([])), /not a zip/);
});
