import { dialog } from './allocation.js';
import { h, toast } from './dom.js';
import * as S from './slots.js';
import { ANSWERS, WAITING, dayGrid, fmtClock, fmtTime, groupByDay, isLong, sortSlots } from './slots.js';
import { week } from './week.js';

const SHAPES = { y: 'M4 13l6 6L20 6', m: 'M3 14c3-6 6-6 9-2s6 4 9-2', n: 'M5 5l14 14M19 5L5 19' };
/** Tick, wave or cross, so that an answer never depends on colour alone. */
export function icon(answer) {
  const box = h('i.icon', { 'aria-hidden': 'true' });
  if (SHAPES[answer]) box.innerHTML = `<svg viewBox="0 0 24 24"><path d="${SHAPES[answer]}"/></svg>`;
  return box;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
/**
 * Runs `change` and lets each row of `box` that looks different afterwards spread over a copy of how it looked before, from the point `at` in the row `pressed`.
 * Selecting, clearing and joining a waiting list are the same single movement. The copy comes last, so that it does not move the rows.
 */
function spread(box, change, pressed = null, at = null) {
  const rows = calm.matches || !box.isConnected ? [] : [...box.querySelectorAll('.slot[data-id]')].map(el => ({ el, was: el.dataset.a, copy: el.cloneNode(true) }));
  change();
  for (const { el, was, copy } of rows) {
    if (el.dataset.a === was || !el.isConnected) continue;
    el.getAnimations().forEach(a => a.cancel()); box.querySelectorAll(`[data-of="${el.dataset.id}"]`).forEach(c => c.remove());
    box.style.position = 'relative'; const b = el.getBoundingClientRect(), o = box.getBoundingClientRect(), press = el === pressed && at;
    for (const k of ['role', 'aria-label', 'data-id']) copy.removeAttribute(k);
    copy.dataset.of = el.dataset.id; copy.inert = true; copy.setAttribute('aria-hidden', 'true'); copy.classList.add('before');
    Object.assign(copy.style, { left: `${b.left - o.left}px`, top: `${b.top - o.top}px`, right: `${o.right - b.right}px`, height: `${b.height}px` }); box.append(copy); el.classList.add('spreading');
    const x = press ? at.x - b.left : b.width * .7, y = press ? at.y - b.top : b.height / 2, far = Math.ceil(Math.hypot(Math.max(x, b.width - x), Math.max(y, b.height - y))), time = { duration: 420, easing: 'cubic-bezier(.2, .7, .2, 1)' };
    const path = el.querySelector('.pick:not([hidden]) svg path');
    if (path) { path.setAttribute('pathLength', 1); path.animate([{ strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDasharray: 1, strokeDashoffset: 0 }], { ...time, duration: 290, delay: 130, fill: 'backwards' }); }
    const end = () => { copy.remove(); if (!box.querySelector(`[data-of="${el.dataset.id}"]`)) el.classList.remove('spreading'); };
    el.animate([{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }], time).finished.then(end, end);
  }
}

/**
 * The answer board: one equal row per time, grouped by day. In a poll every row has a button for
 * each answer; for sign-up sheets and bookings there is a single button that takes the place.
 * The row fills with the colour of the answer. With `views` people can switch to a calendar (or start there, with 'calendar'), where
 * a first press highlights a time and the next one takes or gives up the place, with the chosen times listed underneath. In a poll they pick a time and answer it in the same kind of row there. If there are times on several
 * days, there is also a grid, where each press on a time moves on to the next answer.
 * `wait` is for waiting lists: { count(slot), place(slot) } with the others who wait and one's own place in line.
 * Proposed times have a `by` and come last, each with `below(slot)`, and `after` closes the list.
 */
export function board(poll, answers, { tz, left = () => null, readonly = false, isNew = () => false, views = false, wait = null, below = null, after = null }) {
  const isPoll = poll.type === 'poll', days = h('div'), rows = new Map(), choices = isPoll && !readonly;
  let view = views === 'calendar' ? views : 'list', cal = null, picked = null, table = null, chosen = null;
  const cells = new Map();

  const full = s => left(s) === 0 && !answers[s.id];
  const word = s => {
    const a = answers[s.id], free = left(s);
    if (isPoll) return ANSWERS[a] ?? 'No answer';
    return a === 'w' ? 'On the waiting list' : a === 'y' ? 'Selected' : full(s) ? 'Full' : readonly ? '' : places(s) || 'Free';
  };
  // A chosen place is blue, so that it does not look like a yes in a group poll.
  const look = s => (full(s) ? 'full' : answers[s.id] === 'w' ? 'm' : !isPoll && answers[s.id] ? 'mine' : answers[s.id] ?? '');
  /** How many places are left on a sign-up sheet, counting the one just chosen. On a booking page there is only ever one. */
  const places = s => (poll.type === 'signup' && s.places ? `${Math.max(0, left(s) - (answers[s.id] === 'y' ? 1 : 0))} of ${s.places} left` : '');
  function refresh(s) {
    cal?.refresh(s); refreshCell(s); drawChosen(); if (s === picked) describe();
    if (!rows.has(s.id)) return;
    const { el, picks } = rows.get(s.id), a = answers[s.id];
    el.dataset.a = look(s);
    const queue = !!wait && !readonly && full(s); el.classList.toggle('queue', queue);
    if (wait && !readonly) { const [shut, one] = [el.querySelector('.shut'), picks.get('y')]; shut.hidden = !queue; one.classList.toggle('wide', !queue); one.classList.toggle('join', queue); }
    for (const [k, b] of picks) {
      const on = choices ? k === a : !!a;
      b.classList.toggle('on', on);
      if (!readonly) b.setAttribute('aria-pressed', String(on));
      if (choices) continue;
      const line = wait && S.nth(wait.place(s));
      if (queue) { b.disabled = false; b.replaceChildren('Join waiting list', h('small', `${wait.count(s)} waiting`)); b.setAttribute('aria-label', `${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}: full. Join the waiting list, ${wait.count(s)} waiting`); continue; }
      if (a === 'w' && wait) { b.disabled = false; b.replaceChildren(word(s), h('small', readonly ? `${line} in line` : `${line} in line. Press to leave.`)); if (!readonly) b.setAttribute('aria-label', `${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}: waiting list, ${line} in line. Press to leave`); continue; }
      b.replaceChildren(icon(a === 'w' ? '' : a), word(s), a === 'y' && !readonly && places(s) ? h('small', places(s)) : '');
      if (!readonly) { b.disabled = full(s); b.setAttribute('aria-label', `${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}: ${word(s)}${a === 'y' && places(s) ? `, ${places(s)}` : ''}`); }
    }
  }
  const set = (s, a) => { if (a) answers[s.id] = a; else delete answers[s.id]; refresh(s); countRest(); };
  // Fills in only what is still empty, says how many times that is, and disappears once there is nothing left to fill.
  const rest = choices && h('button.link.rest', { type: 'button', onclick: () => poll.slots.forEach(s => { if (!answers[s.id]) set(s, 'n'); }) });
  function countRest() {
    if (!rest) return;
    const n = poll.slots.filter(s => !answers[s.id]).length, all = n === poll.slots.length;
    rest.hidden = !n;
    rest.textContent = n === 1 ? 'Mark the 1 unanswered time as no' : `Mark ${all ? 'all' : 'the'} ${n} ${all ? '' : 'unanswered '}times as no`;
  }
  /** Pressing the current answer again clears it. */
  function press(s, a) {
    const value = answers[s.id] === a || (!isPoll && answers[s.id]) ? undefined : wait && full(s) ? 'w' : a;
    if (value && poll.type === 'booking') for (const x of poll.slots) if (answers[x.id]) set(x, undefined);
    set(s, value);
  }

  function row(s, title = null) {
    const picks = new Map();
    if (choices) for (const [k, t] of Object.entries(ANSWERS)) picks.set(k, h('button.pick', { type: 'button', 'data-pick': k, onclick: () => press(s, k) }, icon(k), t));
    else picks.set('y', readonly ? h('div.pick.wide') : h('button.pick.wide', { type: 'button', onclick: e => spread(days, () => press(s, 'y'), el, e.detail ? { x: e.clientX, y: e.clientY } : null) }));
    const el = h('div.slot', { role: 'group', 'data-id': s.id, 'aria-label': `${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}` },
      (labelled || title) && h('span.label', { title: title || s.label || null }, [choices && isNew(s) && !answers[s.id] ? 'New time' : '', title || s.label].filter(Boolean).join(': ')),
      h('span.time', s.allDay ? h('b', 'All day') : [h('b', fmtClock(s.start, tz)), ' ', h('small', `to ${fmtClock(s.end, tz)}`)]), wait && !readonly && h('div.pick.shut', 'Full'), [...picks.values()]);
    rows.set(s.id, { el, picks });
    refresh(s);
    return el;
  }

  // If one row needs a line for a label, every row gets it, so that they stay the same height.
  const hasLabels = () => poll.slots.some(s => !s.by && (s.label || (choices && isNew(s) && !answers[s.id])));
  let labelled = hasLabels();
  const longDate = s => new Intl.DateTimeFormat('en-GB', { timeZone: s.allDay ? 'UTC' : tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(s.start);
  function drawList() {
    const extra = sortSlots(poll.slots.filter(s => s.by)), title = s => (s.weekly || isLong(s) ? s.label : longDate(s));
    days.replaceChildren(...groupByDay(poll.slots.filter(s => !s.by), tz).map(d => h('section.day', { 'aria-label': d.label }, h('div.day-head', h('h3', longDate(d.slots[0])),
        choices && h('button.link', { type: 'button', 'aria-label': `Yes to all of ${d.label}`, onclick: () => d.slots.forEach(s => set(s, 'y')) }, 'Yes to all')), d.slots.map(s => row(s)))),
      ...(extra.length ? [h('section.day.tall', { style: { '--lines': 1, '--wide-lines': 1 }, 'aria-label': 'Proposed alternatives' }, h('div.day-head', h('h3', 'Proposed alternatives')), extra.map(s => [row(s, title(s)), below?.(s)]))] : []));
  }
  /** The times that were pressed on the calendar of a sign-up sheet or booking page, each in a row of its own. */
  function drawChosen() {
    if (!chosen) return;
    const list = sortSlots(poll.slots).filter(s => answers[s.id]), now = list.map(s => s.id).join();
    if (chosen.now === now) return;
    const from = chosen.el.contains(document.activeElement) && document.activeElement.closest('.slot').dataset.id;
    chosen.now = now; rows.clear();
    chosen.el.replaceChildren(h('div.day-head', h('h3', 'Your selection')), ...(list.length ? groupByDay(list, tz).map(d => [h('p.pick-day', longDate(d.slots[0])), d.slots.map(s => row(s))]).flat(2) : [h('p.quiet', 'No time selected yet.')]));
    // A row that was pressed is gone, so the keyboard continues at that time on the calendar.
    if (from) (rows.get(from)?.el.querySelector('button') ?? days.querySelector(`.ev[data-id="${from}"]`))?.focus();
  }
  /** What the next press on the highlighted time does: [a word on the time itself, the sentence under the calendar]. */
  const next = s => (answers[s.id] === 'w' ? ['', 'Press it again to leave the waiting list.'] : answers[s.id] ? ['', 'Press it again to clear it.'] : !full(s) ? ['Select', 'Press it again to select it.'] : wait ? ['Join', 'Press it again to join the waiting list.'] : ['Full', 'Choose another time.']);
  /** Says under the calendar which time is highlighted. */
  function describe() {
    if (chosen) chosen.at.replaceChildren(...(picked ? [h('b', `${longDate(picked)}, ${fmtTime(picked, tz)}`), `${picked.label ? `, ${picked.label}` : ''}. ${word(picked)}. ${next(picked)[1]}`] : ['Press a time to highlight it. Press it again to select it.']));
  }
  /** On a calendar the first press only highlights a time, and the next one selects or clears it. A full time asks before anyone joins its waiting list. */
  function pressTime(s) {
    if (picked !== s) { const was = picked; picked = s; if (was) cal.refresh(was); cal.refresh(s); return describe(); }
    if (!full(s)) return press(s, 'y');
    if (!wait) return toast('This time is full. Choose another time.');
    const n = wait.count(s), other = poll.type === 'booking' && poll.slots.find(x => answers[x.id]);
    const d = dialog('This time is full', `${longDate(s)}, ${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}. ${n === 1 ? '1 person is' : `${n || 'No'} people are`} on the waiting list.${other ? ` If you join it, your ${answers[other.id] === 'w' ? 'place on the waiting list for' : 'selection of'} ${longDate(other)}, ${fmtTime(other, tz)} is cleared.` : ''}`,
      h('div.acts', h('button.primary', { type: 'button', onclick: () => { d.shut(); if (full(s)) press(s, 'y'); } }, 'Join waiting list'), h('button', { type: 'button', onclick: () => d.shut() }, 'Cancel')));
  }
  function drawCalendar() {
    if (!isPoll) {
      cal = week(poll.slots, { tz, onpick: pressTime, state: s => ({ a: look(s), text: `${word(s)}${full(s) && wait ? `, ${wait.count(s)} waiting` : ''}${s === picked ? `. ${next(s)[1]}` : ''}`, pressed: !!answers[s.id], at: s === picked,
        mark: s === picked && next(s)[0] ? h('small', next(s)[0]) : answers[s.id] === 'w' && wait ? h('small', S.nth(wait.place(s))) : full(s) ? h('small', 'Full') : !answers[s.id] && places(s) ? h('small', `${left(s)} left`) : icon(answers[s.id]) }) });
      chosen = { el: h('div.chosen', { role: 'group', 'aria-label': 'Your selection' }), now: null, at: h('p.cal-at', { role: 'status' }) };
      days.replaceChildren(cal.el, chosen.at, key(poll, true), chosen.el);
      describe(); return drawChosen();
    }
    const panel = h('div.answer-here');
    const pick = s => {
      picked = s; rows.clear(); cal.select(s);
      panel.replaceChildren(h('div.day-head', h('h3', longDate(s))), row(s));
    };
    cal = week(poll.slots, { tz, onpick: pick, state: s => ({ a: look(s), text: ANSWERS[answers[s.id]] ?? 'Not answered', mark: icon(answers[s.id]) }) });
    pick(poll.slots.find(s => s.id === picked?.id) ?? sortSlots(poll.slots).find(s => !answers[s.id] && !full(s)) ?? sortSlots(poll.slots)[0]);
    days.replaceChildren(cal.el, key(poll, true), panel);
  }
  // ---- Grid
  const NEXT = { y: 'm', m: 'n' }, blank = () => h('i.blank');
  function refreshCell(s) {
    const cell = cells.get(s.id), a = answers[s.id];
    if (!cell) return;
    cell.dataset.a = a ?? '';
    cell.replaceChildren(a ? icon(a) : blank(), h('span.word', a ? word(s) : ''), !a && isNew(s) ? h('span.new', 'New') : '');
    cell.setAttribute('aria-label', `${longDate(s)}, ${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}: ${word(s)}${!a && isNew(s) ? ', new time' : ''}`);
  }
  function drawGrid() {
    const part = (s, o) => new Intl.DateTimeFormat('en-GB', { timeZone: s.allDay ? 'UTC' : tz, ...o }).format(s.start);
    const cell = s => { const b = h('button.cell', { type: 'button', onclick: () => set(s, answers[s.id] ? NEXT[answers[s.id]] : 'y') }); cells.set(s.id, b); return b; };
    const weeks = table.map(({ days: list, rows: times }) => h('div.day-grid', { style: { '--n': list.length } },
      h('span'), list.map(({ slots: [s] }) => h('div.col-head', h('span', part(s, { weekday: 'short' })), h('b', part(s, { day: 'numeric' })), h('small', part(s, { month: 'short' })))),
      times.map(line => { const s = line.find(Boolean); return [s.label && h('span.row-label', s.label),
        h('div.row-head', s.allDay ? h('b', 'All day') : [h('b', fmtClock(s.start, tz)), h('small', `to ${fmtClock(s.end, tz)}`)]), line.map(x => (x ? cell(x) : h('span.gap', { title: 'No time on this day' })))]; }),
      h('small.row-head', 'Whole day'), list.map(d => h('button.link', { type: 'button', 'aria-label': `Yes to all of ${d.label}`, onclick: () => d.slots.forEach(s => set(s, 'y')) }, 'All yes'))));
    days.replaceChildren(h('p.quiet', 'Once for yes, twice for if need be, three times for no. A fourth press clears it.'), ...weeks, key(poll));
    poll.slots.forEach(refreshCell);
  }
  const lead = h('p.lead');
  function draw() {
    rows.clear(); cells.clear(); cal = null; chosen = null; countRest(); labelled = hasLabels(); el?.classList.toggle('tall', labelled);
    // Another time zone can move times to other days, so this is worked out each time.
    table = choices && views ? dayGrid(poll.slots, tz) : null;
    if (view === 'grid' && !table) view = 'list';
    tabs.forEach(t => t.setAttribute('aria-pressed', String(t.dataset.view === view)));
    tabs[2].hidden = !table;
    lead.textContent = view === 'grid' ? 'Press a time to answer it.' : view === 'calendar' ? 'Pick a time, then answer below.' : 'Choose an answer for each time.';
    if (view === 'grid') drawGrid(); else if (view === 'calendar') drawCalendar(); else drawList();
  }
  let el; const tabs = Object.entries({ list: 'List', calendar: 'Calendar', grid: 'Grid' }).map(([v, name]) => h('button', { type: 'button', 'data-view': v, onclick: () => { view = v; picked = null; draw(); } }, name));
  draw();
  // Room for the longest label, on a phone and on a wider screen.
  const long = Math.max(...poll.slots.map(s => (s.label ?? '').length)) + (poll.slots.some(isNew) ? 10 : 0);
  const lines = per => String(Math.max(1, Math.ceil(long / per)));
  el = h(labelled ? 'div.board.tall' : 'div.board', { style: { '--lines': lines(30), '--wide-lines': lines(75) } }, views && !readonly && h('div.views', { role: 'group', 'aria-label': 'Show the times as' }, tabs), choices && h('div.lead-row', lead), days,
    after, rest);
  return { el, draw, refresh: () => (choices ? poll.slots.forEach(refresh) : spread(days, () => poll.slots.forEach(refresh))), setZone(zone) { tz = zone; draw(); } };
}

/** What the colours on a calendar mean. */
export const key = (poll, choosing = false) => h('div.key', (poll.type === 'poll' ? [...Object.entries(ANSWERS), ['', 'Not answered']] : [['mine', 'Selected'], ['', 'Not chosen'], ...(choosing ? [['full', 'Full']] : []), ...(poll.waitlist ? [['m', WAITING]] : [])])
  .map(([a, t]) => h('span', h('i.swatch', { 'data-a': a }, icon(a === 'mine' ? 'y' : a === 'full' || (a === 'm' && poll.type !== 'poll') ? '' : a)), t)));

/** The answers on a calendar, for reading only. */
export const answerCalendar = (poll, answers, tz) => [week(poll.slots, { tz, state: s => ({ a: answers[s.id] === 'w' ? 'm' : poll.type !== 'poll' && answers[s.id] ? 'mine' : answers[s.id] ?? '', text: poll.type === 'poll' ? ANSWERS[answers[s.id]] ?? 'Not answered' : answers[s.id] === 'w' ? WAITING : answers[s.id] ? 'Selected' : 'Not chosen', mark: icon(answers[s.id]) }) }).el, key(poll)];
