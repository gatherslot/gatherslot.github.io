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
