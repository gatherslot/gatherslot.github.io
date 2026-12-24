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
  assert.deepEqual(S.tally(sl, r).get('a'), { y: 1, m: 1, n: 1, none: 0 });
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
test('day grid: for times on more than one day, one table per week, in any zone', () => {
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
