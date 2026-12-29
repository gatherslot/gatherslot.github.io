import { setTone } from './display.js';
import { h } from './dom.js';
import { fmtSlot, weekLayout } from './slots.js';

const day = (ms, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(ms);

/**
 * The poll's times as week calendars, one per week, showing only the days that have times.
 * `state(slot)` gives { a, text, mark }: the answer, its wording and its icon. With `onpick` each
 * time is a button; without it the calendar is only for reading.
 * With `pressed` in the state, the button says whether the time is chosen; `at` is for the one that is highlighted.
 * `corner(slot)` gives a second button for the corner of each time, which then also gets more room.
 * `tone` in the state is a colour of its own, as [rank, places].
 * Every day is equally wide. Days that do not fit are reached by swiping or with the buttons.
 */
export function week(slots, { tz, state, onpick, corner }) {
  const { from, to, weeks } = weekLayout(slots, tz), parts = new Map(slots.map(s => [s.id, []]));
  const timed = slots.filter(s => !s.allDay), lanes = Math.max(...weeks.flat().map(d => d.lanes)), most = Math.max(...weeks.map(w => w.length));
  const room = corner ? 84 : 50;
  // The most days that leave each time about that many pixels, on a small phone, a phone (up to three) and a wider screen.
  const fit = (width, limit) => Math.min(most, limit, Math.max(1, Math.floor(width / (room * lanes))));
  const tiny = fit(260, 3), few = fit(300, 3), many = fit(716, 7);
  // Short times need a taller hour, so that each one can be read and tapped. Beside another time, the icon goes on a second line.
  const shortest = Math.min(1, ...timed.map(s => (s.end - s.start) / 3600e3)), px = corner ? Math.min(176, Math.max(58, Math.ceil(44 / shortest))) : Math.min(152, Math.max(40, Math.ceil((lanes > 1 ? 41 : 28) / shortest)));

  function refresh(s) {
    const { a, text, mark, tone, pressed, at = false } = state(s);
    for (const { el: outer, main: el, clock } of parts.get(s.id)) {
      outer.dataset.a = a;
      if (corner) { if (tone) setTone(outer, ...tone); else delete outer.dataset.rank; el.setAttribute('aria-pressed', String(!!pressed)); outer.lastChild.setAttribute('aria-pressed', String(a === 'n')); }
      else if (pressed !== undefined) { el.classList.add('direct'); el.setAttribute('aria-pressed', String(pressed)); el.classList.toggle('at', at); }
      el.replaceChildren(h('b', clock), mark, s.label ? h('span.what', s.label) : '');
      el.setAttribute(onpick ? 'aria-label' : 'title', `${fmtSlot(s, tz)}${s.label ? `, ${s.label}` : ''}: ${text}`);
      if (!onpick) el.replaceChildren(...el.childNodes, h('span.sr', `${fmtSlot(s, tz)}: ${text}`));
    }
  }
  function event(s, clock, style = {}) {
    if (corner) {
      const main = h('button.ev-main', { type: 'button', onclick: () => onpick(s) }), el = h(parseFloat(style.height) < 52 ? 'div.ev.has-corner.flat' : 'div.ev.has-corner', { style, 'data-id': s.id }, main, corner(s));
      parts.get(s.id).push({ el, main, clock });
      return el;
    }
    const el = onpick ? h('button.ev', { type: 'button', style, 'data-id': s.id, onclick: () => onpick(s) }) : h('div.ev', { style, 'data-id': s.id });
    parts.get(s.id).push({ el, main: el, clock });
    return el;
  }
  const pages = weeks.map(days => {
    const grid = h('div.week-grid', { style: { '--n': String(days.length) } },
      h('div.wh.hours'), days.map(d => h('div.wh', day(d.date, { weekday: 'short' }), h('b', day(d.date, { day: 'numeric' })), h('small', day(d.date, { month: 'short' })))),
      days.some(d => d.allDay.length) && [h('div.all.hours', 'All day'), days.map(d => h('div.all', d.allDay.map(s => event(s, 'All day'))))],
      timed.length > 0 && [h('div.hours', { style: { height: `${(to - from) * px}px` } }, Array.from({ length: to - from }, (_, i) => h('span', { style: { top: `${i * px}px` } }, `${String(from + i).padStart(2, '0')}:00`))),
        days.map(d => h('div.wcol', { style: { '--hour': `${px}px` } }, d.timed.map(t => event(t.slot, t.clock, {
          top: `${(t.from - from) * px + 2}px`, height: `${Math.max(24, (t.to - t.from) * px - 3)}px`, left: `calc(${(t.lane / t.lanes) * 100}% + 2px)`, width: `calc(${100 / t.lanes}% - 4px)`,
        }))))]);
    const box = h('div.week', { role: 'group', tabindex: '0', 'aria-label': `Week of ${day(days[0].date, { day: 'numeric', month: 'long', year: 'numeric' })}` }, grid);
    const width = () => grid.children[1].getBoundingClientRect().width, shown = () => Math.round((box.clientWidth - 44) / width());
    const first = () => Math.round(box.scrollLeft / width()), last = () => days.length - shown();
    const slide = n => box.scrollTo({ left: Math.max(0, Math.min(last(), n)) * width(), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const step = (name, way) => h('button', { type: 'button', 'aria-label': name, onclick: () => slide(first() + way * shown()) }, way < 0 ? '\u2039' : '\u203a');
    const back = step('Earlier days', -1), on = step('Later days', 1), where = h('span', { role: 'status' }), nav = h('div.week-nav', { hidden: true }, back, where, on);
    const update = () => {
      if (!box.clientWidth) return;
      const n = first(), k = shown();
      nav.hidden = k >= days.length;
      back.disabled = n <= 0; on.disabled = n >= last();
      where.textContent = k === 1 ? `Day ${n + 1} of ${days.length}` : `Days ${n + 1} to ${n + k} of ${days.length}`;
    };
    box.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(box);
    /** Brings a time into view if its day is off to the side. */
    const reveal = s => {
      const n = days.findIndex(d => d.allDay.includes(s) || d.timed.some(t => t.slot === s));
      if (n >= 0 && box.clientWidth && (n < first() || n >= first() + shown())) slide(n);
    };
    return { el: h('div.week-wrap', { style: { '--n': String(days.length) } }, nav, box), reveal };
  });
  const el = h('div.weeks', { style: { '--tiny': String(tiny), '--few': String(few), '--many': String(many), maxWidth: `${Math.min(760, 46 + 230 * most)}px` } }, pages.map(p => p.el));
  slots.forEach(refresh);
  return { el, refresh, select(s) {
    for (const [id, list] of parts) for (const p of list) p.el.setAttribute('aria-pressed', String(id === s.id));
    requestAnimationFrame(() => pages.forEach(p => p.reveal(s)));
  } };
}
