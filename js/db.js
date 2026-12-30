import * as fb from '../vendor/firebase.js';
import { firebaseConfig, RETENTION_DAYS } from './config.js';
import { DAY, dueSpaces, newId, queueOf, reminderTime, spacesLeft } from './slots.js';

// Two separate sign-ins: one for organisers, with an account or an anonymous id, and one for respondents, with an anonymous id that
// only lets their own browser change their own answer. Neither replaces the other.
const app = fb.initializeApp(firebaseConfig);
const guestApp = fb.initializeApp(firebaseConfig, 'guest');
const auth = fb.getAuth(app), guestAuth = fb.getAuth(guestApp);
const db = fb.getFirestore(app), guestDb = fb.getFirestore(guestApp);

const emulator = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emulator');
if (emulator) {
  for (const a of [auth, guestAuth]) fb.connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true });
  for (const d of [db, guestDb]) fb.connectFirestoreEmulator(d, '127.0.0.1', 8080);
}

/** The account of the organiser, or null for someone who is not signed in or works without an account. */
export const user = () => (auth.currentUser?.isAnonymous ? null : auth.currentUser);
export const authReady = () => auth.authStateReady();
export const signOut = () => fb.signOut(auth);
function providerOf(kind) {
  const provider = { google: () => new fb.GoogleAuthProvider(), microsoft: () => new fb.OAuthProvider('microsoft.com'), github: () => new fb.GithubAuthProvider() }[kind]();
  provider.setCustomParameters({ prompt: 'select_account' });
  // GitHub leaves out an address that is set to private unless it is asked for.
  if (kind === 'github') provider.addScope('user:email');
  return provider;
}
/** A made-up account of that provider, for the tests. */
function testCredential(kind, provider) {
  const id = new URLSearchParams(location.search).get('emulator') || 'ann';
  const token = JSON.stringify({ sub: id, email: `${id}@example.com`, email_verified: kind === 'google', name: id[0].toUpperCase() + id.slice(1) });
  return kind === 'microsoft' ? provider.credential({ idToken: token }) : provider.constructor.credential(token);
}
/** Google, Microsoft or GitHub, in their own window. This site never sees that password. */
export async function signIn(kind) {
  const provider = providerOf(kind);
  if (emulator) await fb.signInWithCredential(auth, testCredential(kind, provider)); else await fb.signInWithPopup(auth, provider);
  if (!confirmed() && auth.currentUser.email) await sendConfirmation();
}
/** Adds another way to sign in to the same account. The email address of the account stays as it is. */
export async function addWay(kind, password) {
  const u = auth.currentUser;
  if (kind === 'email') {
    // An account with a confirmed address gets a password in this way, and the address stays confirmed.
    await fb.updatePassword(u, password); await u.reload();
    if (!signInWays().includes('password')) await fb.linkWithCredential(u, fb.EmailAuthProvider.credential(u.email, password));
  }
  else if (emulator) await fb.linkWithCredential(u, testCredential(kind, providerOf(kind))); else await fb.linkWithPopup(u, providerOf(kind));
}
export const removeWay = id => fb.unlink(auth.currentUser, id);
export const signInWithPassword = (email, password) => fb.signInWithEmailAndPassword(auth, email, password);
export async function newAccount(email, password) {
  await fb.createUserWithEmailAndPassword(auth, email, password);
  await sendConfirmation();
}
const back = () => ({ url: location.origin + location.pathname + location.search });
/** The mail script sends the designed email. If it cannot be asked, or on a second try, Firebase sends its own plain one at once. */
export async function sendConfirmation(plain = false) {
  if (!plain) try {
    const batch = fb.writeBatch(db);
    batch.set(fb.doc(db, 'queue', `verify_${auth.currentUser.uid}`), { kind: 'verify', at: fb.serverTimestamp() });
    return await batch.commit();
  } catch (e) { console.error(e); }
  await fb.sendEmailVerification(auth.currentUser, back());
}
// For the links in account emails.
export const applyCode = code => fb.applyActionCode(auth, code);
export const resetAddress = code => fb.verifyPasswordResetCode(auth, code);
export const setPassword = (code, password) => fb.confirmPasswordReset(auth, code, password);
/** Works like sendConfirmation. The request comes from a guest id, because nobody is signed in yet. */
export async function resetPassword(email, plain = false) {
  if (!plain) try {
    await guestAuth.authStateReady();
    const u = guestAuth.currentUser ?? (await fb.signInAnonymously(guestAuth)).user, batch = fb.writeBatch(guestDb);
    batch.set(fb.doc(guestDb, 'queue', `reset_${u.uid}`), { kind: 'reset', email, at: fb.serverTimestamp() });
    return await batch.commit();
  } catch (e) { console.error(e); }
  await fb.sendPasswordResetEmail(auth, email, back());
}
/**
 * Emails are sent in the name of the organiser's address, so it has to be theirs. Google confirms
 * that itself. Other addresses are confirmed with a link. firestore.rules enforces the same.
 */
