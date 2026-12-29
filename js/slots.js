// Pure functions for slots, results and exports. No DOM and no database, so they can be unit tested.
export const HOUR = 3600e3, DAY = 24 * HOUR;
export const ANSWERS = { y: 'Yes', m: 'If need be', n: 'No' };
export const DATES = { y: 'Available', m: 'Maybe', n: 'Not available' };
/** The colours of the answers in an Excel file, as background and text. */
export const TINTS = { y: ['#a9dcb1', '#0f4524'], m: ['#fbdc85', '#523900'], n: ['#f6bfb6', '#6d1a10'] };
export const CANT = 'Can’t attend', WAITING = 'Waiting list';
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function newId(length = 8) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length))) {
      // Reject the top of the byte range so every character is equally likely.
      if (b < 256 - (256 % abc.length) && out.length < length) out += abc[b % abc.length];
    }
  }
  return out;
}

export const slotKey = s => `${s.start}|${s.end}|${s.allDay ? 1 : 0}`;
export const sortSlots = slots => [...slots].sort((a, b) => a.start - b.start || a.end - b.end);

/** Answers belong to slot ids. An unchanged time keeps its id; a moved time gets a new one. */
export function reconcileIds(original, current) {
  const byKey = new Map(original.map(s => [slotKey(s), s.id]));
  const oldIds = new Set(original.map(s => s.id));
  const seen = new Set();
  return sortSlots(current).filter(s => !seen.has(slotKey(s)) && seen.add(slotKey(s))).map(s => ({
    ...s, id: byKey.get(slotKey(s)) ?? (oldIds.has(s.id) ? newId() : s.id),
  }));
}

const wallFormats = new Map();
/**
 * The editor works in "wall time": the clock reading in the poll's time zone, stored as if it were UTC.
 * Moving by days is then plain arithmetic, and 09:00 stays 09:00 across a clock change.
 */
