import { h } from './dom.js';
import { ANSWERS, fmtClock, fmtTime, groupByDay } from './slots.js';

const NEXT = { undefined: 'y', y: 'm', m: 'n', n: 'y' };
const MARK = { y: '✓', m: '~', n: '×' };

/** Day columns of slots. In a poll a tap moves through yes, if need be and no; otherwise a tap books. */
export function timeline(poll, answers, { tz, left = () => null, readonly = false, onchange = () => {}, isNew = () => false }) {
  const root = h('div.days');
  const slotButton = s => {
    const a = answers[s.id], free = left(s), full = free === 0 && a !== 'y';
    const word = poll.type === 'poll' ? (ANSWERS[a] ?? 'Not answered') : a === 'y' ? 'Yours' : full ? 'Full' : 'Free';
    const hours = s.allDay ? 1 : (s.end - s.start) / 3600e3;
    return h(`button.slot${a ? `.${a}` : ''}${full ? '.full' : ''}`, {
      type: 'button', 'data-id': s.id, disabled: readonly || full, style: { minHeight: `${Math.min(132, 48 + 22 * hours)}px` },
      'aria-label': `${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}: ${word}`,
      onclick: () => {
        if (poll.type === 'poll') answers[s.id] = NEXT[a];
        else if (a === 'y') delete answers[s.id];
        else {
          if (poll.type === 'booking') for (const k of Object.keys(answers)) delete answers[k];
          answers[s.id] = 'y';
        }
        draw(); onchange();
        root.querySelector(`[data-id="${s.id}"]`)?.focus();
      },
    },
    h('span.t', s.allDay ? 'Whole day' : [h('b', fmtClock(s.start, tz)), ` to ${fmtClock(s.end, tz)}`]),
    s.label && h('span.l', s.label),
    h('span.a', a && h('i', { 'aria-hidden': 'true' }, MARK[a]), word,
      poll.type !== 'poll' && free !== null && !full && a !== 'y' && s.places > 1 && `, ${free} left`,
      isNew(s) && !a && h('em', 'New time')));
  };
  function draw() {
    root.replaceChildren(...groupByDay(poll.slots, tz).map(d => h('section.day',
      h('h3', d.label),
      poll.type === 'poll' && !readonly && d.slots.length > 1 && h('div.day-all', [['y', 'All yes'], ['n', 'All no']].map(([k, t]) =>
        h('button.link', { type: 'button', 'aria-label': `${t} on ${d.label}`, onclick: () => { d.slots.forEach(s => { answers[s.id] = k; }); draw(); onchange(); } }, t))),
      d.slots.map(slotButton))));
  }
  draw();
  return { el: root, draw };
}