export const confirmed = () => auth.currentUser.emailVerified;
/** Looks again after the link was opened, and fetches a pass that says so to the database. */
export async function checkConfirmed() {
  await auth.currentUser.reload();
  if (confirmed()) await auth.currentUser.getIdToken(true);
  return confirmed();
}

// ---- Profile

/** The ways to sign in to this account, such as google.com or password. */
export const signInWays = () => auth.currentUser.providerData.map(p => p.providerId);
export const setName = name => fb.updateProfile(auth.currentUser, { displayName: name });
/** Firebase deletes an account only within five minutes of signing in. The times come from the server, because the clock of a device can be wrong. */
export async function signedInJustNow() {
  const { authTime, issuedAtTime } = await auth.currentUser.getIdTokenResult(true);
  return Date.parse(issuedAtTime) - Date.parse(authTime) < 3 * 60000;
}
/** Sends a link to the new address. The account keeps the old one until that link is opened. */
export const changeEmail = email => fb.verifyBeforeUpdateEmail(auth.currentUser, email, back());
/** Every poll keeps the address for its notifications and invitations. They follow the account after its address has changed. */
export async function followEmail(polls) {
  const { email, uid } = auth.currentUser, key = 'gatherslot.address', now = `${uid} ${email}`;
  try { if (localStorage.getItem(key) === now) return; } catch { /* Then it looks every time. */ }
  await Promise.all(polls.map(async p => { const s = await getSettings(p.id); if (s && s.email !== email) await fb.updateDoc(settingsRef(p.id), { email }); }));
  try { localStorage.setItem(key, now); } catch { /* As before. */ }
}
/** Every poll of this account with all that belongs to it: { poll, lists }, with the documents of each list by id. */
export const everything = async () => Promise.all((await listPolls()).map(async poll => ({ poll, lists: Object.fromEntries(await Promise.all(LISTS.map(async n => [n, new Map((await fb.getDocs(sub(db, poll.id, n))).docs.map(d => [d.id, d.data()]))]))) })));
/** The same as plain text for a file, with the account and with times in a form that people can read. */
export function asText(all) {
  const u = auth.currentUser, plain = x => (x instanceof fb.Timestamp ? x.toDate().toISOString() : Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)])) : x);
  const polls = all.map(({ poll, lists }) => ({ ...poll, ...Object.fromEntries(Object.entries(lists).filter(([, l]) => l.size).map(([n, l]) => [n, [...l].map(([id, d]) => ({ id, ...d }))])) }));
  return JSON.stringify(plain({ account: { id: u.uid, name: u.displayName ?? '', email: u.email, signInMethods: signInWays(), created: new Date(u.metadata.creationTime).toISOString() }, polls }), null, 2);
}
/** What a page or a spreadsheet of one poll needs from its lists. */
export const partsOf = lists => ({
  responses: [...lists.responses].map(([id, d]) => ({ ...d, id, updatedAt: d.updatedAt?.toMillis() })).sort(byTime),
  claims: [...lists.claims].map(([id, d]) => ({ slot: id.split('__')[0], rid: d.rid })),
  docs: new Map(['tickets', 'people'].flatMap(n => [...lists[n]].map(([id, d]) => [`${n}/${id}`, d]))),
});
/** Deletes the polls first, because nobody could delete them once the account is gone. */
export async function deleteAccount() {
  for (const p of await listPolls()) await deletePoll(p.id);
  // The mail script keeps the times of recent requests for a new password.
  await fb.deleteDoc(fb.doc(db, 'resets', auth.currentUser.uid)).catch(e => console.warn('Times of password requests not deleted:', e.code));
  await fb.deleteUser(auth.currentUser);
}

const pollRef = (d, id) => fb.doc(d, 'polls', id);
const sub = (d, id, name) => fb.collection(d, 'polls', id, name);
const settingsRef = id => fb.doc(db, 'polls', id, 'private', 'settings');
const readPoll = s => (s.exists() ? { ...s.data(), id: s.id } : null);
const readResponse = s => ({ ...s.data(), id: s.id, updatedAt: s.data().updatedAt?.toMillis() });
const byTime = (a, b) => a.updatedAt - b.updatedAt;
const LISTS = ['responses', 'claims', 'private', 'tickets', 'people', 'tally', 'allocated', 'waiting', 'proposals']; // The mail script has the same list for polls that expire.

