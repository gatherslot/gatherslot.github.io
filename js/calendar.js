import { h } from './dom.js';
import { DAY, fmtClock, fmtTime, newId, shiftDays, slotKey, toWall, weekLayout } from './slots.js';

const HOUR_PX = 44, STEP = 15;
// Slots are in wall time (see slots.js), so a day is a number: its midnight.
const midnight = ms => Math.floor(ms / DAY) * DAY;
const monday = ms => midnight(ms) - ((new Date(ms).getUTCDay() + 6) % 7) * DAY;
const at = (day, min) => day + min * 60000;
const minutes = ms => (ms - midnight(ms)) / 60000;
const name = (day, o) => new Date(day).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
const pad = n => String(n).padStart(2, '0');

/** Week calendar. Drag on empty space to paint a slot, drag a slot to move it, drag its lower edge to resize it. */
export function calendar(slots, getZone, onchange) {
  const tz = 'UTC', now = () => toWall(Date.now(), getZone());
  let week = monday(slots.length ? Math.min(...slots.map(s => s.start)) : now()), pointer = 'mouse';
  let duration = 60;
  const root = h('div.cal');
  const scroller = h('div.cal-scroll', { tabindex: 0, 'aria-label': 'Week calendar' });

  const has = s => slots.some(x => x !== s && slotKey(x) === slotKey(s));
  const commit = () => { draw(); onchange(); };
  const add = s => { if (!has(s)) slots.push({ id: newId(), ...s }); };
  const remove = s => { slots.splice(slots.indexOf(s), 1); commit(); };

  function copyWeek() {
    const here = slots.filter(s => s.start >= week && s.start < week + 7 * DAY);
    for (const s of here) { const { id, ...copy } = shiftDays(s, 7); add(copy); }
    week += 7 * DAY; commit();
  }

  const days = () => Array.from({ length: 7 }, (_, i) => week + i * DAY);
  const snap = (col, y) => Math.max(0, Math.min(1440, Math.round((y - col.getBoundingClientRect().top) / HOUR_PX * 60 / STEP) * STEP));
  const place = (el, a, b) => { el.style.top = `${a / 60 * HOUR_PX}px`; el.style.height = `${Math.max(14, (b - a) / 60 * HOUR_PX - 2)}px`; };

  function paint(e, col, day) {
    if (e.target !== col || e.button) return;
    pointer = e.pointerType;
    if (pointer !== 'mouse') return; // Touch scrolls the calendar; a tap is handled by click.
    e.preventDefault();
    const a = Math.min(1440 - STEP, Math.floor((e.clientY - col.getBoundingClientRect().top) / HOUR_PX * 60 / STEP) * STEP);
    let b = null;
    const ghost = h('div.block.ghost'); place(ghost, a, a + duration); col.append(ghost);
    const move = ev => { const m = snap(col, ev.clientY); if (b !== null || Math.abs(m - a) >= STEP) { b = m; place(ghost, Math.min(a, m), Math.max(a, m)); } };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      ghost.remove();
      const [s, t] = b === null || b === a ? [a, a + duration] : [Math.min(a, b), Math.max(a, b)];
      add({ start: at(day, s), end: at(day, t) }); commit();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }

  function grab(e, s, el) {
    if (e.button || e.target.closest('button')) return;
    e.preventDefault(); el.focus({ preventScroll: true });
    const cols = [...scroller.querySelectorAll('.cal-col')];
    const resize = e.target.classList.contains('grip');
    const from = minutes(s.start), len = Math.round((s.end - s.start) / 60000);
    const y0 = e.clientY; let start = from, length = len, col = el.parentElement;
    const move = ev => {
      const delta = Math.round((ev.clientY - y0) / HOUR_PX * 60 / STEP) * STEP;
      if (resize) length = Math.max(STEP, Math.min(1440 - from, len + delta));
      else {
        start = Math.max(0, Math.min(1440 - STEP, from + delta));
        const over = cols.find(c => { const r = c.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; });
        if (over && over !== col) { col = over; col.append(el); }
      }
      place(el, start, start + length);
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      const day = days()[cols.indexOf(col)];
      const next = { start: at(day, start), end: at(day, start + length) };
      if (next.start !== s.start || next.end !== s.end) { if (!has({ ...s, ...next })) Object.assign(s, next); commit(); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  function keys(e, s) {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return remove(s); }
    const step = { ArrowUp: -STEP, ArrowDown: STEP }[e.key], day = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step && !day) return;
    e.preventDefault();
    const next = day ? shiftDays(s, day) : { ...s, start: s.start + step * 60000, end: s.end + step * 60000 };
    if (has(next)) return;
    Object.assign(s, next); week = monday(s.start); commit();
    root.querySelector(`[data-id="${s.id}"]`)?.focus();
  }

  function block({ slot: s, lane, lanes }) {
    const a = minutes(s.start);
    const el = h('div.block', {
      'data-id': s.id, tabindex: 0, role: 'group',
      'aria-label': `${fmtTime(s, tz)}. Arrow keys move, Delete removes.`,
      onpointerdown: e => grab(e, s, el), onkeydown: e => keys(e, s), onclick: e => e.stopPropagation(),
    }, h('span', fmtClock(s.start, tz), '–', fmtClock(s.end, tz)),
    h('button.x', { type: 'button', 'aria-label': `Remove ${fmtTime(s, tz)}`, onclick: () => remove(s) }, '×'), h('i.grip'));
    place(el, a, Math.min(1440, a + (s.end - s.start) / 60000));
    // Times that overlap sit side by side.
    el.style.left = `calc(${(lane / lanes) * 100}% + 2px)`; el.style.width = `calc(${100 / lanes}% - 4px)`;
    return el;
  }

  function draw() {
    const top = scroller.scrollTop, side = scroller.scrollLeft, ds = days(), today = midnight(now());
    const layout = new Map(weekLayout(slots, tz).weeks.flat().map(d => [d.date, d.timed])), here = ds.flatMap(d => layout.get(d) ?? []);
    // All days get wider together when times overlap, so that they stay equal.
    scroller.style.setProperty('--day', `${Math.max(92, 66 * Math.max(1, ...here.map(t => t.lanes)))}px`);
    const label = `${name(ds[0], { day: 'numeric', month: 'short' })} to ${name(ds[6], { day: 'numeric', month: 'short', year: 'numeric' })}`;
    const go = n => () => { week = n ? week + n * DAY : monday(now()); draw(); };
    scroller.replaceChildren(
      h('div.cal-head', h('span'), ds.map(d => h(d === today ? 'span.today' : 'span',
        name(d, { weekday: 'short' }), h('b', name(d, { day: 'numeric' }))))),
      h('div.cal-all', h('span', 'Whole day'), ds.map(d => {
        const s = slots.find(x => x.allDay && x.start === d);
        return h('button', {
          type: 'button', 'aria-pressed': String(!!s), 'aria-label': `Whole day ${name(d, { weekday: 'long', day: 'numeric', month: 'long' })}`,
          onclick: () => { if (s) remove(s); else { add({ start: d, end: d + DAY, allDay: true }); commit(); } },
        }, s ? 'Added' : '+');
      })),
      h('div.cal-body', { style: { height: `${24 * HOUR_PX}px` } },
        h('div.cal-hours', Array.from({ length: 24 }, (_, i) => h('span', { style: { top: `${i * HOUR_PX}px` } }, `${pad(i)}:00`))),
        ds.map(d => {
          const col = h('div.cal-col', {
            onpointerdown: e => paint(e, col, d),
            onclick: e => {
              if (e.target !== col || pointer === 'mouse') return;
              const m = Math.min(1410, Math.floor((e.clientY - col.getBoundingClientRect().top) / HOUR_PX * 2) * 30);
              add({ start: at(d, m), end: at(d, m + duration) }); commit();
            },
          }, (layout.get(d) ?? []).filter(t => midnight(t.slot.start) === d).map(block));
          return col;
        })));
    root.replaceChildren(
      h('div.cal-bar',
        h('button', { type: 'button', onclick: go(-7), 'aria-label': 'Previous week' }, '‹'),
        h('button', { type: 'button', onclick: go(0) }, 'This week'),
        h('button', { type: 'button', onclick: go(7), 'aria-label': 'Next week' }, '›'),
        h('strong', label),
        h('label.inline', 'Slot length', h('select', { onchange: e => { duration = +e.target.value; } },
          [15, 30, 45, 60, 90, 120, 180, 240].map(m => h('option', { value: String(m), selected: m === duration }, m < 60 ? `${m} min` : `${m / 60} h`)))),
        h('button', { type: 'button', onclick: copyWeek }, 'Copy week to next')),
      scroller);
    scroller.scrollTop = top; scroller.scrollLeft = side;
  }
  draw();
  // The calendar opens on working hours, or on the first slot if that is earlier.
  const first = slots.filter(s => !s.allDay).map(s => minutes(s.start));
  requestAnimationFrame(() => { scroller.scrollTop = (Math.min(450, ...first.map(m => Math.max(0, m - 30))) / 60) * HOUR_PX; });
  return { el: root, redraw: draw, show(ms) { week = monday(ms); draw(); } };
}
