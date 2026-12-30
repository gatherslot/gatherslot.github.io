import qrcode from '../vendor/qr.js';
import { h } from './dom.js';

// Cards with QR codes for the links of a poll. Each is drawn in the browser and saved as a PDF in which the codes and links can be pressed.
const W = 1200, H = 1703, INK = '#1c2430', SOFT = '#55606f', BLUE = '#2340a8', LIGHT = '#9fb0e6', RED = '#a3201a';
const ASK = { poll: 'Which times suit you?', dates: 'Which dates suit you?', rank: 'Which times do you prefer?', signup: 'Choose your sessions', booking: 'Book your time', cascade: 'Which times suit you?' };

/** Draws one card. Gives the picture and the areas that open a link. */
function paint(label, draw) {
  const canvas = h('canvas', { width: W, height: H, role: 'img', 'aria-label': label }), g = canvas.getContext('2d'), areas = [];
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'top';
  const font = (weight, size) => { g.font = `${weight} ${size}px Atkinson, sans-serif`; };
  /** Words in rows of at most `width`. A word that is too long for a row, or a text without spaces, is split. */
  const rows = (s, width) => {
    const out = []; let row = '';
    for (const word of s.trim().split(/\s+/)) {
      if (g.measureText(row ? `${row} ${word}` : word).width <= width) { row = row ? `${row} ${word}` : word; continue; }
      if (row) out.push(row); row = '';
      for (const c of word) { if (row && g.measureText(row + c).width > width) { out.push(row); row = ''; } row += c; }
    }
    return row ? [...out, row] : out;
  };
  /** Writes a text and gives the height below it. With several sizes, the first one that fits in `max` rows counts. */
  const text = (s, x, y, sizes, { weight = 400, color = INK, width = W - 160, max = 9, center } = {}) => {
    let size, list; for (size of [sizes].flat()) { font(weight, size); list = rows(s, width); if (list.length <= max) break; }
    if (list.length > max) list = [...list.slice(0, max - 1), `${list[max - 1].slice(0, -2).trimEnd()}…`];
    g.fillStyle = color; g.textAlign = center ? 'center' : 'left';
    list.forEach((r, i) => g.fillText(r, x, y + i * size * 1.3)); return y + list.length * size * 1.3;
  };
  const code = (url, x, y, size) => {
    const q = qrcode(0, 'M'); q.addData(url); q.make(); const n = q.getModuleCount(), s = Math.floor(size / n), o = Math.floor((size - s * n) / 2); g.fillStyle = INK;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(x + o + c * s, y + o + r * s, s, s);
    areas.push([url, x, y, size, size]);
  };
  const link = (s, url, x, y, size, center) => { font(600, size); g.fillStyle = BLUE; g.textAlign = center ? 'center' : 'left'; g.fillText(s, x, y); const w = g.measureText(s).width, l = center ? x - w / 2 : x; g.fillRect(l, y + size * 1.02, w, 3); areas.push([url, l, y - 6, w, size * 1.4]); };
  const blocks = (x, y, s) => { g.fillStyle = LIGHT; g.fillRect(x + 2 * s, y + 3 * s, 18 * s, 16 * s); g.fillRect(x + 12 * s, y + 13 * s, 18 * s, 16 * s); g.fillStyle = BLUE; g.fillRect(x + 12 * s, y + 13 * s, 8 * s, 6 * s); };
  /** The logo of the organiser takes the place of the GatherSlot one, which then goes to the bottom, as on the pages. */
  const logo = own => {
    if (!own) { blocks(74, 70, 2.6); text('GatherSlot', 173, 86, 39, { weight: 700 }); return; }
    const k = Math.min(480 / own.width, 110 / own.height); g.drawImage(own, 80, 70, own.width * k, own.height * k);
    font(400, 28); const a = g.measureText('Powered by').width; font(700, 28); const x = (W - a - 58 - g.measureText('GatherSlot').width) / 2;
    text('Powered by', x, 1640, 28, { color: SOFT }); blocks(x + a + 10, 1636, 1.15); text('GatherSlot', x + a + 58, 1640, 28, { weight: 700 });
  };
  const box = (y, height, color) => { g.strokeStyle = '#8a93a0'; g.lineWidth = 3; g.strokeRect(80, y, W - 160, height); g.fillStyle = color; g.fillRect(80, y, 14, height); };
  draw({ text, code, link, logo, box }); return { canvas, areas };
}

