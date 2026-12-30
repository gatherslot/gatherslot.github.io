// Runs the real Code.gs against the Firestore emulator, with Google's services replaced by small stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const mails = [], hooks = [], triggers = []; let quota = 100;
// The usage tracker: script properties and one spreadsheet.
const props = new Map(), rows = []; let sheets = 0;
const range = (r, c) => ({ setValues([v]) { rows[r - 1] = Object.assign(rows[r - 1] || [], v); return this; }, setNumberFormat() { return this; }, setFontWeight() { return this; }, setWrap() { return this; }, setBackground(x) { rows[r - 1].colour = x; return this; } });
const book = { getId: () => 'book', getUrl: () => 'https://docs.google.com/spreadsheets/d/book/edit', getSheets: () => [{ getRange: range, getLastRow: () => rows.length, clear() { rows.length = 0; }, setFrozenRows() {} }] };
const ctx = vm.createContext({
  console,
  MailApp: { getRemainingDailyQuota: () => quota, sendEmail: (to, subject, body, o) => { quota--; mails.push({ to, subject, body, ...o }); } },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  ScriptApp: { getOAuthToken: () => 'owner', getProjectTriggers: () => triggers.slice(), deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1), newTrigger: name => ({ timeBased: () => ({ everyMinutes: n => ({ create: () => triggers.push(name + n) }), everyDays: () => ({ atHour: h => ({ create: () => triggers.push(name + h) }) }) }) }) },
  Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (a, s) => createHash(a).update(s).digest(), base64Encode: b => Buffer.from(b).toString('base64'), base64Decode: s => Buffer.from(s, 'base64'), newBlob: (data, type, name) => ({ data, type, name }), formatDate: (d, timeZone, f) => f === 'yyyy-MM-dd' ? new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) : f === 'Z' ? new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'longOffset' }).formatToParts(d).find(p => p.type === 'timeZoneName').value.replace(/^GMT$/, 'GMT+00:00').replace(/GMT|:/g, '') : new Intl.DateTimeFormat('en-GB', { timeZone, ...(f === 'HH:mm' ? {} : { day: 'numeric', month: 'short', year: 'numeric' }), ...(f.includes('HH') ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(d) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => { assert.equal(typeof v, 'string'); props.set(k, v); }, deleteProperty: k => props.delete(k) }) },
  SpreadsheetApp: { create: () => { sheets++; rows.length = 0; return book; }, openById: () => book },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
  UrlFetchApp: { fetch(url, o) {
    if (url.startsWith('https://hooks.')) { hooks.push({ url, ...JSON.parse(o.payload) }); return {}; }
    const args = ['-s', '--noproxy', '*', '-X', o.method.toUpperCase(), '-w', '\n%{http_code}', '-H', 'Content-Type: application/json'];
    for (const [k, v] of Object.entries(o.headers)) args.push('-H', `${k}: ${v}`);
    if (o.payload) args.push('--data-binary', o.payload);
    const out = execFileSync('curl', [...args, url], { encoding: 'utf8' }), i = out.lastIndexOf('\n');
    return { getResponseCode: () => +out.slice(i + 1), getContentText: () => out.slice(0, i) };
  } },
});
vm.runInContext(readFileSync('apps-script/Code.gs', 'utf8'), ctx);
ctx.BASE = 'http://127.0.0.1:8080/v1/projects/demo-mail/databases/(default)/documents';
ctx.ACCOUNTS = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-mail/accounts';
const now = Date.now(), H = 3600e3;
const poll = x => ({ ownerUid: 'ann', type: 'poll', title: 'Lunch https://evil.example/x', organiser: 'Ann', slots: [{ id: 's1', start: now + 90 * H, end: now + 91 * H, allDay: false }], finalIds: [], closed: false, deadline: now + 40 * H, timezone: 'Europe/London', remindAt: 0, deadlineMailAt: 0, expireAt: now + 900 * H, ...x });
const set = (id, p, s) => { ctx.write(`polls/${id}`, poll(p)); ctx.write(`polls/${id}/private/settings`, { email: 'ann@example.com', notify: true, reminders: true, webhook: '', invitees: [{ email: 'b@x.org', token: 'tb' }, { email: 'c@x.org', token: 'tc' }], ...s }); };
const queue = (id, kind, who) => ctx.write(`queue/${id}_${kind}_${who}`, { pollId: id, kind, at: Date.now() });
const run = () => { mails.length = 0; ctx.tick(); return mails.map(m => m.to); };

