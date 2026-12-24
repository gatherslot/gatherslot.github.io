import test, { after, before } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails as no, assertSucceeds as yes, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

const P = 'pollpollpollpollpoll01', now = Date.now();
const poll = (x = {}) => ({ ownerUid: 'ann', type: 'poll', title: 'T', description: '', location: '', organiser: 'Ann', slots: [{ id: 's1', start: now, end: now + 1 }], finalIds: [], caps: {}, showResponses: false, comments: true, closed: false, deadline: null, colour: '#112233', logo: '', timezone: 'UTC', site: 'https://gatherslot.github.io/', ...x });
const settings = (x = {}) => ({ email: 'ann@example.com', notify: true, reminders: true, webhook: '', invitees: [], ...x });
const answer = (uid, x = {}) => ({ uid, name: 'N', answers: { s1: 'y' }, comment: '', invite: '', updatedAt: serverTimestamp(), ...x });
let env, ann, eve, g1, g2, anyone;
const seed = (id, data) => env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'polls', id), data));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') } });
  await env.clearFirestore();
  const google = id => env.authenticatedContext(id, { email: `${id}@example.com`, firebase: { sign_in_provider: 'google.com' } }).firestore();
  const guest = id => env.authenticatedContext(id, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  [ann, eve, g1, g2, anyone] = [google('ann'), google('eve'), guest('g1'), guest('g2'), env.unauthenticatedContext().firestore()];
});
after(() => env.cleanup());