export function toWall(ms, tz) {
  if (!wallFormats.has(tz)) wallFormats.set(tz, new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = Object.fromEntries(wallFormats.get(tz).formatToParts(ms).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
export function fromWall(wall, tz) {
  const first = wall - (toWall(wall, tz) - wall);
  return wall - (toWall(first, tz) - first);
}
export const shiftDays = (wallSlot, days) => ({ ...wallSlot, start: wallSlot.start + days * DAY, end: wallSlot.end + days * DAY });
/** True when both zones show the same clock time for every slot, so there is nothing to convert. */
export const sameClock = (slots, a, b) => slots.every(s => s.allDay || (toWall(s.start, a) === toWall(s.start, b) && toWall(s.end, a) === toWall(s.end, b)));

/** Whole weeks needed to bring the first slot of a copied poll to today or later. */
export function weeksToFuture(slots, now = Date.now()) {
  if (!slots.length) return 0;
  const first = Math.min(...slots.map(s => s.start));
  return first >= now ? 0 : Math.ceil((now - first) / (7 * DAY));
}

/** The value of a date and time field, in the given zone, and back. */
export const toField = (ms, tz) => new Date(toWall(ms, tz)).toISOString().slice(0, 16);
export const fromField = (value, tz) => fromWall(Date.parse(`${value}Z`), tz);

/** Same schedule as Doodle: 48 h before, 36 h for short polls, none under two days. */
export function reminderTime(deadline, now = Date.now()) {
  if (!deadline) return 0;
  const gap = deadline - now;
  return gap > 5 * DAY ? deadline - 48 * HOUR : gap >= 2 * DAY ? deadline - 36 * HOUR : 0;
}

const offset = (ms, timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(ms).find(p => p.type === 'timeZoneName').value.replace(/^(GMT|UTC)$/, 'GMT+0');
/** "Europe/London (GMT+1)". Slots on both sides of a clock change give "(GMT+1, then GMT+0)". */
export function zoneName(tz, slots = []) {
  const times = sortSlots(slots.filter(s => !s.allDay)).map(s => s.start);
  return `${tz.replaceAll('_', ' ')} (${[...new Set((times.length ? times : [Date.now()]).map(t => offset(t, tz)))].join(', then ')})`;
}

const zoneOf = (slot, tz) => (slot.allDay ? 'UTC' : tz);
const fmt = (ms, timeZone, o) => new Intl.DateTimeFormat('en-GB', { timeZone, ...o }).format(ms);
export const dayKey = (slot, tz) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zoneOf(slot, tz), year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(slot.start).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
export const fmtDay = (slot, tz) => fmt(slot.start, zoneOf(slot, tz), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const fmtClock = (ms, tz) => fmt(ms, tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function fmtTime(slot, tz) {
  if (slot.allDay) return 'Whole day';
  const over = dayKey(slot, tz) !== dayKey({ start: slot.end - 1 }, tz);
  return `${fmtClock(slot.start, tz)} to ${fmtClock(slot.end, tz)}${over ? ' (next day)' : ''}`;
}
/** A proposal can cover several whole days, or come back every week. */
export const isLong = s => !!s.allDay && s.end - s.start > DAY;
const weekday = (s, tz) => fmt(s.start, zoneOf(s, tz), { weekday: 'long' });
export const fmtSlot = (slot, tz) => (isLong(slot) ? `${fmtDay(slot, tz)} to ${fmtDay({ start: slot.end - DAY, allDay: true }, tz)}`
  : slot.weekly ? `Every ${weekday(slot, tz)}, ${fmtTime(slot, tz)}, from ${fmtDay(slot, tz)}` : `${fmtDay(slot, tz)}, ${fmtTime(slot, tz)}`);
/** What a list or calendar has to say beside the first day of such a time. Any other time keeps its own label. */
export const labelOf = (s, tz) => {
  const day = t => fmt(t, 'UTC', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
  return isLong(s) ? `${day(s.start)} to ${day(s.end - DAY)}` : s.weekly ? `Every ${weekday(s, tz)}` : s.label ?? '';
};
/** The label for the title of an event and for downloads, where the time itself already says the rest. */
const ownLabel = s => (isLong(s) || s.weekly ? '' : s.label ?? '');
/** The times of a group poll together with those that respondents proposed. */
export function withProposals(poll, proposals, tz = poll.timezone) {
  const ids = new Set(poll.slots.map(s => s.id));
  return { ...poll, slots: [...poll.slots, ...proposals.filter(p => !ids.has(p.id) && ids.add(p.id))].map(s => ({ ...s, label: labelOf(s, tz) })) };
}
export const fmtMoment = (ms, tz) => fmt(ms, tz, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function groupByDay(slots, tz) {
  const days = new Map();
  for (const s of sortSlots(slots)) {
    const k = dayKey(s, tz);
    if (!days.has(k)) days.set(k, []);
    days.get(k).push(s);
  }
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list]) => ({ key, label: fmtDay(list[0], tz), slots: list }));
}

/**
 * The times as one table per week, with a column for each day and a row for each time of day (and label).
 * Gives null when all times are on one day, because the list then shows the same.
 */
export function dayGrid(slots, tz) {
  const weeks = new Map(), row = s => `${s.allDay ? '' : fmtTime(s, tz)}|${s.label ?? ''}`;
  for (const d of groupByDay(slots, tz)) {
    const date = Date.parse(d.key), monday = date - ((new Date(date).getUTCDay() + 6) % 7) * DAY;
    weeks.set(monday, [...(weeks.get(monday) ?? []), d]);
  }
  const out = [...weeks.values()].map(days => {
    const rows = new Map();
    days.forEach((d, i) => d.slots.forEach(s => { const k = row(s); if (!rows.has(k)) rows.set(k, days.map(() => [])); rows.get(k)[i].push(s); }));
    return { days, rows: [...rows].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, c]) => c) };
  });
  // Two times on one day that look the same cannot share a cell.
  if (out.flatMap(w => w.days).length < 2 || out.some(w => w.rows.some(r => r.some(c => c.length > 1)))) return null;
  return out.map(({ days, rows }) => ({ days, rows: rows.map(r => r.map(c => c[0] ?? null)) }));
}

/**
 * Where each time goes on a week calendar in the given zone: weeks of days that have times, with
 * hours as numbers. A time that runs past midnight continues on the next day, and times that
 * overlap get lanes side by side. Dates are midnights stored as if UTC.
 */
export function weekLayout(slots, tz) {
  const days = new Map(), at = date => days.get(date) ?? days.set(date, { date, allDay: [], timed: [], lanes: 1 }).get(date);
  const clock = ms => new Date(ms).toISOString().slice(11, 16);
  for (const s of sortSlots(slots)) {
    if (s.allDay) { at(Math.floor(s.start / DAY) * DAY).allDay.push(s); continue; }
    // When the clocks go back, the end can read earlier than the start. The real length is used then.
    const start = toWall(s.start, tz), read = toWall(s.end, tz), end = read > start ? read : start + (s.end - s.start);
    for (let date = Math.floor(start / DAY) * DAY; date < end; date += DAY) {
      at(date).timed.push({ slot: s, clock: clock(start), from: Math.max(0, start - date) / HOUR, to: Math.min(DAY, end - date) / HOUR });
    }
  }
  for (const d of days.values()) {
    let group = [], ends = [], until = 0;
    const close = () => { for (const t of group) t.lanes = ends.length; d.lanes = Math.max(d.lanes, ends.length); group = []; ends = []; };
    for (const t of d.timed.sort((a, b) => a.from - b.from || a.to - b.to)) {
      if (t.from >= until) close();
      const free = ends.findIndex(e => e <= t.from);
      t.lane = free < 0 ? ends.length : free; ends[t.lane] = t.to; until = Math.max(until, t.to); group.push(t);
    }
    close();
  }
  const list = [...days.values()].sort((a, b) => a.date - b.date), timed = list.flatMap(d => d.timed), weeks = new Map();
  for (const d of list) {
    const monday = d.date - ((new Date(d.date).getUTCDay() + 6) % 7) * DAY;
    weeks.set(monday, [...(weeks.get(monday) ?? []), d]);
  }
  return { from: Math.floor(Math.min(24, ...timed.map(t => t.from))), to: Math.ceil(Math.max(0, ...timed.map(t => t.to))), weeks: [...weeks.values()] };
}

export function tally(slots, responses) {
  return new Map(slots.map(s => {
    const t = { y: 0, m: 0, n: 0, w: 0, none: 0 };
    for (const r of responses) t[r.answers?.[s.id] ?? 'none']++;
    return [s.id, t];
  }));
}

/** Best first: most people who can attend, then most outright yes answers, then earliest. */
export function ranked(slots, responses) {
  const t = tally(slots, responses);
  return sortSlots(slots).map(slot => ({ slot, ...t.get(slot.id) }))
    .sort((a, b) => (b.y + b.m) - (a.y + a.m) || b.y - a.y || a.slot.start - b.slot.start);
}

// ---- Rankings. An answer is a number, with 1 for the best time, or n for a time someone cannot attend.

/** How many times a person can give a number. */
export const placesIn = poll => (poll.rankBy === 'podium' ? Math.min(3, poll.slots.length) : poll.slots.length);
/** The times someone ranked, best first. Gaps left by times that the organiser removed close up. */
export const orderOf = (poll, answers = {}) => sortSlots(poll.slots).filter(s => answers[s.id] > 0).sort((a, b) => answers[a.id] - answers[b.id]).map(s => s.id).slice(0, placesIn(poll));
export const nth = n => `${n}${{ one: 'st', two: 'nd', few: 'rd', other: 'th' }[new Intl.PluralRules('en-GB', { type: 'ordinal' }).select(n)]}`;

/** Best first. With five places a first choice gives 5 points, a second choice 4, and so on. Ties go to the time most people can attend, then to the earliest. */
export function rankScores(poll, responses) {
  const places = placesIn(poll), scores = new Map(sortSlots(poll.slots).map(slot => [slot.id, { slot, points: 0, firsts: 0, no: 0 }]));
  for (const r of responses) {
    orderOf(poll, r.answers).forEach((id, i) => { const s = scores.get(id); s.points += places - i; if (!i) s.firsts++; });
    for (const s of poll.slots) if (r.answers?.[s.id] === 'n') scores.get(s.id).no++;
  }
  return [...scores.values()].sort((a, b) => b.points - a.points || a.no - b.no || a.slot.start - b.slot.start);
}

// ---- Waiting lists. The answer w means that someone waits for a time. Who has a place is always decided by the held places.

const holds = (claims, slot, rid) => claims.some(c => c.slot === slot && c.rid === rid);
/** Everyone who still waits for a time, first come first. */
export const queueOf = (slot, claims, waiting) => waiting.filter(w => w.slot === slot && !holds(claims, slot, w.rid)).sort((a, b) => a.at - b.at || (a.rid < b.rid ? -1 : 1));
/** The places that one person can still take, or null without a limit. A free place goes to those who wait before anyone new. */
export function spacesLeft(poll, s, claims, waiting = [], rid = null) {
  if (!s.places) return null;
  const free = Math.max(0, s.places - claims.filter(c => c.slot === s.id && c.rid !== rid).length);
  const queue = holds(claims, s.id, rid) || !poll.waitlist ? [] : queueOf(s.id, claims, waiting), mine = queue.findIndex(w => w.rid === rid);
  // If the organiser chooses, nobody takes a space while there is a list, not even the person at the top.
  return !queue.length ? free : poll.waitlist === 'first' ? Math.max(0, free - (mine < 0 ? queue.length : mine)) : 0;
}
/** Free places and the people they go to, in the order in which they joined the list. */
export const dueSpaces = (poll, claims, waiting) => poll.slots.filter(s => s.places).flatMap(s => queueOf(s.id, claims, waiting).slice(0, Math.max(0, s.places - claims.filter(c => c.slot === s.id).length)));
/** A response as it stands now: someone who waited and got a place has a normal answer. */
export function settled(poll, response, claims) {
  if (!response || !Object.values(response.answers ?? {}).includes('w')) return response;
  const answers = { ...response.answers };
  for (const s of poll.slots) if (answers[s.id] === 'w') { if (!s.places || holds(claims, s.id, response.id)) answers[s.id] = 'y'; else if (!poll.waitlist) delete answers[s.id]; }
  return { ...response, answers };
}

export const isOpen = (poll, now = Date.now()) => !poll.closed && (!poll.deadline || now < poll.deadline);

export function resultRows(poll, responses, tz) {
  if (poll.type === 'rank') return rankRows(poll, responses, tz);
  const slots = sortSlots(poll.slots), t = tally(slots, responses);
  const word = poll.type === 'poll' ? ANSWERS : poll.type === 'dates' ? DATES : { y: 'Booked', w: WAITING };
  const rows = [
    ['Name', ...slots.map(s => (poll.type === 'dates' ? fmtDay(s, tz) : fmtSlot(s, tz)) + (ownLabel(s) ? ` (${s.label})` : '')), 'Comment', 'Last updated'],
    ...responses.map(r => [r.name, ...slots.map(s => word[r.answers?.[s.id]] ?? ''), r.comment ?? '', r.updatedAt ? fmtMoment(r.updatedAt, tz) : '']),
  ];
  const total = (label, k) => rows.push([label, ...slots.map(s => t.get(s.id)[k]), '', '']);
  if (poll.type === 'poll') { total('Total yes', 'y'); total('Total if need be', 'm'); total('Total no', 'n'); } else if (poll.type === 'dates') { total('Total available', 'y'); total('Total maybe', 'm'); total('Total not available', 'n'); } else { total('Total booked', 'y'); if (poll.waitlist) total('Total waiting', 'w'); }
  return rows;
}

function rankRows(poll, responses, tz) {
  const slots = sortSlots(poll.slots), scores = new Map(rankScores(poll, responses).map(x => [x.slot.id, x]));
  const why = slots.filter(s => responses.some(r => r.reasons?.[s.id])), blank = why.map(() => '');
  const total = (label, k) => [label, ...slots.map(s => scores.get(s.id)[k]), ...blank, '', ''];
  return [
    ['Name', ...slots.map(s => fmtSlot(s, tz)), ...why.map(s => `Reason: ${fmtSlot(s, tz)}`), 'Comment', 'Last updated'],
    ...responses.map(r => {
      const order = orderOf(poll, r.answers);
      return [r.name, ...slots.map(s => (order.includes(s.id) ? order.indexOf(s.id) + 1 : r.answers?.[s.id] === 'n' ? CANT : '')), ...why.map(s => r.reasons?.[s.id] ?? ''), r.comment ?? '', r.updatedAt ? fmtMoment(r.updatedAt, tz) : ''];
    }),
    total('Points', 'points'), total('First choices', 'firsts'), total(CANT, 'no')];
}

/** Names and comments come from strangers, so cells that a spreadsheet would run as formulas are defused. */
export const safeCell = v => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
export const toCsv = rows => '\ufeff' + rows.map(r => r.map(c => {
  const v = String(safeCell(c));
  return /[",\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
}).join(',')).join('\r\n');

const icsTime = ms => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
/** Yahoo reads every time as local time, so it gets the time on the clock of this device. */
const localTime = ms => icsTime(toWall(ms, localZone())).slice(0, -1);
const icsDate = ms => icsTime(ms).slice(0, 8);
/** A weekly event is written in the time zone of the poll, so that it stays at the same hour when the clocks change. */
const inZone = (ms, tz) => `TZID=${tz}:${icsTime(toWall(ms, tz)).slice(0, -1)}`;
const icsText = t => String(t).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
function fold(line) {
  // Lines are limited to 75 bytes, and a character must not be split.
  const enc = new TextEncoder(); let out = '', size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 74) { out += '\r\n '; size = 1; }
    out += ch; size += n;
  }
  return out;
}
export function toIcs(poll, slots, url, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GatherSlot//EN', 'METHOD:PUBLISH'];
  for (const s of slots) {
    lines.push('BEGIN:VEVENT', `UID:${poll.id}-${s.id}@gatherslot`, `DTSTAMP:${icsTime(now)}`,
      s.allDay ? `DTSTART;VALUE=DATE:${icsDate(s.start)}` : s.weekly ? `DTSTART;${inZone(s.start, poll.timezone)}` : `DTSTART:${icsTime(s.start)}`,
      s.allDay ? `DTEND;VALUE=DATE:${icsDate(s.end)}` : s.weekly ? `DTEND;${inZone(s.end, poll.timezone)}` : `DTEND:${icsTime(s.end)}`,
      ...(s.weekly ? ['RRULE:FREQ=WEEKLY'] : []),
      `SUMMARY:${icsText(poll.title + (ownLabel(s) ? ` (${s.label})` : ''))}`,
      `DESCRIPTION:${icsText([poll.description, url].filter(Boolean).join('\n\n'))}`);
    if (poll.location) lines.push(`LOCATION:${icsText(poll.location)}`);
    lines.push('END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
/** Links that open someone's own calendar with the event filled in. `guests` are email addresses, which only an organiser has. Nothing is sent until they save it there. */
export function calendarLinks(poll, s, url, guests = []) {
  const t = s.allDay ? icsDate : icsTime, text = poll.title + (ownLabel(s) ? ` (${s.label})` : ''), details = [poll.description, url].filter(Boolean).join('\n\n'), place = poll.location ?? '';
  const iso = ms => (s.allDay ? new Date(ms).toISOString().slice(0, 10) : new Date(ms).toISOString().replace('.000', ''));
  const outlook = host => `https://${host}/calendar/0/deeplink/compose?${new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: text, startdt: iso(s.start), enddt: iso(s.end), ...(s.allDay ? { allday: 'true' } : {}), body: details, location: place, ...(guests.length ? { to: guests.join(',') } : {}) }).toString().replaceAll('+', '%20')}`;
  return [
    ['Google Calendar', 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text, dates: `${t(s.start)}/${t(s.end)}`, details, location: place, ...(s.weekly ? { recur: 'RRULE:FREQ=WEEKLY', ctz: poll.timezone } : {}), ...(guests.length ? { add: guests.join(',') } : {}) })],
    ['Outlook.com or Hotmail', outlook('outlook.live.com')],
    ['Outlook for work or school', outlook('outlook.office.com')],
    ['Yahoo Calendar', 'https://calendar.yahoo.com/?' + new URLSearchParams({ v: '60', title: text, ...(s.allDay ? { st: icsDate(s.start), et: icsDate(s.end - DAY) } : { st: localTime(s.start), et: localTime(s.end) }), desc: details, in_loc: place, ...(guests.length ? { inv_list: guests.join(',') } : {}) })],
  ];
}

/** Whole days in a row as one period, so that a weekend is one event and one line. */
export function periods(slots) {
  const out = [];
  for (const s of sortSlots(slots)) { const last = out.at(-1); if (s.allDay && last?.allDay && !s.weekly && !last.weekly && last.end === s.start) last.end = s.end; else out.push({ ...s }); }
  return out;
}
export const fmtPeriod = (s, tz) => (s.allDay ? (s.end - s.start > DAY ? `${fmtDay(s, tz)} to ${fmtDay({ start: s.end - DAY, allDay: true }, tz)}` : fmtDay(s, tz)) : fmtSlot(s, tz));

/**
 * Every run of `n` dates in a row, best first: `y` are available on all of them, `m` too but with a maybe, and `part` on some of them.
 * Runs that overlap and suit the same people are one entry with all their dates.
 */
export function bestRuns(poll, responses, n) {
  const slots = sortSlots(poll.slots), can = (r, s) => r.answers[s.id] === 'y' || r.answers[s.id] === 'm', out = [];
  for (let i = 0; i + n <= slots.length; i++) {
    const days = slots.slice(i, i + n), y = responses.filter(r => days.every(s => r.answers[s.id] === 'y')), m = responses.filter(r => !y.includes(r) && days.every(s => can(r, s))), key = [y, m].map(l => l.map(r => r.id)).join('|'), last = out.at(-1);
    if (last?.key === key && y.length + m.length) last.slots.push(days.at(-1)); else out.push({ key, slots: [...days], y, m });
  }
  for (const p of out) {
    const rest = responses.filter(r => !p.y.includes(r) && !p.m.includes(r));
    p.part = rest.map(r => ({ r, days: p.slots.filter(s => can(r, s)) })).filter(x => x.days.length); p.n = rest.filter(r => !p.part.some(x => x.r === r) && p.slots.some(s => r.answers[s.id] === 'n'));
  }
  return out.filter(p => p.y.length + p.m.length).sort((a, b) => b.y.length + b.m.length - a.y.length - a.m.length || b.y.length - a.y.length || b.part.length - a.part.length || a.slots[0].start - b.slots[0].start);
}

const EMAIL = /[^\s,;<>"'()@]+@[^\s,;<>"'()@]+\.[^\s,;<>"'()@.]+/g;
export const findEmails = text => [...new Set(text.toLowerCase().match(EMAIL) ?? [])];
export const isEmail = text => new RegExp(`^${EMAIL.source}$`).test(text);
export function parseInvitees(text, existing = []) {
  const known = new Map(existing.map(i => [i.email, i]));
  return findEmails(text).map(email => known.get(email) ?? { email, token: newId(12) });
}