test('responses are combined into one notification and the queue is emptied', () => {
  set('p1', {}, { webhook: 'https://hooks.zapier.com/abc' });
  for (const n of ['Bo', 'Cy']) { ctx.write(`polls/p1/responses/${n}`, { name: n, invite: n === 'Bo' ? 'tb' : '' }); queue('p1', 'response', n); }
  assert.deepEqual(run(), ['ann@example.com']);
  assert.match(mails[0].subject, /^2 new responses/); assert.match(mails[0].body, /- Bo\n- Cy/); assert.doesNotMatch(mails[0].body, /evil/);
  assert.equal(hooks.length, 1); assert.equal(hooks[0].count, 2);
  assert.deepEqual(run(), []);
});
test('invitations go once per person, and reminders only to those still waiting', () => {
  queue('p1', 'invite', 'ann'); mails.length = 0; ctx.sendWaiting(); assert.deepEqual(mails.map(m => m.to), ['b@x.org', 'c@x.org']); const first = mails.slice();
  assert.deepEqual(run(), []); mails.push(...first);
  assert.ok(mails[0].body.includes('https://gatherslot.github.io/#/p/p1/tb')); assert.equal(mails[0].replyTo, 'ann@example.com');
  // The designed version says the same, shows no bare link, and carries the logo with it.
  const m = mails[0]; assert.match(m.htmlBody, /<a href="https:\/\/gatherslot\.github\.io\/#\/p\/p1\/tb"[^>]*>Choose your times</); assert.match(m.htmlBody, /src="cid:logo"/);
  assert.equal(m.inlineImages.logo.data.subarray(1, 4).toString(), 'PNG'); assert.doesNotMatch(m.htmlBody.replace(/<[^>]*>/g, ' '), /https?:/);
  queue('p1', 'invite', 'ann'); assert.deepEqual(run(), []);
  ctx.write('polls/p1', { remindAt: now - 1 }); assert.deepEqual(run(), ['c@x.org']); assert.deepEqual(run(), []);
  assert.equal(ctx.read('polls/p1').data.remindAt, 0); assert.equal(ctx.read('polls/p1').data.organiser, 'Ann');
});
test('someone who stopped the emails about a poll gets no more of them, and others do', () => {
  set('p7', { finalIds: ['s1'] }); queue('p7', 'invite', 'ann'); assert.deepEqual(run(), ['b@x.org', 'c@x.org']);
  assert.ok(mails[0].body.includes('Stop emails about this poll: https://gatherslot.github.io/#/stop/p7/tb')); assert.match(mails[0].htmlBody, /<a href="https:\/\/gatherslot\.github\.io\/#\/stop\/p7\/tb"[^>]*>Stop emails about this poll</);
  ctx.write('polls/p7/private/stop_tb', { at: now }); for (const kind of ['reminder', 'final', 'invite']) { queue('p7', kind, 'ann'); assert.deepEqual(run(), kind === 'invite' ? [] : ['c@x.org']); assert.equal(ctx.read(`queue/p7_${kind}_ann`), null); }
  ctx.write('polls/p7/responses/Bo', { name: 'Bo', invite: '' }); queue('p7', 'response', 'Bo'); assert.deepEqual(run(), ['ann@example.com']); assert.ok(mails[0].body.includes('Change the notifications: https://gatherslot.github.io/#/edit/p7'));
});
test('chosen time and passed deadline', () => {
  ctx.write('polls/p1', { finalIds: ['s1'], deadlineMailAt: now - 1 }); queue('p1', 'final', 'ann');
  assert.deepEqual(run().sort(), ['ann@example.com', 'b@x.org', 'c@x.org']);
  assert.match(mails.find(m => m.to === 'b@x.org').body, /has chosen a time[\s\S]*\(Europe\/London, GMT\+[01]\)/);
  assert.equal(ctx.zone(Date.UTC(2027, 0, 10), 'Asia/Kolkata'), 'Asia/Kolkata, GMT+5:30'); assert.equal(ctx.zone(Date.UTC(2027, 0, 10), 'America/New_York'), 'America/New York, GMT-5');
});
test('a booking made with an ID is named in the notification, whichever browser sent it', () => {
  set('p5', { type: 'cascade' }); ctx.write('polls/p5/responses/k7', { name: 'Pia', uid: 'g1' }); ctx.write('queue/p5_response_g1', { pollId: 'p5', kind: 'response', at: Date.now(), rid: 'k7' });
  assert.deepEqual(run(), ['ann@example.com']); assert.match(mails[0].body, /- Pia/);
});
test('large lists have no cap of their own and continue when Google allows more', () => {
  const invitees = Array.from({ length: 130 }, (_, i) => ({ email: `u${i}@x.org`, token: `t${i}` }));
  set('p2', { ownerUid: 'bulk', site: 'https://kurtmarais.github.io/gatherslot/', finalIds: ['s1'] }, { invitees });
  quota = 100; queue('p2', 'invite', 'bulk'); assert.equal(run().length, 100); assert.match(mails[0].body, /kurtmarais\.github\.io\/gatherslot\/#/); assert.equal(run().length, 0);
  quota = 100; assert.deepEqual(run(), invitees.slice(100).map(i => i.email));
  // The chosen time reaches everyone exactly once, even across two days, and can be sent again on request.
  quota = 100; queue('p2', 'final', 'bulk'); const first = run(); quota = 100; assert.equal(new Set([...first, ...run()]).size, 130); assert.equal(run().length, 0);
  queue('p2', 'final', 'bulk'); assert.equal(run().length, 70);
  quota = 1; queue('p1', 'response', 'Bo'); assert.deepEqual(run(), ['ann@example.com']); // Notifications go first.
});
test('names and titles cannot add code or links to an email', () => {
  set('p4', { ownerUid: 'eve', title: '<b>Hi</b> https://evil.example', organiser: '<img src=x>' }); quota = 100; queue('p4', 'invite', 'eve'); run();
  const m = mails.find(x => x.htmlBody.includes('/p4/')).htmlBody; assert.match(m, /&lt;b&gt;Hi/); assert.doesNotMatch(m, /<b>|<img src=x|evil/);
});
test('links never point to an address outside the list', () => { assert.equal(ctx.site({ site: 'https://evil.example/' }), 'https://gatherslot.github.io/'); });
test('organisers get the links of their poll, without anything they wrote if they have no account, and at most three times a day', () => {
  const secret = 'a1B2'.repeat(8), ask = (id, email, at = Date.now()) => ctx.write(`queue/${id}_links_g1`, { pollId: id, kind: 'links', email, at: new Date(at).toISOString() }), waiting = id => !!ctx.read(`queue/${id}_links_g1`);
  set('k1', { keyed: true, title: 'Buy now', organiser: 'Spam' }, { email: '', invitees: [] }); ctx.write('polls/k1/private/key', { key: secret });
  quota = 40; ask('k1', 'me@x.org'); assert.deepEqual(run(), []); assert.ok(waiting('k1')); quota = 100; assert.deepEqual(run(), ['me@x.org']); assert.ok(!waiting('k1'));
  const m = mails[0]; for (const t of [m.body, m.htmlBody]) { assert.ok(t.includes(`https://gatherslot.github.io/#/m/k1/${secret}`)); assert.ok(t.includes('https://gatherslot.github.io/#/p/k1')); } assert.doesNotMatch(m.subject + m.body + m.htmlBody, /Buy now|Spam/);
  for (const [k, v] of props) assert.ok(!`${k}${v}`.includes('me@x.org'));
  ask('k1', 'ME@x.org'); assert.equal(run().length, 1); ask('k1', 'me@x.org'); assert.equal(run().length, 1); ask('k1', 'me@x.org'); assert.deepEqual(run(), []); assert.ok(!waiting('k1')); ask('k1', 'other@x.org'); assert.deepEqual(run(), []);
  // With an account the link holds no secret. Each stage of a cascading booking has its own link, and there is none before the first one opens.
  set('k2', { title: 'Visit', type: 'cascade', stage: 'st1' }); ask('k2', 'ann@example.com'); assert.equal(run().length, 1); assert.match(mails[0].body, /Visit/); assert.match(mails[0].body, /#\/m\/k2\n/); assert.ok(mails[0].body.includes('#/p/k2/st1'));
  ctx.write('polls/k2', { stage: '' }); ask('k2', 'ann@example.com'); run(); assert.ok(!mails[0].body.includes('#/p/'));
  ask('gone', 'x@x.org'); assert.deepEqual(run(), []); assert.ok(!waiting('gone')); ask('k2', 'late@x.org', Date.now() - 25 * H); assert.deepEqual(run(), []); assert.ok(!waiting('k2'));
  const day = [...props.keys()].find(k => k.startsWith('links ')); props.set(day, '{"all":30}'); ask('k2', 'new@x.org'); assert.deepEqual(run(), []); props.delete(day);
});
test('expired polls are deleted with everything in them', () => {
  set('p3', { expireAt: now - 1 }); ctx.write('polls/p3/responses/a', { name: 'A' }); ctx.write('polls/p3/claims/s1__0', { rid: 'a' });
  for (const l of ['tickets', 'people', 'tally', 'allocated']) ctx.write(`polls/p3/${l}/a`, { name: 'A' });
  run(); for (const p of ['', '/responses/a', '/claims/s1__0', '/private/settings', '/tickets/a', '/people/a', '/tally/a', '/allocated/a']) assert.equal(ctx.read(`polls/p3${p}`), null);
  assert.ok(ctx.read('polls/p1'));
});
test('a new organiser gets a designed confirmation email, unless little of the allowance is left', () => {
  const id = `new${now}`, email = `${id}@x.org`; ctx.call('post', '', { localId: id, email }, ctx.ACCOUNTS);
  const ask = at => ctx.write(`queue/verify_${id}`, { kind: 'verify', at: new Date(at).toISOString() }), waiting = () => !!ctx.read(`queue/verify_${id}`);
  quota = 40; ask(Date.now()); assert.deepEqual(run(), []); assert.ok(waiting());
  quota = 100; assert.deepEqual(run(), [email]); assert.ok(!waiting());
  assert.match(mails[0].htmlBody, /<a href="https:\/\/gatherslot\.github\.io\/\?mode=verifyEmail&amp;oobCode=[^"&]+"[^>]*>Confirm my address</); assert.match(mails[0].htmlBody, /src="cid:logo"/);
  ask(Date.now() - 2 * H); assert.deepEqual(run(), []); assert.ok(!waiting());
});
test('a forgotten password gets a designed email, at most three a day, and nothing for unknown addresses', () => {
  const id = `pw${now}`, email = `${id}@x.org`; ctx.call('post', '', { localId: id, email, password: 'some plain words' }, ctx.ACCOUNTS);
  const ask = address => ctx.write('queue/reset_guest', { kind: 'reset', email: address, at: new Date().toISOString() });
  quota = 100; ask(`nobody${now}@x.org`); assert.deepEqual(run(), []); assert.equal(ctx.read('queue/reset_guest'), null);
  for (let i = 0; i < 3; i++) { ask(email); assert.deepEqual(run(), [email]); }
  assert.match(mails[0].htmlBody, /<a href="https:\/\/gatherslot\.github\.io\/\?mode=resetPassword&amp;oobCode=[^"&]+"[^>]*>Choose a new password</);
  ask(email); assert.deepEqual(run(), []); assert.equal(ctx.read('queue/reset_guest'), null);
});
test('setup leaves one short and one full schedule, and stops with an error if the database is out of reach', () => {
  ctx.setup(); ctx.setup(); assert.deepEqual(triggers, ['sendWaiting1', 'tick5', 'daily9']);
  const fetch = ctx.UrlFetchApp.fetch; triggers.length = 0;
  ctx.UrlFetchApp.fetch = () => ({ getResponseCode: () => 403, getContentText: () => 'no access' });
  assert.throws(() => ctx.setup(), /Firestore 403/);
  ctx.UrlFetchApp.fetch = () => ({ getResponseCode: () => 404, getContentText: () => '' });
  assert.throws(() => ctx.setup(), /No Firestore database/);
  ctx.UrlFetchApp.fetch = fetch; assert.deepEqual(triggers, []);
});
test('the usage tracker adds one line a day and warns the owner once when a limit comes near', () => {
  const people = [['org', { email: `o${now}@x.org` }], ['guest1', {}], ['guest2', {}]];
  const before = ctx.countPeople(0, 1); for (const [id, x] of people) ctx.call('post', '', { localId: id + now, ...x }, ctx.ACCOUNTS);
  const after = ctx.countPeople(now - H, Date.now() + H);
  assert.equal(after.organisers - before.organisers, 1); assert.equal(after.respondents - before.respondents, 2);
  assert.ok(after.fresh >= 3); assert.ok(after.active >= 3);
  const start = Date.parse(ctx.quotaDay(now) + 'T12:00:00Z') - 86400e3, day = ctx.quotaDay(start);
  props.clear(); rows.length = 0; sheets = 0; quota = 100; mails.length = 0;
  props.set(`sent ${day}`, '12'); props.set(`answers ${day}`, '300');
  ctx.daily(); assert.equal(sheets, 1); assert.equal(rows.length, 2); assert.equal(rows[1][0], day); assert.deepEqual([...rows[1].slice(5)], [300, 12, 0.12]); assert.equal(mails.length, 0);
  // A second run on the same day replaces the line. 60% of the answers gives one warning, not two.
  props.set(`answers ${day}`, '3000'); ctx.daily(); ctx.daily(); assert.equal(sheets, 1); assert.equal(rows.length, 2); assert.equal(rows[1][7], 0.6); assert.equal(rows[1].colour, '#f9dc8c');
  assert.deepEqual(mails.map(m => m.to), ['owner@example.com']); assert.match(mails[0].subject, /60%/); assert.match(mails[0].body, /3000 answers/);
  // The warning itself is counted as an email of today, and so is an answer once its message is handled.
  const today = ctx.quotaDay(Date.now()); assert.equal(props.get(`sent ${today}`), '1');
  set('p9', {}, { notify: false }); queue('p9', 'response', 'Bo'); queue('p9', 'response', 'Cy'); run(); assert.equal(props.get(`answers ${today}`), '2');
  // A spreadsheet from the first version keeps its place and gets the new columns.
  props.set('columns', '1'); rows.push(['old']); ctx.daily(); assert.equal(sheets, 1); assert.equal(rows.length, 2); assert.equal(rows[0].length, 8); assert.equal(rows[1].length, 8);
  props.set('lastDay', 'earlier'); ctx.daily(); assert.equal(rows.length, 3); assert.ok(!JSON.stringify(rows).includes('@'));
});