// ---- Organiser

export async function listPolls() {
  const s = await fb.getDocs(fb.query(fb.collection(db, 'polls'), fb.where('ownerUid', '==', auth.currentUser.uid)));
  return s.docs.map(readPoll).sort((a, b) => b.createdAt - a.createdAt);
}
export const countResponses = async id => (await fb.getCount(sub(db, id, 'responses'))).data().count;
export const getOwnPoll = async id => readPoll(await fb.getDoc(pollRef(db, id)));
export const getSettings = async id => (await fb.getDoc(settingsRef(id))).data();
const stopRef = (d, id, token) => fb.doc(d, 'polls', id, 'private', `stop_${token}`);
/** The codes of the invited people who want no more emails about this poll. */
export const getStopped = async id => new Set((await fb.getDocs(sub(db, id, 'private'))).docs.map(d => d.id).filter(x => x.startsWith('stop_')).map(x => x.slice(5)));
export const hasStopped = async (id, token) => (await fb.getDoc(stopRef(guestDb, id, token))).exists();
export async function stopEmails(id, token, on) {
  const batch = fb.writeBatch(guestDb), ref = stopRef(guestDb, id, token);
  if (on) batch.set(ref, { at: fb.serverTimestamp() }); else batch.delete(ref);
  await batch.commit();
}
export const getMailLog = async id => (await fb.getDoc(fb.doc(db, 'polls', id, 'private', 'mail'))).data()?.sent ?? {};
export const getResponses = async id => (await fb.getDocs(sub(db, id, 'responses'))).docs.map(readResponse).sort(byTime);

// ---- Polls without an account

// This browser remembers the private links of these polls. The secret in a link lets any browser manage the poll.
const KEPT = 'gatherslot.polls', keyRef = id => fb.doc(db, 'polls', id, 'private', 'key'), opened = new Set();
let links; // Used if the browser does not allow storage. The links then last until the page is closed.
function kept() {
  try { const l = JSON.parse(localStorage.getItem(KEPT)); if (Array.isArray(l)) return l.filter(x => typeof x?.id === 'string' && typeof x.key === 'string'); } catch { /* Then the list of this page counts. */ }
  return links ?? [];
}
function store(list) { links = list; try { localStorage.setItem(KEPT, JSON.stringify(list)); } catch { /* As above. */ } }
const keep = (id, key) => store([...kept().filter(x => x.id !== id), { id, key }]);
function forget(id) { if (kept().some(x => x.id === id)) store(kept().filter(x => x.id !== id)); }
export const isKept = id => kept().some(x => x.id === id);
async function anyOrganiser() { await auth.authStateReady(); return auth.currentUser ?? (await fb.signInAnonymously(auth)).user; }
/** Lets this browser manage a poll without an account. Gives 'open', 'account' if the poll belongs to one, 'link' if the private link is needed, or 'gone'. */
export async function openKeyed(id, key = kept().find(x => x.id === id)?.key) {
  await auth.authStateReady();
  const name = () => `${id} ${auth.currentUser?.uid}`;
  if (auth.currentUser && opened.has(name())) return 'open';
  const poll = await getPoll(id);
  if (!poll?.keyed) { forget(id); return poll ? 'account' : 'gone'; }
  if (auth.currentUser?.uid !== poll.ownerUid) {
    if (!auth.currentUser && !key) return 'link';
    const { uid } = await anyOrganiser(), ref = fb.doc(db, 'polls', id, 'private', `manager_${uid}`);
    if (uid !== poll.ownerUid && !(await fb.getDoc(ref)).exists()) {
      if (!key) return 'link';
      const batch = fb.writeBatch(db); batch.set(ref, { key });
      try { await batch.commit(); } catch (e) { if (e.code !== 'permission-denied') throw e; return 'link'; }
    }
  }
  opened.add(name()); keep(id, await getKey(id));
  return 'open';
}
export const getKey = async id => (await fb.getDoc(keyRef(id))).data().key;
/** The polls without an account that this browser manages. */
export async function keptPolls() {
  await auth.authStateReady();
  // A browser that lost its list still finds the polls that were set up in it.
  const ids = new Set([...kept().map(x => x.id), ...(auth.currentUser?.isAnonymous ? (await listPolls()).map(p => p.id) : [])]);
  const polls = await Promise.all([...ids].map(async id => (await openKeyed(id) === 'open' ? getOwnPoll(id) : null)));
  return polls.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
}
/** Adds a poll to the account that is signed in. Its private link then stops working, in every browser. */
export async function addToAccount(id) {
  if (await openKeyed(id) !== 'open') throw new Error('This poll could not be added, because it was deleted or already belongs to an account.');
  const [{ id: _, keyed, ...poll }, settings, priv] = await Promise.all([getOwnPoll(id), getSettings(id), fb.getDocs(sub(db, id, 'private'))]), batch = fb.writeBatch(db), now = Date.now();
  batch.set(pollRef(db, id), { ...poll, ownerUid: auth.currentUser.uid, deadlineMailAt: !poll.closed && poll.deadline > now ? poll.deadline : 0, updatedAt: now });
  batch.set(settingsRef(id), { ...settings, email: auth.currentUser.email, notify: true, reminders: true });
  priv.docs.filter(d => /^(key$|manager_)/.test(d.id)).forEach(d => batch.delete(d.ref));
  await batch.commit(); opened.clear(); forget(id);
}

