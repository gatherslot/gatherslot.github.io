import qrcode from '../vendor/qr.js';
import { h } from './dom.js';

// Cards with a QR code for a link of a poll, drawn in the browser. They measure 100 by 150 mm: nearly the shape of a phone, and the size of a standard photo print.
const W = 1080, H = 1620, SIDE = 84, INK = '#1c2430', SOFT = '#55606f', BLUE = '#2340a8', LIGHT = '#9fb0e6';
const ASK = { poll: 'Which times suit you?', dates: 'Which dates suit you?', rank: 'Which times do you prefer?', signup: 'Choose your sessions', booking: 'Book your time', cascade: 'Which times suit you?' };

/**
 * Draws one card and gives the picture and the areas that open its link. x: { label, title, ask, due, url, go, note, band, picture }.
 * `flat` is for a picture file, which cannot be pressed and therefore has no button.
 */
function paint(x, flat) {
  const canvas = h('canvas', { width: W, height: H, role: 'img', 'aria-label': x.label }), g = canvas.getContext('2d'), areas = [], width = W - 2 * SIDE;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'middle';
  const font = (weight, size) => { g.font = `${weight} ${size}px Atkinson, sans-serif`; }, wide = s => g.measureText(s).width;
  /** Words in rows. A word that is too long for a row, or a text without spaces, is split. */
  const rows = s => {
    const out = []; let row = '';
    for (const word of s.trim().split(/\s+/)) {
      if (wide(row ? `${row} ${word}` : word) <= width) { row = row ? `${row} ${word}` : word; continue; }
      if (row) out.push(row); row = '';
      for (const c of word) { if (row && wide(row + c) > width) { out.push(row); row = ''; } row += c; }
    }
    return row ? [...out, row] : out;
  };
  // A part knows its height and draws itself from y. `gap` is its share of the space after it.
  /** A text in the first of the sizes that fits in `max` rows, and cut off if none does. */
  const text = (s, sizes, { weight = 400, color = INK, max = 1, gap = 1 } = {}) => {
    let size, list; for (size of sizes) { font(weight, size); list = rows(s); if (list.length <= max && s.split(/\s+/).every(word => wide(word) <= width)) break; }
    if (list.length > max) { list = list.slice(0, max); let end = [...list[max - 1]]; while (wide(`${end.join('')}…`) > width) end.pop(); list[max - 1] = `${end.join('').replace(/[ ,]+\S{0,2}$/, '')}…`; }
    const line = size * 1.28; return { gap, h: list.length * line, draw: y => { font(weight, size); g.fillStyle = color; g.textAlign = 'center'; list.forEach((r, i) => g.fillText(r, W / 2, y + (i + .5) * line)); } };
  };
  const blocks = (l, y, s) => { g.fillStyle = LIGHT; g.fillRect(l, y, 18 * s, 16 * s); g.fillRect(l + 10 * s, y + 10 * s, 18 * s, 16 * s); g.fillStyle = BLUE; g.fillRect(l + 10 * s, y + 10 * s, 8 * s, 6 * s); };
  const name = (l, y, size) => { font(700, size); g.fillStyle = INK; g.textAlign = 'left'; g.fillText('GatherSlot', l, y); };
  // The logo of the organiser takes the place of the GatherSlot one, which then goes to the bottom, as on the pages.
  const own = x.picture, k = own ? Math.min(480 / own.width, 110 / own.height) : 0;
  const logo = own ? { gap: 1.3, h: own.height * k, draw: y => g.drawImage(own, (W - own.width * k) / 2, y, own.width * k, own.height * k) }
    : { gap: 1.3, h: 68, draw: y => { font(700, 40); const l = (W - 89 - wide('GatherSlot')) / 2; blocks(l, y, 2.6); name(l + 89, y + 34, 40); } };
  const code = { gap: 1.2, h: 0, draw: y => {
    const q = qrcode(0, 'M'); q.addData(x.url); q.make(); const n = q.getModuleCount(), s = Math.floor(code.h / n), l = Math.round((W - s * n) / 2), t = Math.round(y + (code.h - s * n) / 2); g.fillStyle = INK;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(l + c * s, t + r * s, s, s);
    areas.push([x.url, l, t, s * n, s * n]);
  } };
  const button = { gap: .9, h: 101, draw: y => { font(700, 44); const w = wide(x.go) + 106, l = (W - w) / 2; g.fillStyle = BLUE; g.beginPath(); g.roundRect(l, y, w, 101, 10); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(x.go, W / 2, y + 52); areas.push([x.url, l, y, w, 101]); } };
  let top = SIDE, bottom = H - SIDE;
  if (x.band) { g.fillStyle = BLUE; g.fillRect(0, 0, W, 84); font(700, 36); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(x.band, W / 2, 44); top = 148; }
  if (own) { font(400, 28); const a = wide('Powered by'); font(700, 28); const l = (W - a - wide('GatherSlot') - 56) / 2, y = H - 52; font(400, 28); g.fillStyle = SOFT; g.textAlign = 'left'; g.fillText('Powered by', l, y); blocks(l + a + 12, y - 15, 1.12); name(l + a + 56, y, 28); bottom = H - 112; }
  const parts = [logo, text(x.title, [76, 64, 54], { weight: 700, max: 3, gap: .7 }), text(x.ask, [44], { color: SOFT, gap: 1.3 }), code, x.due && text(x.due, [48, 40, 34], { weight: 700, color: BLUE }), !flat && button, text(x.note(flat), [32], { color: x.band ? INK : SOFT, max: 2 })].filter(Boolean);
  // The code takes the room that is left after comfortable gaps, up to a limit. What then remains widens the gaps.
  const sum = key => parts.reduce((n, p) => n + p[key], 0), gaps = sum('gap') - parts.at(-1).gap;
  code.h = Math.min(bottom - top - sum('h') - 56 * gaps, W * .62); const left = bottom - top - sum('h'), gap = Math.min(left / gaps, 84); let y = top + (left - gap * gaps) / 2;
  for (const p of parts) { p.draw(y); y += p.h + gap * p.gap; }
  return { canvas, areas };
}

