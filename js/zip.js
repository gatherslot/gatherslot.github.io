const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = data => { let c = ~0; for (const b of data) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
const bytes = (...fields) => { const out = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0))); let at = 0; for (const [size, v] of fields) { if (size === 2) out.setUint16(at, v, true); else out.setUint32(at, v, true); at += size; } return new Uint8Array(out.buffer); };

/** Puts files, given as [name, contents], in one zip file. They are not made smaller, because Excel files already are. */
export function zip(files, now = new Date()) {
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
  const parts = [], list = []; let at = 0;
  for (const [title, data] of files) {
    const name = new TextEncoder().encode(title), sum = crc(data), size = data.length;
    // 0x800 says that names are in UTF-8.
    const about = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, sum], [4, size], [4, size], [2, name.length], [2, 0]];
    const head = bytes([4, 0x04034b50], ...about);
    list.push(bytes([4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), name);
    parts.push(head, name, data); at += head.length + name.length + size;
  }
  const size = list.reduce((n, x) => n + x.length, 0);
  return new Blob([...parts, ...list, bytes([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])], { type: 'application/zip' });
}