const expiry = (poll, now) => Math.max(now, ...poll.slots.map(s => s.end), poll.deadline ?? 0) + RETENTION_DAYS * DAY;

export async function savePoll(id, poll, settings) {
  const now = Date.now();
  const isNew = !id, keyed = isNew ? !user() : !!poll.keyed, key = newId(32);
  if (isNew && keyed) await anyOrganiser(); // Only on saving, so that looking around leaves no trace.
  id ??= newId(22);
  const data = {
    ...poll, ...(keyed ? { keyed: true } : {}), ownerUid: poll.ownerUid ?? auth.currentUser.uid, updatedAt: now, createdAt: poll.createdAt ?? now,
    caps: Object.fromEntries(poll.slots.filter(s => s.places).map(s => [s.id, s.places])),
    expireAt: expiry(poll, now),
  };
  delete data.id;
  const batch = fb.writeBatch(db);
  batch.set(pollRef(db, id), data);
  batch.set(settingsRef(id), { ...settings, email: keyed ? '' : auth.currentUser.email });
  if (isNew && keyed) batch.set(keyRef(id), { key });
  await batch.commit();
  if (isNew && keyed) keep(id, key);
  if (!isNew && data.type !== 'cascade') await matchClaims(id, data.caps);
  return id;
}
/**
 * After an edit, makes the held places match the answers. People who answered before a time had a limit get
 * their place, places above a lowered limit move down, and places on times without a limit are released.
 */
async function matchClaims(id, caps) {
  for (let attempt = 0; ; attempt++) {
    const claims = await getClaims(id, db), drop = claims.filter(c => !(c.slot in caps) || c.n >= caps[c.slot]), add = [];
    const responses = Object.keys(caps).length ? await getResponses(id) : [];
    // Someone who moved up from the waiting list counts as signed up from here on, also if the limit goes down.
    for (const r of responses) {
      const got = claims.filter(c => c.rid === r.id && r.answers[c.slot] === 'w').map(c => c.slot); if (!got.length) continue;
      got.forEach(s => { r.answers[s] = 'y'; }); const batch = fb.writeBatch(db); batch.update(fb.doc(db, 'polls', id, 'responses', r.id), { answers: r.answers, updatedAt: fb.serverTimestamp() });
      got.forEach(s => batch.delete(fb.doc(db, 'polls', id, 'waiting', `${s}__${r.id}`))); await batch.commit();
    }
    for (const [slot, cap] of Object.entries(caps)) {
      const held = claims.filter(c => c.slot === slot), taken = new Set(held.map(c => c.n));
      const waiting = [...held.filter(c => c.n >= cap).map(c => c.rid), ...responses.filter(r => r.answers[slot] === 'y' && !held.some(c => c.rid === r.id)).map(r => r.id)];
      for (let n = 0; n < cap && waiting.length; n++) if (!taken.has(n)) add.push([`${slot}__${n}`, waiting.shift()]);
    }
    try {
      for (let i = 0; i < add.length; i += 200) {
        const batch = fb.writeBatch(db);
        add.slice(i, i + 200).forEach(([name, rid]) => batch.set(fb.doc(db, 'polls', id, 'claims', name), { uid: auth.currentUser.uid, rid }));
        await batch.commit();
      }
      return await deleteAll(drop.map(c => c.ref));
    } catch (e) { if (attempt >= 4 || e.code !== 'permission-denied') throw e; } // Someone took a place meanwhile: look again.
  }
}
export const patchPoll = (id, changes) => fb.updateDoc(pollRef(db, id), { ...changes, updatedAt: Date.now() });

