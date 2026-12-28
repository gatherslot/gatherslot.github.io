/** Reads the first sheet of an Excel file (.xlsx) or a text file with commas, semicolons or tabs, as rows of text. */
export async function readRows(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (data[0] === 0x50 && data[1] === 0x4b) return readXlsx(data);
  if (data[0] === 0xd0 && data[1] === 0xcf) throw Error('This is an old Excel file (.xls). Save it as .xlsx or .csv first.');
  if (/\.xlsx?$/i.test(file.name)) throw Error('This file could not be read. Save it as .xlsx or .csv and try again.');
  let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { text = new TextDecoder(data[0] === 0xff ? 'utf-16le' : 'windows-1252').decode(data); }
  return parse(text);
}
/** Splits copied cells or a text file into rows. Cells between quotation marks can hold separators and line breaks. */
export function parse(text, sep) {
  text = text.replace(/^\ufeff/, ''); const m = /^sep=(.)\r?\n/i.exec(text); if (m) { sep = m[1]; text = text.slice(m[0].length); }
  const first = text.split(/\r?\n/, 1)[0]; sep ??= ['\t', ';', ','].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true; else if (c === sep) { rows.at(-1).push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; rows.at(-1).push(cell); rows.push([]); cell = ''; } else cell += c; }
  rows.at(-1).push(cell); return clean(rows);
}
const clean = rows => rows.map(r => Array.from(r, x => String(x ?? '').trim())).filter(r => r.some(Boolean));
async function readXlsx(d) {
  const v = new DataView(d.buffer), files = new Map(); let e = d.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw Error('This file could not be read.');
  for (let i = 0, p = v.getUint32(e + 16, true); i < v.getUint16(e + 10, true); i++) { const n = v.getUint16(p + 28, true); files.set(new TextDecoder().decode(d.subarray(p + 46, p + 46 + n)), { how: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) }); p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  const open = async name => { const f = files.get(name); if (!f) return null; const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = d.subarray(from, from + f.size), text = f.how ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(raw); return new DOMParser().parseFromString(text, 'application/xml'); };
  const all = (x, t) => [...x.getElementsByTagNameNS('*', t)], text = x => all(x, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const book = await open('xl/workbook.xml'), rel = await open('xl/_rels/workbook.xml.rels'), one = book && all(book, 'sheet')[0], link = one && rel && all(rel, 'Relationship').find(r => r.getAttribute('Id') === one.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'))?.getAttribute('Target');
  const sheet = await open(link ? (link[0] === '/' ? link.slice(1) : `xl/${link}`) : 'xl/worksheets/sheet1.xml'); if (!sheet) throw Error('This file has no sheet that can be read.');
  const words = await open('xl/sharedStrings.xml'), shared = words ? all(words, 'si').map(text) : [];
  return clean(all(sheet, 'row').map(r => { const out = []; for (const c of all(r, 'c')) { const ref = /^[A-Z]+/.exec(c.getAttribute('r') ?? ''), col = ref ? [...ref[0]].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1 : out.length, t = c.getAttribute('t'), val = all(c, 'v')[0]?.textContent ?? ''; out[col] = t === 's' ? shared[+val] : t === 'inlineStr' ? text(c) : val; } return out; }));
}
