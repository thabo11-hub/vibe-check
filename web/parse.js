// Reads an Instagram data export (zip, or the loose files) in the browser. Nothing is uploaded.
const FOLLOWERS = /(^|\/)followers(_\d+)?\.(json|html)$/;
const FOLLOWING = /(^|\/)following\.(json|html)$/;
// Every entry links to the profile (JSON and HTML, old and new layouts); old JSON also has "value".
const NAME = /instagram\.com\/(?:_u\/)?([A-Za-z0-9._]+)|"value":"([A-Za-z0-9._]+)"/g;

function igNames(text, isJson) {
  if (isJson) text = JSON.stringify(JSON.parse(text)); // normalises escaped "\/" and spacing
  const out = new Set();
  for (const m of text.matchAll(NAME)) out.add((m[1] || m[2]).toLowerCase());
  return out;
}

const slice = async (f, a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer());

// Minimal zip reader: only reads the entries we want, so a big export doesn't load into memory.
// shortcut: no zip64 (exports over 4 GB); a followers-only export is tiny.
async function unzip(file, want) {
  const tailStart = Math.max(0, file.size - 65557);
  const tail = await slice(file, tailStart, file.size);
  const tv = new DataView(tail.buffer);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error("That file isn't a zip. Pick the .zip Instagram sent you.");
  const count = tv.getUint16(e + 10, true), cdSize = tv.getUint32(e + 12, true), cdOff = tv.getUint32(e + 16, true);
  if (cdOff === 0xffffffff) throw new Error('That export is too big. Request one with only "Followers and following" ticked.');
  const cd = await slice(file, cdOff, cdOff + cdSize), v = new DataView(cd.buffer), dec = new TextDecoder();
  const out = [];
  for (let n = 0, p = 0; n < count && v.getUint32(p, true) === 0x02014b50; n++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true), name = dec.decode(cd.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (!want(name)) continue;
    const lh = new DataView((await slice(file, local, local + 30)).buffer);
    const start = local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const data = await slice(file, start, start + size);
    if (method === 0) out.push({ name, text: dec.decode(data) });
    else if (method === 8) out.push({ name, text: await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() });
    else throw new Error('That zip uses a compression this page cannot read. Unzip it and pick the files instead.');
  }
  return out;
}

// files: File/Blob objects with .name. Returns { followers, following } as Sets of lowercase usernames.
async function readExport(files) {
  const followers = new Set(), following = new Set(), found = new Set();
  const want = n => FOLLOWERS.test(n) || FOLLOWING.test(n);
  for (const f of files) {
    const entries = /\.zip$/i.test(f.name) ? await unzip(f, want) : want(f.name) ? [{ name: f.name, text: await f.text() }] : [];
    for (const { name, text } of entries) {
      const isFollowers = FOLLOWERS.test(name);
      found.add(isFollowers);
      for (const u of igNames(text, name.endsWith('.json'))) (isFollowers ? followers : following).add(u);
    }
  }
  if (found.size < 2) throw new Error("Couldn't find the followers_1 and following files. Request the export with \"Followers and following\" ticked.");
  return { followers, following };
}

if (typeof module !== 'undefined') module.exports = { readExport, igNames };