/** Opens a poll until the given moment, or without an end if there is none. Reminders and the closing notice follow the new date. */
export const openUntil = (poll, settings, deadline) => patchPoll(poll.id, {
  closed: false, deadline, deadlineMailAt: poll.keyed ? 0 : deadline ?? 0, expireAt: expiry({ ...poll, deadline }, Date.now()),
  remindAt: settings.reminders && settings.invitees.length ? reminderTime(deadline) : 0,
});
export const closeNow = id => patchPoll(id, { closed: true, deadlineMailAt: 0, remindAt: 0 });

async function deleteAll(refs) {
  for (let i = 0; i < refs.length; i += 200) {
    const batch = fb.writeBatch(db);
    refs.slice(i, i + 200).forEach(r => batch.delete(r));
    await batch.commit();
  }
}
export async function deletePoll(id) {
  const lists = await Promise.all(LISTS.map(n => fb.getDocs(sub(db, id, n))));
  // The poll goes with the last of its answers, so that open pages never find a poll that is half gone.
  // What gives access to a poll without an account goes with it as well, because nothing else could be deleted after that.
  const refs = lists.flatMap(l => l.docs.map(d => d.ref)), access = r => r.parent.id === 'private' && /^(key$|manager_)/.test(r.id);
  await deleteAll(refs.filter(r => !access(r))); await deleteAll([...refs.filter(access), pollRef(db, id)]);
  forget(id);
}
export async function deleteResponse(id, rid) {
  // Places, waiting lists and proposals go with the response, because they hold its id or name.
  const own = await Promise.all([['claims', 'rid'], ['waiting', 'rid'], ['proposals', 'uid']].map(([list, key]) => fb.getDocs(fb.query(sub(db, id, list), fb.where(key, '==', rid)))));
  await deleteAll([...own.flatMap(l => l.docs.map(c => c.ref)), fb.doc(db, 'polls', id, 'tally', rid), fb.doc(db, 'polls', id, 'allocated', rid), fb.doc(db, 'polls', id, 'responses', rid)]);
}
export const saveAsOrganiser = (poll, rid, response) => writeResponse(db, poll, rid ?? `manual-${newId(12)}`, auth.currentUser.uid, response, false);

/** Asks the mail script to send the links of a poll to its organiser. Without an account the address is typed in, and it is deleted once the email is sent. */
export async function mailLinks(id, email) {
  const batch = fb.writeBatch(db);
  batch.set(fb.doc(db, 'queue', `${id}_links_${auth.currentUser.uid}`), { pollId: id, kind: 'links', email, at: fb.serverTimestamp() });
  await batch.commit();
}
/** Asks the mail script to send something. kind: invite, reminder or final. */
export function requestMail(id, kind) {
  const batch = fb.writeBatch(db);
  batch.set(fb.doc(db, 'queue', `${id}_${kind}_${auth.currentUser.uid}`), { pollId: id, kind, at: fb.serverTimestamp() });
  return batch.commit();
}

// ---- Respondent

/** The id of this browser, if it has answered a poll before. */
export const guestId = () => guestAuth.currentUser?.uid;
export const getPoll = async id => readPoll(await fb.getDoc(pollRef(guestDb, id)));
export async function getMyResponse(id) {
  await guestAuth.authStateReady();
  if (!guestAuth.currentUser) return null;
  const s = await fb.getDoc(fb.doc(guestDb, 'polls', id, 'responses', guestAuth.currentUser.uid));
  return s.exists() ? readResponse(s) : null;
}
export const getVisibleResponses = async id => (await fb.getDocs(sub(guestDb, id, 'responses'))).docs.map(readResponse).sort(byTime);
export async function getClaims(id, d = guestDb) {
  return (await fb.getDocs(sub(d, id, 'claims'))).docs.map(c => ({ slot: c.id.split('__')[0], n: +c.id.split('__')[1], who: c.id.split('__')[1], rid: c.data().rid, ref: c.ref }));
}

// ---- Waiting lists