/** A PDF of one page: the picture, with links on top of it. */
function pdf({ canvas, areas }) {
  const enc = new TextEncoder(), parts = [], at = [], w = 100 * 72 / 25.4, height = w * H / W, k = w / W, f = n => n.toFixed(2); let size = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; }, obj = (n, ...x) => { at[n] = size; put(`${n} 0 obj\n`); x.forEach(put); put('\nendobj\n'); };
  const jpg = bytes(canvas, 'image/jpeg', .92), body = `q ${f(w)} 0 0 ${f(height)} 0 0 cm /I Do Q`, next = 6 + areas.length;
  put('%PDF-1.4\n'); obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(w)} ${f(height)}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R /Annots [${areas.map((_, i) => `${6 + i} 0 R`).join(' ')}] >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream'); obj(5, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  areas.forEach(([url, x, y, aw, ah], i) => obj(6 + i, `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${f(x * k)} ${f(height - (y + ah) * k)} ${f((x + aw) * k)} ${f(height - y * k)}] /A << /S /URI /URI (${encodeURI(decodeURI(url)).replace(/[\\()]/g, '\\$&')}) >> >>`));
  const start = size; put(`xref\n0 ${next}\n0000000000 65535 f \n${at.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

const bytes = (canvas, ...type) => Uint8Array.from(atob(canvas.toDataURL(...type).split(',')[1]), c => c.charCodeAt(0));

/**
 * x: { poll, manage, respond, due }. Without a link for respondents, only the organiser has a card. Each card has the picture
 * for the page, and gives itself as a PDF, in which the code and the button open the link, or as a picture file.
 */
export async function cards({ poll, manage, respond, due }) {
  await Promise.all([400, 700].map(n => document.fonts.load(`${n} 30px Atkinson`, `${poll.title} a`)));
  const picture = poll.logo ? await new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = poll.logo; }) : null, title = poll.title;
  const card = x => { const c = paint({ title, picture, ...x }); return { canvas: c.canvas, pdf: () => pdf(c), png: () => new Blob([bytes(paint({ title, picture, ...x }, true).canvas)], { type: 'image/png' }) }; };
  return {
    own: card({ label: `Card for you: a code to manage “${title}”`, ask: 'Manage your poll', url: manage, go: 'Open and manage', band: poll.keyed ? 'Private: only for you' : 'For your account only', note: () => (poll.keyed ? 'Do not share. This card gives full control of the poll.' : 'Opens after you sign in to your account.') }),
    guests: respond && card({ label: `Card for respondents: a code to respond to “${title}”`, ask: ASK[poll.type], due, url: respond, go: 'Open and respond', note: flat => `Scan the code${flat ? ' to respond' : ' or press the button'}. No account needed.` }),
  };
}
