import { h } from './dom.js';
import { fmtSlot, weekLayout } from './slots.js';

const day = (ms, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(ms);

/**
 * The poll's times as week calendars, one per week, showing only the days that have times.
 * `state(slot)` gives { a, text, mark }: the answer, its wording and its icon. With `onpick` each
 * time is a button; without it the calendar is only for reading.
 */
export function week(slots, { tz, state, onpick }) {
  const { from, to, weeks } = weekLayout(slots, tz), parts = new Map(slots.map(s => [s.id, []]));
  // Short times need a taller hour, so that each one can be read and tapped.
  const timed = slots.filter(s => !s.allDay), shortest = Math.min(1, ...timed.map(s => (s.end - s.start) / 3600e3));
  const px = Math.min(112, Math.max(40, Math.ceil(28 / shortest)));

  function refresh(s) {
    const { a, text, mark } = state(s);
    for (const { el, clock } of parts.get(s.id)) {
      el.dataset.a = a;
      el.replaceChildren(h('b', clock), mark, s.label ? h('span.what', s.label) : '');
      el.setAttribute(onpick ? 'aria-label' : 'title', `${fmtSlot(s, tz)}${s.label ? `, ${s.label}` : ''}: ${text}`);
      if (!onpick) el.replaceChildren(...el.childNodes, h('span.sr', `${fmtSlot(s, tz)}: ${text}`));
    }
  }
  function event(s, clock, style = {}) {
    const el = onpick ? h('button.ev', { type: 'button', style, 'data-id': s.id, onclick: () => onpick(s) }) : h('div.ev', { style, 'data-id': s.id });
    parts.get(s.id).push({ el, clock });
    return el;
  }
  const el = h('div.weeks', weeks.map(days => h('div.week', { role: 'group', 'aria-label': `Week of ${day(days[0].date, { day: 'numeric', month: 'long', year: 'numeric' })}`, tabindex: '0' },
    h('div.week-grid', { style: { gridTemplateColumns: `44px ${days.map(d => `minmax(${62 * d.lanes}px, 1fr)`).join(' ')}`, maxWidth: `${44 + 230 * days.length}px` } },
      h('div.wh.hours'), days.map(d => h('div.wh', day(d.date, { weekday: 'short' }), h('b', day(d.date, { day: 'numeric' })), h('small', day(d.date, { month: 'short' })))),
      days.some(d => d.allDay.length) && [h('div.all.hours', 'All day'), days.map(d => h('div.all', d.allDay.map(s => event(s, 'All day'))))],
      timed.length > 0 && [h('div.hours', { style: { height: `${(to - from) * px}px` } }, Array.from({ length: to - from }, (_, i) => h('span', { style: { top: `${i * px}px` } }, `${String(from + i).padStart(2, '0')}:00`))),
        days.map(d => h('div.wcol', { style: { '--hour': `${px}px` } }, d.timed.map(t => event(t.slot, t.clock, {
          top: `${(t.from - from) * px + 2}px`, height: `${Math.max(24, (t.to - t.from) * px - 3)}px`, left: `calc(${(t.lane / t.lanes) * 100}% + 2px)`, width: `calc(${100 / t.lanes}% - 4px)`,
        }))))]))));
  slots.forEach(refresh);
  return { el, refresh, select(s) { for (const [id, list] of parts) for (const p of list) p.el.setAttribute('aria-pressed', String(id === s.id)); } };
}