export async function getWaiting(id, d = guestDb) {
  return (await fb.getDocs(sub(d, id, 'waiting'))).docs.map(w => ({ slot: w.id.split('__')[0], rid: w.data().rid, uid: w.data().uid, at: w.data().at.toMillis(), given: w.data().given ?? null, ref: w.ref }));
}
/** Gives one free place to someone who waits. Without a free place, nothing happens. */
async function giveSpace(d, poll, w, claims, uid) {
  const taken = new Set(claims.filter(c => c.slot === w.slot).map(c => c.n)), n = Array.from({ length: poll.caps[w.slot] ?? 0 }, (_, i) => i).find(i => !taken.has(i));
  if (n === undefined) return false;
  const batch = fb.writeBatch(d); batch.set(fb.doc(d, 'polls', poll.id, 'claims', `${w.slot}__${n}`), { uid, rid: w.rid }); batch.delete(w.ref);
  try { await batch.commit(); return true; } catch (e) { if (e.code !== 'permission-denied') throw e; return false; } // Someone else gave it meanwhile.
}
/** Free places go to the first people waiting. The organiser's page does this for everyone, and a respondent's page only for that respondent. */
export async function settleWaiting(poll, asOrganiser) {
  const d = asOrganiser ? db : guestDb, uid = asOrganiser ? auth.currentUser.uid : guestId(), load = () => Promise.all([getClaims(poll.id, d), getWaiting(poll.id, d)]);
  let [claims, waiting] = await load(), due = poll.waitlist === 'first' ? dueSpaces(poll, claims, waiting).filter(w => asOrganiser || w.rid === uid) : [], n = 0;
  while (due.length && n++ < 200) { await giveSpace(d, poll, due[0], claims, uid); const tried = due[0]; [claims, waiting] = await load(); due = dueSpaces(poll, claims, waiting).filter(w => (asOrganiser || w.rid === uid) && !(w.slot === tried.slot && w.rid === tried.rid)); }
  return { claims, waiting };
}
/** The organiser chooses who gets a free place. */
export async function chooseWaiting(poll, slot, rid) {
  const [claims, waiting] = await Promise.all([getClaims(poll.id, db), getWaiting(poll.id, db)]), w = waiting.find(w => w.slot === slot && w.rid === rid);
  return !!w && giveSpace(db, poll, w, claims, auth.currentUser.uid);
}

// ---- Proposed alternatives in a group poll

export const getProposals = async (id, asOrganiser = false) => (await fb.getDocs(sub(asOrganiser ? db : guestDb, id, 'proposals'))).docs.map(d => { const p = d.data(); return { id: p.slot, start: p.start, end: p.end, allDay: p.allDay, weekly: p.weekly, by: p.name, note: p.note, uid: p.uid, doc: d.id, at: p.at?.toMillis() ?? 0 }; }).sort((a, b) => a.at - b.at);
export const removeProposal = (id, name) => deleteAll([fb.doc(db, 'polls', id, 'proposals', name)]);
/** Makes proposals normal times of the poll, with the answers that they already have. */
export async function acceptProposals(poll, proposals, changes = {}) {
  const batch = fb.writeBatch(db), slots = [...poll.slots, ...proposals.map(p => ({ id: p.id, start: p.start, end: p.end, allDay: p.allDay, label: p.label ?? '', places: null, ...(p.weekly ? { weekly: true } : {}) }))];
  batch.update(pollRef(db, poll.id), { ...changes, slots, expireAt: expiry({ ...poll, slots }, Date.now()), updatedAt: Date.now() });
  for (const p of proposals) batch.delete(fb.doc(db, 'polls', poll.id, 'proposals', p.doc));
  await batch.commit();
}
export const MAX_PROPOSALS = 20;
/** `proposals`: { add, remove } with new times to propose and the names of own proposals to take back. Gives the answers as they were saved. */
export async function submitResponse(poll, response, proposals = null) {
  await guestAuth.authStateReady();
  // The guest id is only made on submitting, so simply opening a link leaves no trace.
  const u = guestAuth.currentUser ?? (await fb.signInAnonymously(guestAuth)).user;
  // The limits may have changed since the page was opened.
  poll = await getPoll(poll.id) ?? poll;
  return writeResponse(guestDb, poll, u.uid, u.uid, response, true, proposals);
}

/** Takes back the response of this browser. Places are given up first, so that they pass on to anyone who waits. */
export async function withdraw(poll, mine) {
  const uid = guestId(), id = poll.id; poll = await getPoll(id) ?? poll;
  if (Object.keys(poll.caps ?? {}).length) await writeResponse(guestDb, poll, mine.id, uid, { name: mine.name, answers: {}, comment: '', invite: mine.invite ?? '' }, false);
  const batch = fb.writeBatch(guestDb);
  if (poll.proposals) (await getProposals(id)).filter(p => p.uid === uid).forEach(p => batch.delete(fb.doc(guestDb, 'polls', id, 'proposals', p.doc)));
  if (poll.type === 'dates') batch.delete(fb.doc(guestDb, 'polls', id, 'tally', uid));
  batch.delete(fb.doc(guestDb, 'polls', id, 'responses', mine.id));
  await batch.commit();
}

