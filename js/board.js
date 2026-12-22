import { h } from './dom.js';
import { ANSWERS, fmtClock, fmtTime, groupByDay } from './slots.js';

const SHAPES = { y: 'M4 13l6 6L20 6', m: 'M3 14c3-6 6-6 9-2s6 4 9-2', n: 'M5 5l14 14M19 5L5 19' };
/** Tick, wave or cross, so that an answer never depends on colour alone. */
export function icon(answer) {
  const box = h('i.icon', { 'aria-hidden': 'true' });
  if (SHAPES[answer]) box.innerHTML = `<svg viewBox="0 0 24 24"><path d="${SHAPES[answer]}"/></svg>`;
  return box;
}

/**
 * The answer board: one row per day and one equal tile per time. Tiles turn green, yellow
 * or red, each with its own icon and word. In a poll, people pick an answer and then tap or drag across tiles; for sign-up sheets and bookings a tap takes the place.
 */
export function board(poll, answers, { tz, left = () => null, readonly = false, isNew = () => false }) {
  const isPoll = poll.type === 'poll', rows = h('div.rows'), tiles = new Map();
  let brush = 'y', painting = null, byPointer = false;

  const full = s => left(s) === 0 && answers[s.id] !== 'y';
  const word = s => {
    const a = answers[s.id], free = left(s);
    if (isPoll) return ANSWERS[a] ?? (isNew(s) ? 'New time' : readonly ? 'No answer' : '');
    return a === 'y' ? 'Yours' : full(s) ? 'Full' : readonly ? '' : s.places > 1 ? `${free} left` : 'Free';
  };
  function refresh(s) {
    const { el, label, mark } = tiles.get(s.id), a = answers[s.id];
    el.dataset.a = a ?? (full(s) ? 'full' : '');
    el.disabled = readonly || full(s);
    label.textContent = word(s);
    mark.replaceChildren(...icon(a).childNodes);
    el.setAttribute('aria-label', `${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}: ${word(s) || 'not answered'}`);
    if (!readonly) el.setAttribute('aria-pressed', String(!!a));
  }
  const set = (s, a) => { if (a) answers[s.id] = a; else delete answers[s.id]; refresh(s); };
  function tap(s) {
    const value = answers[s.id] === (isPoll ? brush : 'y') ? undefined : isPoll ? brush : 'y';
    if (value && poll.type === 'booking') for (const x of poll.slots) if (answers[x.id]) set(x, undefined);
    set(s, value);
    return value;
  }

  function tile(s) {
    const label = h('span.word'), mark = icon();
    const el = h('button.tile', {
      type: 'button', 'data-id': s.id, title: s.label || null,
      onpointerdown: e => {
        // A mouse can paint several tiles in one stroke. Touch keeps scrolling and uses the click below.
        if (e.pointerType !== 'mouse' || e.button) return;
        byPointer = true;
        const value = tap(s);
        if (isPoll) { painting = { value }; addEventListener('pointerup', () => { painting = null; }, { once: true }); }
      },
      onpointerenter: () => { if (painting) set(s, painting.value); },
      onclick: () => { if (byPointer) byPointer = false; else tap(s); },
      ondragstart: e => e.preventDefault(),
    }, h('span.time', s.allDay ? h('b', 'All day') : [h('b', fmtClock(s.start, tz)), ' ', h('small', `to ${fmtClock(s.end, tz)}`)]), s.label && h('span.label', s.label), label, mark);
    tiles.set(s.id, { el, label, mark });
    refresh(s);
    return el;
  }

  function draw() {
    tiles.clear();
    rows.replaceChildren(...groupByDay(poll.slots, tz).map(d => {
      const zone = d.slots[0].allDay ? 'UTC' : tz, part = o => new Intl.DateTimeFormat('en-GB', { timeZone: zone, ...o }).format(d.slots[0].start);
      const date = [h('b', part({ day: 'numeric' })), h('span', part({ weekday: 'long' })), h('span', part({ month: 'long', year: 'numeric' }))];
      return h('section.row', { 'aria-label': d.label }, h('div.day', h('h3.date', date),
        isPoll && !readonly && h('button.link.whole', { type: 'button', 'aria-label': `Mark all of ${d.label}`, onclick: () => d.slots.forEach(s => set(s, brush)) }, 'Mark whole day')), h('div.tiles', d.slots.map(tile)));
    }));
  }

  const brushes = isPoll && !readonly && h('div.brushes', h('div.seg', { role: 'group', 'aria-label': 'Answer to give' },
    Object.entries(ANSWERS).map(([k, t]) => h('button.brush', { type: 'button', 'data-a': k, 'aria-pressed': String(k === brush), onclick: e => {
      brush = k;
      for (const b of e.currentTarget.parentElement.querySelectorAll('.brush')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    } }, icon(k), t))),
    h('button.link', { type: 'button', onclick: () => poll.slots.forEach(s => { if (!answers[s.id]) set(s, 'n'); }) }, 'Mark the rest as no'));
  draw();
  const el = h(poll.slots.some(s => s.label) ? 'div.board.tall' : 'div.board', brushes && h('p.lead', 'Pick an answer, then tap the times it applies to.'), brushes, rows);
  return { el, draw, setZone(zone) { tz = zone; draw(); } };
}