const own = ({ poll, kind, manage, respond, due }, picture) => paint(`Card for you: codes to manage${respond ? ' and to respond to' : ''} “${poll.title}”`, d => {
  d.logo(picture);
  let y = d.text(poll.title, 80, 212, [64, 52, 42], { weight: 700, max: 3 }); y = d.text(kind, 80, y + 8, 32, { color: SOFT }) + 36;
  d.box(y, 480, BLUE); d.code(manage, 130, y + 40, 400);
  let t = d.text('Manage the poll', 570, y + 44, 44, { weight: 700 }); t = d.text(poll.keyed ? 'Private. Only for you.' : 'For your account only.', 570, t + 8, 32, { weight: 700, color: poll.keyed ? RED : INK });
  d.text(poll.keyed ? 'Anyone with this link can see all answers and can edit or delete the poll.' : 'The link opens after you sign in with the account that holds the poll.', 570, t + 12, 30, { width: 500 }); d.link('Open the poll to manage it', manage, 570, y + 390, 34);
  y += 520;
  if (respond) {
    d.box(y, 480, LIGHT); d.code(respond, 130, y + 40, 400);
    t = d.text('Respond to the poll', 570, y + 44, 44, { weight: 700 }); t = d.text('For respondents. They do not need an account.', 570, t + 8, 30, { width: 500 });
    if (due) d.text(due, 570, t + 12, 32, { weight: 700, width: 500, max: 3 }); d.link('Open the poll to respond', respond, 570, y + 390, 34); y += 520;
  }
  if (poll.keyed) d.text(`Do not share this card.${respond ? ' Respondents have a card of their own.' : ''}`, 80, y, 32, { weight: 700 });
});
const guests = ({ poll, respond, due }, picture) => paint(`Card for respondents: a code to respond to “${poll.title}”`, d => {
  d.logo(picture);
  const mid = { center: true }; let y = d.text(poll.title, W / 2, 230, [72, 58, 46], { ...mid, weight: 700, max: 3 });
  if (poll.organiser) y = d.text(`Organised by ${poll.organiser}`, W / 2, y + 8, 34, { ...mid, color: SOFT, max: 2 });
  y = d.text(ASK[poll.type], W / 2, y + 16, 42, mid) + 24;
  const size = Math.min(720, 1380 - y); d.code(respond, (W - size) / 2, y, size); y += size + 24;
  y = d.text('Scan the code to respond', W / 2, y, 44, { ...mid, weight: 700 }); if (due) y = d.text(due, W / 2, y + 4, 38, { ...mid, weight: 700, color: BLUE, max: 1 });
  d.link('Open the poll to respond', respond, W / 2, y + 12, 34, true); d.text('No account needed', W / 2, y + 70, 30, { ...mid, color: SOFT });
});

/** A PDF of one page: the picture, with links on top of it. */
export function pdf({ canvas, areas }) {
  const enc = new TextEncoder(), parts = [], at = [], w = 419.53, height = 595.28, k = w / W, f = n => n.toFixed(2); let size = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; }, obj = (n, ...x) => { at[n] = size; put(`${n} 0 obj\n`); x.forEach(put); put('\nendobj\n'); };
  const jpg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', .92).split(',')[1]), c => c.charCodeAt(0)), body = `q ${w} 0 0 ${height} 0 0 cm /I Do Q`, next = 6 + areas.length;
  put('%PDF-1.4\n'); obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${height}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R /Annots [${areas.map((_, i) => `${6 + i} 0 R`).join(' ')}] >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream'); obj(5, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  areas.forEach(([url, x, y, aw, ah], i) => obj(6 + i, `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${f(x * k)} ${f(height - (y + ah) * k)} ${f((x + aw) * k)} ${f(height - y * k)}] /A << /S /URI /URI (${encodeURI(decodeURI(url)).replace(/[\\()]/g, '\\$&')}) >> >>`));
  const start = size; put(`xref\n0 ${next}\n0000000000 65535 f \n${at.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

/** x: { poll, kind, manage, respond, due }. Without a link for respondents, only the organiser's card is drawn. */
export async function cards(x) {
  await Promise.all([400, 600, 700].map(n => document.fonts.load(`${n} 30px Atkinson`, `${x.poll.title} ${x.poll.organiser} a`)));
  const picture = x.poll.logo ? await new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = x.poll.logo; }) : null;
  return { own: own(x, picture), guests: x.respond ? guests(x, picture) : null };
}