/** The dates that others marked, without names. The id of each is only used to leave out one's own. */
export const getTally = async id => (await fb.getDocs(sub(guestDb, id, 'tally'))).docs.map(d => ({ id: d.id, answers: d.data().answers }));

export class SlotFull extends Error {}

async function writeResponse(d, poll, rid, uid, response, notify, proposals = null) {
  for (let attempt = 0; ; attempt++) {
    const batch = fb.writeBatch(d), answers = { ...response.answers };
    if (poll.type === 'dates') batch.set(fb.doc(d, 'polls', poll.id, 'tally', rid), { answers: response.answers });
    let claiming = false;
    if (Object.keys(poll.caps ?? {}).length) {
      const [claims, waiting] = await Promise.all([getClaims(poll.id, d), poll.waitlist ? getWaiting(poll.id, d) : []]); let passed = 0;
      const wanted = slot => ['y', 'w'].includes(answers[slot]), ref = slot => fb.doc(d, 'polls', poll.id, 'waiting', `${slot}__${rid}`);
      for (const c of claims) if (c.rid === rid && !wanted(c.slot)) {
        // The place goes straight to the first person waiting. The database allows a few of these at a time, and later ones follow when someone opens the poll.
        const next = poll.waitlist === 'first' && passed < 4 && queueOf(c.slot, claims, waiting).find(w => !w.given && w.rid !== rid);
        if (next) { batch.update(c.ref, { uid: next.uid, rid: next.rid }); batch.update(next.ref, { given: c.ref.id }); passed++; claiming = true; } else batch.delete(c.ref);
      }
      for (const [slot, cap] of Object.entries(poll.caps)) {
        const waits = waiting.some(w => w.slot === slot && w.rid === rid), held = claims.some(c => c.slot === slot && c.rid === rid), left = spacesLeft(poll, { id: slot, places: cap }, claims, waiting, rid);
        if (answers[slot] === 'w' && (held || left > 0)) answers[slot] = 'y'; // A place came free in the meantime.
        if (answers[slot] === 'w') { if (!poll.waitlist) throw new SlotFull(slot); if (!waits) batch.set(ref(slot), { uid, rid, at: fb.serverTimestamp() }); continue; }
        if (waits) batch.delete(ref(slot));
        if (answers[slot] !== 'y' || held) continue;
        const taken = new Set(claims.filter(c => c.slot === slot).map(c => c.n));
        const n = Array.from({ length: cap }, (_, i) => i).find(i => !taken.has(i));
        if (n === undefined || left < 1) throw new SlotFull(slot);
        batch.set(fb.doc(d, 'polls', poll.id, 'claims', `${slot}__${n}`), { uid, rid });
        claiming = true;
      }
    }
    batch.set(fb.doc(d, 'polls', poll.id, 'responses', rid), { ...response, answers, uid, updatedAt: fb.serverTimestamp() });
    if (proposals) {
      const used = new Set((await getProposals(poll.id)).filter(p => p.uid === uid && !proposals.remove.includes(p.doc)).map(p => +p.doc.split('_')[1])), free = Array.from({ length: MAX_PROPOSALS }, (_, i) => i).filter(i => !used.has(i) && !proposals.remove.includes(`${uid}_${i}`));
      proposals.remove.forEach(name => batch.delete(fb.doc(d, 'polls', poll.id, 'proposals', name)));
      proposals.add.slice(0, free.length).forEach((p, i) => batch.set(fb.doc(d, 'polls', poll.id, 'proposals', `${uid}_${free[i]}`), { uid, name: response.name, slot: p.id, start: p.start, end: p.end, allDay: !!p.allDay, weekly: !!p.weekly, note: p.note ?? '', at: fb.serverTimestamp() }));
    }
    if (notify && !poll.keyed) batch.set(fb.doc(d, 'queue', `${poll.id}_response_${uid}`), { pollId: poll.id, kind: 'response', at: fb.serverTimestamp() });
    try { await batch.commit(); return answers; } catch (e) {
      // Someone else took the same place between reading and writing: look again.
      if (!claiming || attempt >= 4 || e.code !== 'permission-denied') throw e;
    }
  }
}

// ---- Allocation of a preference ranking, only for the organiser