test('organiser saves a poll with its settings; guests and impostors cannot', async () => {
  const save = (db, id, p, s) => { const b = writeBatch(db); b.set(doc(db, 'polls', id), p); b.set(doc(db, 'polls', id, 'private', 'settings'), s); return b.commit(); };
  await yes(save(ann, P, poll(), settings()));
  await yes(save(ann, P, poll({ title: 'T2' }), settings()));
  await no(save(eve, P, poll({ ownerUid: 'eve' }), settings({ email: 'eve@example.com' })));
  await no(save(eve, 'x'.repeat(22), poll(), settings()));
  await no(save(ann, 'y'.repeat(22), poll(), settings({ email: 'victim@example.com' })));
  await no(save(ann, 'y'.repeat(22), poll(), settings({ webhook: 'https://evil.example/' })));
  await no(save(ann, 'short', poll(), settings()));
  await no(setDoc(doc(g1, 'polls', 'z'.repeat(22)), poll({ ownerUid: 'g1' })));
  await no(save(ann, 'y'.repeat(22), poll({ logo: 'https://tracker.example/a.png' }), settings()));
});
test('other ways to sign in work once the address is confirmed', async () => {
  const as = (id, provider, verified) => env.authenticatedContext(id, { email: `${id}@example.com`, email_verified: verified, firebase: { sign_in_provider: provider } }).firestore();
  const save = (db, uid, id) => { const b = writeBatch(db); b.set(doc(db, 'polls', id), poll({ ownerUid: uid })); b.set(doc(db, 'polls', id, 'private', 'settings'), settings({ email: `${uid}@example.com` })); return b.commit(); };
  for (const [i, p] of ['password', 'microsoft.com', 'github.com'].entries()) {
    await no(save(as(`u${i}`, p, false), `u${i}`, `${i}`.repeat(22))); await yes(save(as(`u${i}`, p, true), `u${i}`, `${i}`.repeat(22)));
  }
  await no(save(as('u9', 'facebook.com', true), 'u9', '9'.repeat(22)));
});
test('a poll opens by link but cannot be listed by others', async () => {
  await yes(getDoc(doc(anyone, 'polls', P)));
  await no(getDocs(collection(anyone, 'polls'))); await no(getDocs(collection(eve, 'polls')));
  await no(getDocs(query(collection(eve, 'polls'), where('ownerUid', '==', 'ann'))));
  await yes(getDocs(query(collection(ann, 'polls'), where('ownerUid', '==', 'ann'))));
  for (const db of [anyone, g1, eve]) { await no(getDoc(doc(db, 'polls', P, 'private', 'settings'))); await no(getDocs(collection(db, 'polls', P, 'private'))); }
});
test('hidden answers are visible to the organiser and their author only', async () => {
  await yes(setDoc(doc(g1, 'polls', P, 'responses', 'g1'), answer('g1')));
  await yes(getDoc(doc(g1, 'polls', P, 'responses', 'g1')));
  for (const db of [g2, anyone, eve]) { await no(getDoc(doc(db, 'polls', P, 'responses', 'g1'))); await no(getDocs(collection(db, 'polls', P, 'responses'))); }
  await yes(getDocs(collection(ann, 'polls', P, 'responses')));
  await updateDoc(doc(ann, 'polls', P), { showResponses: true });
  await yes(getDocs(collection(anyone, 'polls', P, 'responses')));
});
test('people change only their own answer', async () => {
  await yes(setDoc(doc(g1, 'polls', P, 'responses', 'g1'), answer('g1', { answers: { s1: 'n' } })));
  await no(setDoc(doc(g2, 'polls', P, 'responses', 'g1'), answer('g2')));
  await no(setDoc(doc(anyone, 'polls', P, 'responses', 'q'), answer('q')));
  await no(setDoc(doc(g2, 'polls', P, 'responses', 'g2'), answer('g2', { name: '' })));
  await no(setDoc(doc(g2, 'polls', P, 'responses', 'g2'), answer('g2', { extra: 1 })));
  await no(deleteDoc(doc(g2, 'polls', P, 'responses', 'g1')));
  await yes(setDoc(doc(ann, 'polls', P, 'responses', 'manual-1'), answer('ann')));
  await yes(deleteDoc(doc(ann, 'polls', P, 'responses', 'manual-1')));
});
test('a ranking names one of the five layouts, and answers can carry reasons', async () => {
  const id = 'rank'.padEnd(22, '0'), put = x => setDoc(doc(ann, 'polls', id), poll({ type: 'rank', ...x }));
  await no(put({})); await no(put({ rankBy: 'other' })); for (const rankBy of ['list', 'sort', 'board', 'calendar', 'podium']) await yes(put({ rankBy }));
  const say = x => setDoc(doc(g1, 'polls', id, 'responses', 'g1'), answer('g1', { answers: { s1: 1 }, ...x }));
  await yes(say({})); await yes(say({ reasons: { s1: 'Close by' } })); await no(say({ reasons: 'text' })); await no(setDoc(doc(g2, 'polls', id, 'responses', 'g1'), answer('g2', { reasons: {} })));
});
test('closed polls and passed deadlines refuse answers except from the organiser', async () => {
  for (const [id, x] of [['closed'.padEnd(22, '0'), { closed: true }], ['late'.padEnd(22, '0'), { deadline: now - 1000 }]]) {
    await seed(id, poll(x));
    await no(setDoc(doc(g1, 'polls', id, 'responses', 'g1'), answer('g1')));
    await yes(setDoc(doc(ann, 'polls', id, 'responses', 'manual-1'), answer('ann')));
  }
});
test('a place can be held once and never beyond the limit', async () => {
  const id = 'caps'.padEnd(22, '0'), c = (db, n, x) => setDoc(doc(db, 'polls', id, 'claims', n), x);
  await seed(id, poll({ type: 'signup', caps: { s1: 1 } }));
  await yes(c(g1, 's1__0', { uid: 'g1', rid: 'g1' }));
  await no(c(g2, 's1__0', { uid: 'g2', rid: 'g2' })); await no(c(g2, 's1__1', { uid: 'g2', rid: 'g2' }));
  await no(c(g2, 's9__0', { uid: 'g2', rid: 'g2' })); await no(c(g2, 's1__0', { uid: 'g1', rid: 'g1' }));
  await no(deleteDoc(doc(g2, 'polls', id, 'claims', 's1__0'))); await yes(deleteDoc(doc(g1, 'polls', id, 'claims', 's1__0')));
});
test('the mail queue takes only honest requests and cannot be read', async () => {
  const q = (db, uid, kind, x = {}) => setDoc(doc(db, 'queue', `${P}_${kind}_${uid}`), { pollId: P, kind, at: serverTimestamp(), ...x });
  await yes(q(g1, 'g1', 'response')); await no(q(g2, 'g2', 'response'));
  await no(q(g1, 'g1', 'invite')); await no(q(eve, 'eve', 'invite')); await yes(q(ann, 'ann', 'invite'));
  const as = (id, provider, verified) => env.authenticatedContext(id, { email: `${id}@example.com`, email_verified: verified, firebase: { sign_in_provider: provider } }).firestore();
  const v = (db, uid, x = {}) => setDoc(doc(db, 'queue', `verify_${uid}`), { kind: 'verify', at: serverTimestamp(), ...x });
  await yes(v(as('new', 'password', false), 'new')); await no(v(as('new', 'password', false), 'ann')); await no(v(as('new', 'password', false), 'new', { email: 'victim@example.com' }));
  await no(v(as('old', 'password', true), 'old')); await no(v(g1, 'g1')); await no(v(anyone, 'x'));
  const r = (db, uid, x = {}) => setDoc(doc(db, 'queue', `reset_${uid}`), { kind: 'reset', email: 'ann@example.com', at: serverTimestamp(), ...x });
  await yes(r(g1, 'g1')); await no(r(g1, 'g2')); await no(r(anyone, 'x')); await no(r(g1, 'g1', { email: 'not an address' })); await no(r(g1, 'g1', { pollId: P }));
  await no(getDoc(doc(ann, 'resets', 'ann'))); await no(setDoc(doc(ann, 'resets', 'ann'), { times: [] }));
  await no(getDocs(collection(ann, 'queue'))); await no(getDoc(doc(g1, 'queue', `${P}_response_g1`)));
});
test('organiser deletes 450 responses in batches', async () => {
  const id = 'big'.padEnd(22, '0'); await seed(id, poll());
  await env.withSecurityRulesDisabled(async c => { const b = writeBatch(c.firestore()); for (let i = 0; i < 450; i++) b.set(doc(c.firestore(), 'polls', id, 'responses', `r${i}`), { uid: 'x' }); await b.commit(); });
  const s = await getDocs(collection(ann, 'polls', id, 'responses'));
  for (let i = 0; i < 450; i += 200) { const b = writeBatch(ann); s.docs.slice(i, i + 200).forEach(d => b.delete(d.ref)); await yes(b.commit()); }
  await yes(deleteDoc(doc(ann, 'polls', id))); await no(deleteDoc(doc(eve, 'polls', P)));
});
