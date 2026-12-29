process.env.TZ = 'Europe/Amsterdam';
import test from 'node:test';
import assert from 'node:assert/strict';
const S = await import('../js/slots.js');
const at = s => new Date(s).getTime();
const slot = (id, a, b, x) => ({ id, start: at(a), end: at(b), ...x });

test('moved slots get a new id and unchanged slots keep theirs', () => {
  const a = slot('a', '2027-01-04T09:00', '2027-01-04T10:00'), b = slot('b', '2027-01-04T11:00', '2027-01-04T12:00');
  const out = S.reconcileIds([a, b], [{ ...a, start: b.start, end: b.end }, { ...b, start: a.start, end: a.end }, slot('c', '2027-01-05T09:00', '2027-01-05T10:00')]);
  assert.deepEqual(out.map(s => s.id), ['a', 'b', 'c']); // Swapped times map back to the original answers.
  const moved = S.reconcileIds([a], [{ ...a, end: a.end + 1 }]);
  assert.notEqual(moved[0].id, 'a');
  assert.equal(S.reconcileIds([], [a, { ...a, id: 'z' }]).length, 1);
});
test('wall time keeps the clock reading over a daylight-saving change and converts back exactly', () => {
  const tz = 'Europe/Amsterdam', start = Date.UTC(2027, 2, 25, 8); // 09:00 in winter time
  const later = S.shiftDays({ start: S.toWall(start, tz), end: S.toWall(start + S.HOUR, tz) }, 7);
  assert.equal(S.fromWall(later.start, tz), Date.UTC(2027, 3, 1, 7)); // 09:00 in summer time
  for (const z of [tz, 'America/St_Johns', 'Asia/Kathmandu', 'Pacific/Kiritimati', 'UTC'])
    for (let d = 0; d < 365; d += 7) { const t = Date.UTC(2027, 0, 1 + d, 13, 15); assert.equal(S.fromWall(S.toWall(t, z), z), t); }
});
test('a time follows the clocks of each zone, also in the weeks in which only one of them has changed', () => {
  const read = (day, zone) => S.toField(S.fromField(`${day}T15:00`, 'Europe/London'), zone).slice(11);
  assert.deepEqual(['2027-03-10', '2027-03-20', '2027-03-30', '2027-10-20', '2027-11-03', '2027-11-10'].map(d => read(d, 'America/New_York')), ['10:00', '11:00', '10:00', '10:00', '11:00', '10:00']);
  assert.deepEqual(['2027-03-20', '2027-03-30'].map(d => read(d, 'Africa/Johannesburg')), ['17:00', '16:00']);
});
test('conversion is offered only when the clocks differ', () => {
  const s = [{ start: Date.UTC(2027, 0, 5, 9), end: Date.UTC(2027, 0, 5, 10) }];
  assert.ok(S.sameClock(s, 'Europe/Amsterdam', 'Europe/Paris')); assert.ok(!S.sameClock(s, 'Europe/Amsterdam', 'Europe/London'));
});
test('copied polls move to the future in whole weeks', () => {
  const now = at('2027-01-20T12:00');
  assert.equal(S.weeksToFuture([slot('a', '2027-01-04T09:00', '2027-01-04T10:00')], now), 3);
  assert.equal(S.weeksToFuture([slot('a', '2027-02-04T09:00', '2027-02-04T10:00')], now), 0);
});
test('reminder timing', () => {
  const n = 1e12;
  assert.equal(S.reminderTime(n + 6 * S.DAY, n), n + 4 * S.DAY);
  assert.equal(S.reminderTime(n + 3 * S.DAY, n), n + 1.5 * S.DAY);
  assert.equal(S.reminderTime(n + S.DAY, n), 0); assert.equal(S.reminderTime(null, n), 0);
});
test('days are grouped in the viewer time zone, and whole days never shift', () => {
  const late = { id: 'a', start: Date.UTC(2027, 0, 4, 23), end: Date.UTC(2027, 0, 5, 0) }, all = { id: 'b', start: Date.UTC(2027, 0, 4), end: Date.UTC(2027, 0, 5), allDay: true };
  assert.deepEqual(S.groupByDay([late, all], 'Asia/Tokyo').map(d => d.key), ['2027-01-04', '2027-01-05']);
  assert.equal(S.dayKey(all, 'Pacific/Honolulu'), '2027-01-04');
  assert.equal(S.fmtTime(late, 'UTC'), '23:00 to 00:00');
  assert.match(S.fmtTime({ ...late, end: late.end + S.HOUR }, 'UTC'), /next day/);
});
test('ranking and totals', () => {
  const sl = [slot('a', '2027-01-04T09:00', '2027-01-04T10:00'), slot('b', '2027-01-05T09:00', '2027-01-05T10:00')];
  const r = [{ answers: { a: 'm', b: 'y' } }, { answers: { a: 'y', b: 'y' } }, { answers: { a: 'n' } }];
  assert.equal(S.ranked(sl, r)[0].slot.id, 'b');
  assert.deepEqual(S.tally(sl, r).get('a'), { y: 1, m: 1, n: 1, w: 0, none: 0 });
});
test('CSV quotes, line breaks and formula injection', () => {
  const csv = S.toCsv([['=HYPERLINK("x")', 'a,b', 'c\nd', 3]]);
  assert.equal(csv, '\ufeff"\'=HYPERLINK(""x"")","a,b","c\nd",3');
});
test('calendar file escapes text and folds long lines', () => {
  const p = { id: 'p', title: 'Tea; cake, talk', description: 'é'.repeat(100), location: 'Room 1' };
  const ics = S.toIcs(p, [slot('a', '2027-01-04T09:00', '2027-01-04T10:00')], 'https://x.y');
  assert.match(ics, /SUMMARY:Tea\\; cake\\, talk/); assert.match(ics, /DTSTART:20270104T080000Z/);
  assert.ok(ics.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75));
  assert.ok(ics.replaceAll('\r\n ', '').includes('é'.repeat(100)));
});
test('invited addresses keep their link when the list is edited', () => {
  const [a] = S.parseInvitees('A@x.org'); assert.equal(a.email, 'a@x.org');
  const next = S.parseInvitees('Bo <b@x.org>, a@x.org; a@x.org', [a]);
  assert.equal(next.length, 2); assert.equal(next[1].token, a.token);
});
test('ids', () => { assert.match(S.newId(22), /^[A-Za-z0-9]{22}$/); assert.notEqual(S.newId(22), S.newId(22)); });
test('week calendar: zones, overlaps, midnight, clock changes and whole days', () => {
  const u = (id, a, b, x) => ({ id, start: Date.parse(`${a}Z`), end: Date.parse(`${b}Z`), ...x });
  const slots = [u('a', '2027-01-04T09:00', '2027-01-04T10:30'), u('b', '2027-01-04T10:00', '2027-01-04T11:00'), u('c', '2027-01-04T11:00', '2027-01-04T12:00'), u('d', '2027-01-06T23:00', '2027-01-07T01:00'), u('e', '2027-01-12T00:00', '2027-01-13T00:00', { allDay: true })];
  const w = S.weekLayout(slots, 'UTC'), day = d => new Date(d.date).toISOString().slice(0, 10);
  assert.deepEqual(w.weeks.map(x => x.map(day)), [['2027-01-04', '2027-01-06', '2027-01-07'], ['2027-01-12']]);
  assert.deepEqual(w.weeks[0][0].timed.map(t => [t.slot.id, t.lane, t.lanes]), [['a', 0, 2], ['b', 1, 2], ['c', 0, 1]]);
  assert.deepEqual([w.weeks[0][1].timed[0].to, w.weeks[0][2].timed[0].from, w.weeks[0][2].timed[0].to], [24, 0, 1]);
  assert.deepEqual([w.from, w.to, w.weeks[1][0].allDay.length], [0, 24, 1]);
  assert.equal(S.weekLayout(slots.slice(0, 1), 'Asia/Tokyo').weeks[0][0].timed[0].from, 18);
  const back = S.weekLayout([u('x', '2027-10-31T00:30', '2027-10-31T01:15')], 'Europe/Amsterdam').weeks[0][0].timed[0];
  assert.deepEqual([back.from, back.to], [2.5, 3.25]); // 02:30 to 02:15 on the clock, 45 minutes in fact.
});
test('time zones show their offset on the dates of the poll', () => {
  const at = (...d) => d.map(x => ({ start: Date.parse(x), end: Date.parse(x) + S.HOUR }));
  assert.equal(S.zoneName('Europe/London', at('2027-01-10T09:00Z')), 'Europe/London (GMT+0)'); assert.equal(S.zoneName('Europe/London', at('2027-07-10T09:00Z')), 'Europe/London (GMT+1)');
  assert.equal(S.zoneName('Asia/Kolkata', at('2027-01-10T09:00Z')), 'Asia/Kolkata (GMT+5:30)'); assert.equal(S.zoneName('America/New_York', at('2027-01-10T09:00Z')), 'America/New York (GMT-5)');
  assert.equal(S.zoneName('Europe/London', at('2027-11-05T09:00Z', '2027-10-20T09:00Z')), 'Europe/London (GMT+1, then GMT+0)');
  assert.match(S.zoneName('UTC'), /^UTC \(GMT\+0\)$/);
});
test('rankings: order, points and rows', () => {
  const p = { type: 'rank', rankBy: 'list', slots: ['a', 'b', 'c'].map((id, i) => slot(id, `2027-01-0${4 + i}T09:00`, `2027-01-0${4 + i}T10:00`)) };
  assert.deepEqual(S.orderOf(p, { a: 4, c: 1, gone: 2, b: 'n' }), ['c', 'a']); assert.deepEqual([1, 2, 3, 4, 11, 21].map(S.nth), ['1st', '2nd', '3rd', '4th', '11th', '21st']);
  const r = [{ name: 'Bo', answers: { a: 1, b: 2, c: 'n' }, reasons: { c: '=1+1' } }, { name: 'Cy', answers: { b: 1 } }];
  assert.deepEqual(S.rankScores(p, r).map(x => [x.slot.id, x.points, x.firsts, x.no]), [['b', 5, 1, 0], ['a', 3, 1, 0], ['c', 0, 0, 1]]);
  const rows = S.resultRows(p, r, 'UTC'); assert.deepEqual(rows[1].slice(0, 5), ['Bo', 1, 2, S.CANT, '=1+1']); assert.deepEqual(rows[3].slice(0, 4), ['Points', 3, 5, 0]); assert.ok(rows.every(x => x.length === rows[0].length)); assert.match(S.toCsv(rows), /,'=1\+1,/);
  assert.equal(S.placesIn({ ...p, rankBy: 'podium', slots: [...p.slots, p.slots[0]] }), 3); assert.equal(S.rankScores({ ...p, rankBy: 'podium' }, [])[0].slot.id, 'a');
});
test('grid: for times on more than one day, one table per week, in any zone', () => {
  const on = (d, h, x) => slot(`${d}-${h}`, `2027-01-${d}T${h}:00`, `2027-01-${d}T${Number(h) + 1}:00`, x), ids = w => w.rows.map(r => r.map(s => s?.id ?? '-').join(' '));
  const g = S.dayGrid([on('05', 14), on('04', 10), on('04', 14), on('06', 14), on('11', 10), on('12', 10)], 'UTC');
  assert.deepEqual(g.map(ids), [['04-10 - -', '04-14 05-14 06-14'], ['11-10 12-10']]); assert.deepEqual(g[0].days.map(d => d.key), ['2027-01-04', '2027-01-05', '2027-01-06']);
  assert.equal(S.dayGrid([on('04', 10), on('04', 14)], 'UTC'), null); // One day.
  assert.deepEqual(ids(S.dayGrid([on('04', 10), on('04', 14), on('06', 11)], 'UTC')[0]), ['04-10 -', '- 06-11', '04-14 -']); // Nothing comes back.
  assert.equal(S.dayGrid([on('04', 10), on('11', 10)], 'UTC').length, 2); // Only in another week.
  assert.equal(S.dayGrid([on('04', 10), on('05', 10), on('04', 12), on('05', 13), on('06', 14), on('07', 15), on('08', 16)], 'UTC')[0].rows.length, 6); // Mostly empty.
  assert.equal(S.dayGrid([on('04', 10), { ...on('04', 10), id: 'twin' }, on('05', 10)], 'UTC'), null);
  assert.deepEqual(ids(S.dayGrid([on('04', 10, { label: 'A' }), { ...on('04', 10, { label: 'B' }), id: 'b' }, on('05', 10, { label: 'A' })], 'UTC')[0]), ['04-10 05-10', 'b -']);
  assert.equal(S.dayGrid([on('04', 22), on('05', 22)], 'Asia/Tokyo')[0].days[0].key, '2027-01-05');
});

test('allocation: every method gives as many people as possible a time, and each keeps its promise', async () => {
  const { METHODS, assign, byTurn } = await import('../js/assign.js'); let q = 7; const rand = n => (q = q * 48271 % 2147483647) % n;
  const every = (people, spaces) => { const out = []; const go = (i, got, room) => { if (i === people.length) return out.push([...got]); go(i + 1, [...got, null], room); room.forEach((n, j) => { if (n && people[i][j]) go(i + 1, [...got, j], room.with(j, n - 1)); }); }; go(0, [], spaces); return out; };
  for (let round = 0; round < 60; round++) {
    const m = 2 + rand(3), people = Array.from({ length: 2 + rand(3) }, () => { const l = Array.from({ length: m }, (_, j) => j).sort(() => rand(2) - .5), r = Array(m).fill(null); l.slice(0, 1 + rand(m)).forEach((j, i) => { r[j] = i + 1; }); return r; }), spaces = Array.from({ length: m }, () => rand(3));
    const ranks = got => got.map((j, i) => (j === null ? 0 : people[i][j])).filter(Boolean), all = every(people, spaces), most = Math.max(...all.map(g => ranks(g).length)), full = all.filter(g => ranks(g).length === most);
    const cost = g => ranks(g).reduce((a, r) => a + (r - 1) ** 2, 0), counts = g => Array.from({ length: m }, (_, k) => String(ranks(g).filter(r => r === k + 1).length)).join(), low = g => Math.max(0, ...ranks(g));
    for (const k in METHODS) { const g = assign(people, spaces, k, 5); g.forEach((j, i) => assert.ok(j === null || people[i][j])); spaces.forEach((n, j) => assert.ok(g.filter(x => x === j).length <= n)); if (!byTurn(k)) assert.equal(ranks(g).length, most, k); }
    assert.equal(cost(assign(people, spaces, 'fit')), Math.min(...full.map(cost))); assert.equal(counts(assign(people, spaces, 'first')), full.map(counts).sort().at(-1)); assert.equal(low(assign(people, spaces, 'fair')), Math.min(...full.map(low)));
  }
  // Large polls stay exact, where ordinary numbers would lose the last digits.
  const many = Array.from({ length: 120 }, (_, i) => Array.from({ length: 30 }, (_, j) => (i + j) % 30 + 1)), got = assign(many, Array(30).fill(4), 'first'); assert.ok(got.every((j, i) => many[i][j] === 1));
  assert.deepEqual(assign([[1], [1]], [Infinity], 'fit'), [0, 0]);
});
test('dates in a row become one period, and calendar links carry the right times', async () => {
  const D = await import('../js/slots.js'), U = d => Date.UTC(2027, 6, d), day = d => ({ id: `d${d}`, start: U(d), end: U(d + 1), allDay: true });
  assert.deepEqual(D.periods([day(3), day(1), day(2), day(5)]).map(p => [p.start, p.end]), [[U(1), U(4)], [U(5), U(6)]]);
  const poll = { title: 'Trip & tour', description: '', location: 'Bo+Co', timezone: 'UTC' }, [google, outlook, work, yahoo] = D.calendarLinks(poll, D.periods([day(1), day(2)])[0], 'https://x.test/#/p/1', ['a+b@example.com']).map(l => new URL(l[1]).searchParams);
  assert.equal(google.get('dates'), '20270701/20270703'); assert.equal(google.get('add'), 'a+b@example.com'); assert.equal(outlook.get('enddt'), '2027-07-03'); assert.equal(outlook.get('to'), 'a+b@example.com'); assert.equal(work.get('subject'), 'Trip & tour'); assert.equal(yahoo.get('et'), '20270702'); assert.equal(yahoo.get('inv_list'), 'a+b@example.com');
  // Yahoo takes times as they are on the clock of the device.
  const at = { id: 'a', start: Date.UTC(2027, 6, 1, 9), end: Date.UTC(2027, 6, 1, 10) }, y = new URL(D.calendarLinks(poll, at, '')[3][1]).searchParams, z = new Date(at.start), two = n => String(n).padStart(2, '0'); assert.equal(y.get('st'), `202707${two(z.getDate())}T${two(z.getHours())}0000`);
});
test('spreadsheets are read with commas, semicolons or tabs, and quotation marks', async () => {
  const { parse } = await import('../js/spreadsheet.js'); assert.deepEqual(parse('\ufeffName;ID\r\n"Lee; Jo";7\r\n;\r\n'), [['Name', 'ID'], ['Lee; Jo', '7']]); assert.deepEqual(parse('a\t"b ""c"""\n', '\t'), [['a', 'b "c"']]);
});
test('waiting list: free spaces go to those who wait, in order', () => {
  const s = { ...slot('a', '2027-01-04T09:00', '2027-01-04T10:00'), places: 2 }, poll = { waitlist: 'first', slots: [s] }, c = (n, rid) => ({ slot: 'a', n, rid }), w = (rid, at) => ({ slot: 'a', rid, at }), wait = [w('z', 2), w('y', 1)];
  assert.deepEqual(S.queueOf('a', [], wait).map(x => x.rid), ['y', 'z']);
  assert.equal(S.spacesLeft(poll, s, [c(0, 'a')], wait, 'new'), 0); assert.equal(S.spacesLeft(poll, s, [c(0, 'a')], wait, 'y'), 1); assert.equal(S.spacesLeft(poll, s, [c(0, 'a')], wait, 'z'), 0);
  assert.equal(S.spacesLeft({ ...poll, waitlist: 'choose' }, s, [], wait, 'new'), 0); assert.equal(S.spacesLeft({ ...poll, waitlist: '' }, s, [c(0, 'a')], wait, 'new'), 1); assert.equal(S.spacesLeft(poll, { ...s, places: null }, [], wait), null);
  assert.deepEqual(S.dueSpaces(poll, [c(0, 'a')], wait).map(x => x.rid), ['y']);
  assert.equal(S.settled(poll, { id: 'y', answers: { a: 'w' } }, [c(1, 'y')]).answers.a, 'y'); assert.equal(S.settled(poll, { id: 'z', answers: { a: 'w' } }, [c(1, 'y')]).answers.a, 'w');
});
test('proposals read well and weekly ones repeat in calendars', () => {
  const days = { id: 'd', allDay: true, start: Date.UTC(2027, 6, 9), end: Date.UTC(2027, 6, 12) }, week = { ...slot('w', '2027-07-06T18:00', '2027-07-06T19:00'), weekly: true }, poll = { id: 'p', title: 'T', timezone: 'Europe/London', slots: [] };
  assert.match(S.fmtSlot(days, 'UTC'), /9 Jul 2027 to .*11 Jul 2027/); assert.match(S.fmtSlot(week, 'UTC'), /^Every Tuesday, 16:00 to 17:00, from/); assert.equal(S.labelOf(days, 'UTC'), 'Fri 9 Jul to Sun 11 Jul');
  const ics = S.toIcs(poll, [week], 'https://x/'); assert.match(ics, /RRULE:FREQ=WEEKLY/); assert.match(ics, /DTSTART;TZID=Europe\/London:20270706T/);
  assert.match(S.calendarLinks(poll, week, 'https://x/')[0][1], /recur=RRULE/);
  assert.deepEqual(S.withProposals({ ...poll, slots: [week] }, [week, days]).slots.map(s => s.id), ['w', 'd']);
});

test('a hex code is read with or without #, and the colour selector gives back the same colour', async () => {
  const { fromHsv, toHex, toHsv } = await import('../js/colour.js');
  assert.deepEqual(['#1f6b4a', '1F6B4A', ' abc ', '1f6b', 'green', ''].map(toHex), ['#1f6b4a', '#1f6b4a', '#aabbcc', null, null, null]);
  for (let n = 0; n < 0xffffff; n += 4999) { const c = `#${n.toString(16).padStart(6, '0')}`; assert.equal(fromHsv(...toHsv(c)), c); }
});

test('a date finder ranks periods of the needed length by who can attend all of it', async () => {
  const { bestRuns, DAY } = await import('../js/slots.js'), slots = Array.from({ length: 14 }, (_, i) => ({ id: `d${i}`, start: Date.UTC(2027, 2, i + 1), end: Date.UTC(2027, 2, i + 1) + DAY, allDay: true })), at = d => slots[d - 1].id;
  const who = (id, yes, maybe = [], no = []) => ({ id, name: id, answers: Object.fromEntries([...yes.map(d => [at(d), 'y']), ...maybe.map(d => [at(d), 'm']), ...no.map(d => [at(d), 'n'])]) }), days = p => p.slots.map(s => slots.indexOf(s) + 1);
  // Five people are there on Friday the 5th and four on the whole weekend: the weekend comes first, with the fifth person for part of it.
  const all = [who('a', [5, 6, 7]), who('b', [5, 6, 7]), who('c', [5, 6, 7]), who('d', [5, 6], [7]), who('e', [5], [], [6, 7])], runs = bestRuns({ slots }, all, 3), [p] = runs;
  assert.deepEqual(days(p), [5, 6, 7]); assert.equal(p.y.length, 3); assert.deepEqual(p.m.map(r => r.id), ['d']); assert.deepEqual(p.part.map(x => [x.r.id, x.days.length]), [['e', 1]]); assert.equal(runs.length, 1);
  // Overlapping periods that suit the same people are one entry.
  const long = bestRuns({ slots }, [who('a', [2, 3, 4, 5, 6]), who('b', [4, 5, 6], [], [2])], 3); assert.deepEqual(long.map(days), [[4, 5, 6], [2, 3, 4, 5]]); assert.deepEqual(long[1].part.map(x => x.days.length), [2]);
  assert.deepEqual(bestRuns({ slots }, [who('a', [1, 3, 5])], 2), []);
});