const allocationRef = id => fb.doc(db, 'polls', id, 'private', 'allocation');
export const getAllocation = async id => (await fb.getDoc(allocationRef(id))).data() ?? null;
/** `share` holds the time of each respondent, as [response id, time id or null], when the organiser confirms the allocation or takes it back. */
export async function saveAllocation(id, data, share = []) {
  for (let i = 0; i < share.length; i += 200) { const b = fb.writeBatch(db); for (const [rid, slot] of share.slice(i, i + 200)) { const ref = fb.doc(db, 'polls', id, 'allocated', rid); slot ? b.set(ref, { slot }) : b.delete(ref); } await b.commit(); }
  const b = fb.writeBatch(db); data ? b.set(allocationRef(id), data) : b.delete(allocationRef(id)); await b.commit();
}
/** The confirmed time of the person in this browser, as the id of the time. */
export const getAllocated = async id => (await fb.getDoc(fb.doc(guestDb, 'polls', id, 'allocated', guestId()))).data()?.slot ?? null;

// ---- Cascading bookings

/** An ID as people may type it: capitals, spaces and hyphens do not count. */
export const plainCode = code => String(code).normalize('NFKC').toUpperCase().replace(/[\s\p{Pd}]/gu, '');
/** The name of the document that an ID opens. The ID itself is only stored in the organiser's private table. */
export async function ticketId(id, code) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${id}:${plainCode(code)}`));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const getCascade = async id => (await fb.getDoc(fb.doc(db, 'polls', id, 'private', 'cascade'))).data() ?? null;
/** The documents that a cascade writes for its respondents, by path, to save only what changed. */
export async function getCascadeDocs(id) {
  const out = new Map();
  for (const name of ['tickets', 'people']) for (const d of (await fb.getDocs(sub(db, id, name))).docs) out.set(`${name}/${d.id}`, d.data());
  return out;
}
/** `changes`: pairs of a path below the poll and its new contents, or null to delete it. With `poll`, those fields change in the last step. */
export async function saveCascade(id, changes, poll = null) {
  for (let i = 0; i < changes.length || (poll && !i); i += 200) {
    const batch = fb.writeBatch(db);
    for (const [path, data] of changes.slice(i, i + 200)) { const ref = fb.doc(db, 'polls', id, ...path.split('/')); data ? batch.set(ref, data) : batch.delete(ref); }
    if (poll && i + 200 >= changes.length) batch.update(pollRef(db, id), { ...poll, updatedAt: Date.now() });
    await batch.commit();
  }
}
export async function saveCascadeResponse(id, rid, response) {
  const batch = fb.writeBatch(db);
  batch.set(fb.doc(db, 'polls', id, 'responses', rid), { comment: '', invite: '', ...response, uid: response.uid ?? auth.currentUser.uid, updatedAt: fb.serverTimestamp() });
  await batch.commit();
}
export async function getTicket(id, code) {
  const ticket = await ticketId(id, code), s = await fb.getDoc(fb.doc(guestDb, 'polls', id, 'tickets', ticket));
  return s.exists() ? { ...s.data(), ticket } : null;
}
export const getPeople = async id => (await fb.getDocs(sub(guestDb, id, 'people'))).docs.map(d => ({ id: d.id, ...d.data() }));
/** The response with this id if it came from this browser, null if there is none, and { other: true } if it came from elsewhere. */
export async function getCascadeResponse(id, rid) {
  await guestAuth.authStateReady();
  try { const s = await fb.getDoc(fb.doc(guestDb, 'polls', id, 'responses', rid)); return s.exists() ? readResponse(s) : null; }
  catch (e) { if (e.code !== 'permission-denied') throw e; return { other: true }; }
}
export async function guestReady() { await guestAuth.authStateReady(); return guestId() ?? (await fb.signInAnonymously(guestAuth)).user.uid; }
export const guestKnown = async () => { await guestAuth.authStateReady(); return guestId(); };
export async function submitCascade(poll, rid, response) {
  const uid = await guestReady(), batch = fb.writeBatch(guestDb);
  batch.set(fb.doc(guestDb, 'polls', poll.id, 'responses', rid), { comment: '', invite: '', ...response, uid, updatedAt: fb.serverTimestamp() });
  if (!poll.keyed) batch.set(fb.doc(guestDb, 'queue', `${poll.id}_response_${uid}`), { pollId: poll.id, kind: 'response', at: fb.serverTimestamp(), rid });
  await batch.commit();
}
/** Changes only the final time, because the respondent may have changed their answers in the meantime. */
export const saveFinalTime = (id, rid, slot) => fb.updateDoc(fb.doc(db, 'polls', id, 'responses', rid), { reasons: slot ? { final: slot } : {}, updatedAt: fb.serverTimestamp() });
