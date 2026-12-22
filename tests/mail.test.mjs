// Runs the real Code.gs against the Firestore emulator, with Google's services replaced by small stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const mails = [], hooks = [], props = {}; let quota = 100;
const ctx = vm.createContext({
  console,
  MailApp: { getRemainingDailyQuota: () => quota, sendEmail: (to, subject, body, o) => { quota--; mails.push({ to, subject, body, ...o }); } },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
  ScriptApp: { getOAuthToken: () => 'owner' },
  Utilities: { formatDate: (d, timeZone, f) => new Intl.DateTimeFormat('en-GB', { timeZone, ...(f === 'HH:mm' ? {} : { day: 'numeric', month: 'short', year: 'numeric' }), ...(f.includes('HH') ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(d) },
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
const now = Date.now(), H = 3600e3;
const poll = x => ({ ownerUid: 'ann', type: 'poll', title: 'Lunch https://evil.example/x', organiser: 'Ann', slots: [{ id: 's1', start: now + 90 * H, end: now + 91 * H, allDay: false }], finalIds: [], closed: false, deadline: now + 40 * H, timezone: 'Europe/London', remindAt: 0, deadlineMailAt: 0, expireAt: now + 900 * H, ...x });
const set = (id, p, s) => { ctx.write(`polls/${id}`, poll(p)); ctx.write(`polls/${id}/private/settings`, { email: 'ann@example.com', notify: true, reminders: true, webhook: '', invitees: [{ email: 'b@x.org', token: 'tb' }, { email: 'c@x.org', token: 'tc' }], ...s }); };
const queue = (id, kind, who) => ctx.write(`queue/${id}_${kind}_${who}`, { pollId: id, kind });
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
  queue('p1', 'invite', 'ann'); assert.deepEqual(run(), ['b@x.org', 'c@x.org']);
  assert.match(mails[0].body, /#\/p\/p1\/tb/); assert.equal(mails[0].replyTo, 'ann@example.com');
  queue('p1', 'invite', 'ann'); assert.deepEqual(run(), []);
  ctx.write('polls/p1', { remindAt: now - 1 }); assert.deepEqual(run(), ['c@x.org']); assert.deepEqual(run(), []);
  assert.equal(ctx.read('polls/p1').data.remindAt, 0); assert.equal(ctx.read('polls/p1').data.organiser, 'Ann');
});
test('chosen time and passed deadline', () => {
  ctx.write('polls/p1', { finalIds: ['s1'], deadlineMailAt: now - 1 }); queue('p1', 'final', 'ann');
  assert.deepEqual(run().sort(), ['ann@example.com', 'b@x.org', 'c@x.org']);
  assert.match(mails.find(m => m.to === 'b@x.org').body, /has chosen a time[\s\S]*Europe\/London/);
});
test('daily limits hold work back instead of losing it', () => {
  set('p2', { ownerUid: 'bulk' }, { invitees: Array.from({ length: 45 }, (_, i) => ({ email: `u${i}@x.org`, token: `t${i}` })) });
  queue('p2', 'invite', 'bulk'); assert.equal(run().length, 40); assert.equal(run().length, 0);
  props.used = '{}'; assert.equal(run().length, 5); assert.equal(run().length, 0);
  quota = 0; queue('p1', 'response', 'Bo'); assert.equal(run().length, 0); quota = 5; assert.equal(run().length, 1);
});
test('expired polls are deleted with everything in them', () => {
  set('p3', { expireAt: now - 1 }); ctx.write('polls/p3/responses/a', { name: 'A' }); ctx.write('polls/p3/claims/s1__0', { rid: 'a' });
  run(); for (const p of ['', '/responses/a', '/claims/s1__0', '/private/settings']) assert.equal(ctx.read(`polls/p3${p}`), null);
  assert.ok(ctx.read('polls/p1'));
});
