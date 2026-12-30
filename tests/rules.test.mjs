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
  const google = id => env.authenticatedContext(id, { email: `${id}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore();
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
  // Also for Google, because an account can have another, unconfirmed address and Google only as its second way to sign in.
  for (const [i, p] of ['password', 'microsoft.com', 'github.com', 'google.com'].entries()) {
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
test('respondents take back their own response for as long as they could change it', async () => {
  const id = 'back'.padEnd(22, '0'), mine = (db, rid = 'g1') => deleteDoc(doc(db, 'polls', id, 'responses', rid)), add = (rid, x = {}) => env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'polls', id, 'responses', rid), answer(rid, x)));
  await seed(id, poll()); await add('g1'); await no(mine(g2)); await no(mine(anyone)); await yes(mine(g1));
  await add('g1'); await seed(id, poll({ closed: true })); await no(mine(g1)); await seed(id, poll({ deadline: now - 1000 })); await no(mine(g1)); await yes(mine(ann));
  // In cascading bookings only in the stage that is open, because later stages build on it.
  await add('g1', { stage: 'a' }); await seed(id, poll({ type: 'cascade', stage: 'b' })); await no(mine(g1)); await seed(id, poll({ type: 'cascade', stage: 'a' })); await no(mine(g2)); await yes(mine(g1));
  const asked = db => deleteDoc(doc(db, 'resets', 'ann')); await no(asked(g1)); await no(getDoc(doc(ann, 'resets', 'ann'))); await yes(asked(ann)); await no(setDoc(doc(ann, 'resets', 'ann'), { times: [] }));
  const tally = db => deleteDoc(doc(db, 'polls', id, 'tally', 'g1')); await seed(id, poll({ type: 'dates', others: 'count' })); await no(tally(g2)); await yes(tally(g1));
});
test('invited people stop the emails about one poll with the code of their own link', async () => {
  const id = 'stop'.padEnd(22, '0'), at = (db, name, poll = id) => doc(db, 'polls', poll, 'private', name), stop = (db, name, x = {}, poll) => setDoc(at(db, name, poll), { at: serverTimestamp(), ...x });
  await seed(id, poll()); await yes(stop(anyone, 'stop_abc123')); await yes(getDoc(at(anyone, 'stop_abc123'))); await no(stop(anyone, 'stop_abc123', { at: new Date(5) }));
  for (const [name, x, where] of [['stop_a!b', {}], ['other', {}], ['settings', {}], ['mail', {}], ['stop_abc124', { note: 'x' }], ['stop_abc124', { at: new Date(5) }], ['stop_abc124', {}, 'none'.padEnd(22, '0')]]) await no(stop(anyone, name, x, where));
  await no(getDocs(collection(anyone, 'polls', id, 'private'))); await no(getDocs(collection(eve, 'polls', id, 'private'))); await yes(getDocs(collection(ann, 'polls', id, 'private'))); await yes(deleteDoc(at(anyone, 'stop_abc123')));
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

// ---- Date finder, allocation and cascading bookings

const D = 'datesdatesdatesdates01', C = 'cascadecascadecascad01', put = (db, items) => { const b = writeBatch(db); for (const [path, data] of items) data ? b.set(doc(db, 'polls', ...path.split('/')), data) : b.delete(doc(db, 'polls', ...path.split('/'))); return b.commit(); };
test('a date finder shows numbers without names, and nothing if the organiser hides them', async () => {
  const dates = (others, x = {}) => poll({ type: 'dates', others, showResponses: others === 'names', ...x });
  await no(setDoc(doc(ann, 'polls', D), dates('count', { showResponses: true }))); await no(setDoc(doc(ann, 'polls', D), dates('all'))); await seed(D, dates('count'));
  await yes(put(g1, [[`${D}/responses/g1`, answer('g1', { name: 'Gina' })], [`${D}/tally/g1`, { answers: { s1: 'y' } }]]));
  // The number must match the response, belong to the sender and hold nothing else.
  await no(put(g1, [[`${D}/tally/g1`, { answers: { s1: 'n' } }]])); await no(put(g1, [[`${D}/tally/g1`, { answers: { s1: 'y' }, name: 'Gina' }]])); await no(put(g2, [[`${D}/tally/g1`, { answers: { s1: 'y' } }]])); await no(put(g2, [[`${D}/tally/g2`, { answers: { s1: 'y' } }]]));
  await yes(getDocs(collection(g2, 'polls', D, 'tally'))); await no(getDocs(collection(g2, 'polls', D, 'responses'))); await no(getDoc(doc(g2, 'polls', D, 'responses', 'g1')));
  await seed(D, dates('none')); await no(getDocs(collection(g2, 'polls', D, 'tally'))); await yes(getDocs(collection(ann, 'polls', D, 'tally')));
});
test('an allocation is private, and a confirmed time is for one respondent only', async () => {
  await yes(put(ann, [[`${P}/private/allocation`, { method: 'fit' }], [`${P}/allocated/g1`, { slot: 's1' }]]));
  await yes(getDoc(doc(g1, 'polls', P, 'allocated', 'g1'))); await yes(getDoc(doc(g2, 'polls', P, 'allocated', 'g2')));
  for (const db of [g2, eve, anyone]) { await no(getDoc(doc(db, 'polls', P, 'allocated', 'g1'))); await no(getDocs(collection(db, 'polls', P, 'allocated'))); await no(getDoc(doc(db, 'polls', P, 'private', 'allocation'))); }
  await no(put(g1, [[`${P}/allocated/g1`, { slot: 's2' }]])); await no(put(eve, [[`${P}/private/allocation`, { method: 'draw' }]]));
});
const cascade = (x = {}) => poll({ type: 'cascade', slots: ['s1', 's2', 's3'].map(id => ({ id, start: now, end: now + 1 })), stages: [{ id: 'a', cats: [{ id: 'k', name: '' }] }, { id: 'b', cats: [{ id: 'q', name: '' }] }], stage: 'b', byId: true, books: true, people: false, rooms: 0, ...x });
const ticket = (pid, x = {}) => ({ pid, stage: 'b', cat: 'q', slots: ['s1', 's2'], needs: ['j1', 'j2'], name: '', with: [], ...x });
const book = (uid, pid, slot, x = {}) => answer(uid, { answers: { [slot]: 'y' }, stage: 'b', cat: 'q', team: ['j1', 'j2'], ticket: `h-${pid}`, ...x });
const held = (uid, pid, slot, who = ['j1', 'j2']) => who.map(w => [`${C}/claims/${slot}__${w}`, { uid, rid: pid }]);
test('an ID opens one ticket, and the list of IDs stays with the organiser', async () => {
  await no(setDoc(doc(ann, 'polls', C), cascade({ stage: '', closed: false }))); await no(setDoc(doc(ann, 'polls', C), cascade({ showResponses: true }))); await no(setDoc(doc(ann, 'polls', C), cascade({ stages: [{ id: 'a' }] }))); await yes(setDoc(doc(ann, 'polls', C), cascade()));
  await yes(put(ann, [[`${C}/private/cascade`, { rows: [] }], ...['p1', 'p2', 'p3'].map(p => [`${C}/tickets/h-${p}`, ticket(p)]), [`${C}/people/j1`, { name: 'Jo', cat: '', slots: ['s1'], needs: [] }]]));
  await yes(getDoc(doc(g1, 'polls', C, 'tickets', 'h-p1')));
  for (const db of [g1, eve, anyone]) { await no(getDocs(collection(db, 'polls', C, 'tickets'))); await no(getDoc(doc(db, 'polls', C, 'private', 'cascade'))); await no(getDocs(collection(db, 'polls', C, 'people'))); await no(getDoc(doc(db, 'polls', C, 'people', 'j1'))); await no(put(db, [[`${C}/tickets/h-p1`, ticket('p1', { slots: ['s3'] })]])); }
});
test('a booking keeps to the ticket and holds everyone who must be present', async () => {
  const send = (db, uid, pid, slot, x = {}, claims = held(uid, pid, slot)) => put(db, [[`${C}/responses/${pid}`, book(uid, pid, slot, x)], ...claims]);
  await no(send(g1, 'g1', 'p1', 's3')); await no(send(g1, 'g1', 'p1', 's1', {}, held('g1', 'p1', 's1', ['j1']))); await no(send(g1, 'g1', 'p1', 's1', { team: ['j1'] }, held('g1', 'p1', 's1', ['j1']))); await no(send(g1, 'g1', 'p2', 's1', { ticket: 'h-p1' })); await no(send(g1, 'g1', 'p1', 's1', { stage: 'a' })); await no(send(g1, 'g1', 'p1', 's1', { ticket: 'h-none' }));
  await no(send(g1, 'g1', 'p1', 's1', { answers: { s1: 'y', s2: 'y' } })); await no(put(g1, held('g1', 'p1', 's1'))); // Places cannot be held without a booking.
  await yes(send(g1, 'g1', 'p1', 's1'));
  await no(send(g2, 'g2', 'p2', 's1')); await yes(send(g2, 'g2', 'p2', 's2')); // The same two people cannot be booked twice at one time.
  // Someone else with the same ID can neither open nor change the booking, nor release its time.
  await yes(getDoc(doc(g1, 'polls', C, 'responses', 'p1'))); await no(getDoc(doc(g2, 'polls', C, 'responses', 'p1'))); await no(send(g2, 'g2', 'p1', 's1')); await no(put(g2, [[`${C}/claims/s1__j1`, null]])); await no(put(g2, [[`${C}/claims/s1__j9`, { uid: 'g2', rid: 'p2' }]]));
  // An order of preference holds only times that were answered.
  await no(put(g1, [[`${C}/responses/p1`, book('g1', 'p1', 's1', { prefs: { s2: 1 } })]])); await no(put(g1, [[`${C}/responses/p1`, book('g1', 'p1', 's1', { prefs: 'x' })]])); await yes(put(g1, [[`${C}/responses/p1`, book('g1', 'p1', 's1', { prefs: { s1: 1 } })]]));
  await yes(getDoc(doc(g2, 'polls', C, 'responses', 'p3'))); // A page may ask whether an ID was used.
  await yes(put(g1, [[`${C}/responses/p1`, book('g1', 'p1', 's1', { comment: 'late' })]])); // The sender can change it.
  await yes(put(ann, [[`${C}/responses/p1`, null], [`${C}/claims/s1__j1`, null], [`${C}/claims/s1__j2`, null]])); await yes(send(g2, 'g2', 'p1', 's1'));
  await updateDoc(doc(ann, 'polls', C), { closed: true, stage: '' }); await no(send(g1, 'g1', 'p3', 's1'));
});
test('a limit on bookings at the same time holds, and people can choose who must be present', async () => {
  await setDoc(doc(ann, 'polls', C), cascade({ byId: false, people: true, rooms: 1 })); await yes(getDocs(collection(g1, 'polls', C, 'people')));
  const send = (db, uid, slot, room, team = ['j1']) => put(db, [[`${C}/responses/${uid}_b`, answer(uid, { answers: { [slot]: 'y' }, stage: 'b', cat: 'q', team, room })], ...held(uid, `${uid}_b`, slot, [...team, String(room)])]);
  await no(send(g1, 'g1', 's3', 1)); await yes(send(g1, 'g1', 's3', 0)); await no(send(g2, 'g2', 's3', 0, ['j2'])); await no(put(g2, [[`${C}/responses/g1_b`, answer('g2', { answers: {}, stage: 'b', team: [] })]]));
  await yes(getDoc(doc(g1, 'polls', C, 'responses', 'g1_b'))); await no(getDoc(doc(g2, 'polls', C, 'responses', 'g1_b')));
});
test('waiting lists: own entry only, no names, and a space passes on only to someone waiting', async () => {
  const id = 'wait'.padEnd(22, '0'), at = (db, ...x) => doc(db, 'polls', id, ...x), g3 = env.authenticatedContext('g3', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  await no(setDoc(doc(ann, 'polls', id), poll({ type: 'signup', waitlist: 'other' }))); await yes(setDoc(doc(ann, 'polls', id), poll({ type: 'signup', waitlist: 'first', caps: { s1: 1 } })));
  const join = (db, uid, x = {}, rid = uid) => { const b = writeBatch(db); b.set(at(db, 'responses', rid), answer(uid, { answers: { s1: 'w' } })); b.set(at(db, 'waiting', `s1__${rid}`), { uid, rid, at: serverTimestamp(), ...x }); return b.commit(); };
  { const b = writeBatch(g1); b.set(at(g1, 'responses', 'g1'), answer('g1')); b.set(at(g1, 'claims', 's1__0'), { uid: 'g1', rid: 'g1' }); await yes(b.commit()); }
  await no(join(g2, 'g2', { name: 'N' })); await no(join(g2, 'g2', { at: new Date(now - 1e6) })); await no(join(g2, 'g3')); await no(setDoc(at(g3, 'waiting', 's1__g3'), { uid: 'g3', rid: 'g3', at: serverTimestamp() }));
  await yes(join(g2, 'g2')); await yes(getDocs(collection(anyone, 'polls', id, 'waiting'))); await no(deleteDoc(at(g3, 'waiting', 's1__g2'))); await no(updateDoc(at(g2, 'waiting', 's1__g2'), { at: serverTimestamp() }));
  const pass = (db, to, mark = true) => { const b = writeBatch(db); b.update(at(db, 'claims', 's1__0'), { uid: to, rid: to }); if (mark) b.update(at(db, 'waiting', `s1__${to}`), { given: 's1__0' }); return b.commit(); };
  await no(pass(g2, 'g2')); await no(pass(g3, 'g2')); await no(pass(g1, 'g2', false)); await no(pass(g1, 'g3', false)); await no(updateDoc(at(g1, 'waiting', 's1__g2'), { given: 's1__0' }));
  await yes(pass(g1, 'g2')); await no(pass(g1, 'g2'));
  await yes(updateDoc(doc(ann, 'polls', id), { waitlist: '' })); await no(join(g3, 'g3'));
});
test('proposals: only where allowed, only under one’s own name, and removable by their author and the organiser', async () => {
  const id = 'prop'.padEnd(22, '0'), at = (db, ...x) => doc(db, 'polls', id, ...x), put = (db, name, x = {}) => setDoc(at(db, 'proposals', name), { uid: 'g1', name: 'N', slot: 'abcdefgh', start: now + 1e8, end: now + 2e8, allDay: false, weekly: false, note: '', at: serverTimestamp(), ...x });
  await yes(setDoc(doc(ann, 'polls', id), poll({ proposals: false }))); await yes(setDoc(at(g1, 'responses', 'g1'), answer('g1'))); await no(put(g1, 'g1_0'));
  await yes(updateDoc(doc(ann, 'polls', id), { proposals: true }));
  for (const x of [{ name: 'Someone else' }, { uid: 'g2' }, { slot: 's1' }, { end: now }, { note: 'x'.repeat(301) }, { extra: 1 }, { start: 5, end: 9 }]) await no(put(g1, 'g1_0', x));
  await no(put(g1, 'g2_0')); await no(put(g1, 'g1_20')); await no(put(g2, 'g2_0', { uid: 'g2' })); await yes(put(g1, 'g1_0')); await yes(put(g1, 'g1_19')); await no(put(g1, 'g1_0', { note: 'changed' }));
  await yes(getDocs(collection(anyone, 'polls', id, 'proposals'))); await no(deleteDoc(at(g2, 'proposals', 'g1_0'))); await yes(deleteDoc(at(g1, 'proposals', 'g1_0'))); await yes(deleteDoc(at(ann, 'proposals', 'g1_19')));
  await yes(updateDoc(doc(ann, 'polls', id), { closed: true })); await no(put(g1, 'g1_1'));
});

test('a poll without an account is managed with its private link, and sends nothing', async () => {
  const K = 'keyed'.padEnd(22, '0'), key = 'a1B2'.repeat(8), at = (db, ...p) => doc(db, 'polls', K, ...p), none = { email: '', invitees: [], notify: false, reminders: false };
  const make = (db, uid, p = {}, s = {}, k = key, id = K) => { const b = writeBatch(db); b.set(doc(db, 'polls', id), poll({ ownerUid: uid, keyed: true, remindAt: 0, deadlineMailAt: 0, ...p })); b.set(doc(db, 'polls', id, 'private', 'settings'), settings({ ...none, ...s })); if (k) b.set(doc(db, 'polls', id, 'private', 'key'), { key: k }); return b.commit(); };
  await no(make(g1, 'g1', {}, {}, null)); await no(make(g1, 'g1', {}, {}, 'short')); await no(make(g1, 'g2')); await no(make(anyone, 'g1')); await no(make(ann, 'ann'));
  await no(make(g1, 'g1', { remindAt: 1 })); await no(make(g1, 'g1', { deadlineMailAt: 1 })); await no(make(g1, 'g1', {}, { email: 'victim@example.com' })); await no(make(g1, 'g1', {}, { invitees: [{ email: 'v@example.com', token: 'x' }] })); await no(make(g1, 'g1', {}, { webhook: 'https://hooks.zapier.com/a' }));
  // An address that is not confirmed gives neither kind of poll.
  const unsure = env.authenticatedContext('u', { email: 'u@example.com', email_verified: false, firebase: { sign_in_provider: 'password' } }).firestore(); await no(make(unsure, 'u'));
  await yes(make(g1, 'g1')); await yes(updateDoc(at(g1), { title: 'New' })); await no(updateDoc(at(g1), { ownerUid: 'g2' })); await no(updateDoc(at(g1), { keyed: false })); await no(updateDoc(at(g1, 'private', 'key'), { key: 'b'.repeat(32) }));
  await yes(setDoc(at(g2, 'responses', 'g2'), answer('g2')));
  // Others can use everything only once they have shown the secret, and only for themselves.
  const join = (db, uid, k = key) => setDoc(at(db, 'private', `manager_${uid}`), { key: k });
  for (const db of [g2, eve, anyone]) { await no(getDoc(at(db, 'private', 'key'))); await no(getDocs(collection(db, 'polls', K, 'private'))); await no(getDocs(collection(db, 'polls', K, 'responses'))); await no(updateDoc(at(db), { title: 'X' })); await no(deleteDoc(at(db))); }
  await no(join(g2, 'g2', 'b'.repeat(32))); await no(join(g2, 'g1')); await no(join(anyone, 'g2')); await no(join(unsure, 'u')); await no(setDoc(doc(g2, 'polls', P, 'private', 'manager_g2'), { key })); await yes(getDoc(at(g2, 'private', 'manager_g2'))); await no(getDoc(at(g2, 'private', 'manager_eve')));
  await yes(join(g2, 'g2')); await yes(getDocs(collection(g2, 'polls', K, 'responses'))); await yes(updateDoc(at(g2), { title: 'By link' })); await yes(setDoc(at(g2, 'private', 'settings'), settings(none))); await no(setDoc(at(g2, 'private', 'settings'), settings({ ...none, email: 'v@example.com' }))); await no(updateDoc(at(g2), { ownerUid: 'g2' }));
  const mail = (db, uid) => setDoc(doc(db, 'queue', `${K}_invite_${uid}`), { pollId: K, kind: 'invite', at: serverTimestamp() }); await no(mail(g1, 'g1')); await no(mail(g2, 'g2'));
  // The links can go to any address, but only for someone who manages the poll. With an account they go to its own address.
  const links = (db, uid, email = 'me@example.com', x = {}) => setDoc(doc(db, 'queue', `${K}_links_${uid}`), { pollId: K, kind: 'links', email, at: serverTimestamp(), ...x });
  await yes(links(g1, 'g1')); await yes(links(g2, 'g2')); await no(links(g1, 'g2')); await no(links(eve, 'eve')); await no(links(anyone, 'g1')); await no(links(g1, 'g1', 'a@x.org,b@x.org')); await no(links(g1, 'g1', 'me@x.org', { text: 'Hi' }));
  for (const d of [{ label: 'RSVP by', date: '2027-01-12' }, null]) await yes(updateDoc(at(g1), { respondBy: d })); for (const d of [{ label: 'Hi', date: '2027-01-12' }, { label: 'RSVP by', date: 'soon' }, { label: 'RSVP by', date: '2027-01-12', x: 1 }]) await no(updateDoc(at(g1), { respondBy: d }));
  // An account with the link can take the poll over, together with an end to the link.
  const { keyed, ...plain } = poll({ keyed: true, ownerUid: 'eve', remindAt: 0, deadlineMailAt: 0 }), take = (end = true) => { const b = writeBatch(eve); b.set(at(eve), plain); b.set(at(eve, 'private', 'settings'), settings({ email: 'eve@example.com' })); if (end) for (const x of ['key', 'manager_g2', 'manager_eve']) b.delete(at(eve, 'private', x)); return b.commit(); };
  await no(take()); await yes(join(eve, 'eve')); await no(mail(eve, 'eve')); await no(take(false)); await yes(take());
  for (const db of [g1, g2]) { await no(updateDoc(at(db), { title: 'X' })); await no(getDocs(collection(db, 'polls', K, 'responses'))); } await no(join(g2, 'g2')); await yes(getDocs(collection(eve, 'polls', K, 'responses'))); await yes(mail(eve, 'eve')); await yes(links(eve, 'eve', 'eve@example.com')); await no(links(eve, 'eve')); await no(links(g2, 'g2'));
  // An account cannot turn its poll into one with a link.
  await no(updateDoc(at(eve), { keyed: true }));
});
