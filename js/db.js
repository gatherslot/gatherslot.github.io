import * as fb from '../vendor/firebase.js';
import { firebaseConfig, RETENTION_DAYS } from './config.js';
import { DAY, newId, reminderTime } from './slots.js';

// Two separate sign-ins: organisers use Google, and respondents get an anonymous id that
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

export const user = () => auth.currentUser;
export const authReady = () => auth.authStateReady();
export const signOut = () => fb.signOut(auth);
/** Google, Microsoft or GitHub, in their own window. This site never sees that password. */
export async function signIn(kind) {
  const provider = { google: () => new fb.GoogleAuthProvider(), microsoft: () => new fb.OAuthProvider('microsoft.com'), github: () => new fb.GithubAuthProvider() }[kind]();
  provider.setCustomParameters({ prompt: 'select_account' });
  // GitHub leaves out an address that is set to private unless it is asked for.
  if (kind === 'github') provider.addScope('user:email');
  if (emulator) {
    const id = new URLSearchParams(location.search).get('emulator') || 'ann';
    const token = JSON.stringify({ sub: id, email: `${id}@example.com`, email_verified: kind === 'google', name: id[0].toUpperCase() + id.slice(1) });
    await fb.signInWithCredential(auth, kind === 'microsoft' ? provider.credential({ idToken: token }) : provider.constructor.credential(token));
  } else await fb.signInWithPopup(auth, provider);
  if (!confirmed() && auth.currentUser.email) await sendConfirmation();
}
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
 * Emails are sent in the name of the organiser's address, so it has to be theirs. Google checks
 * that itself. Other addresses are confirmed with a link. firestore.rules enforces the same.
 */
export const confirmed = () => auth.currentUser.emailVerified || auth.currentUser.providerData.some(p => p.providerId === 'google.com');
/** Looks again after the link was opened, and fetches a pass that says so to the database. */
export async function checkConfirmed() {
  await auth.currentUser.reload();
  if (confirmed()) await auth.currentUser.getIdToken(true);
  return confirmed();
}

const pollRef = (d, id) => fb.doc(d, 'polls', id);
const sub = (d, id, name) => fb.collection(d, 'polls', id, name);
const settingsRef = id => fb.doc(db, 'polls', id, 'private', 'settings');
const readPoll = s => (s.exists() ? { ...s.data(), id: s.id } : null);
const readResponse = s => ({ ...s.data(), id: s.id, updatedAt: s.data().updatedAt?.toMillis() });
const byTime = (a, b) => a.updatedAt - b.updatedAt;

// ---- Organiser

export async function listPolls() {
  const s = await fb.getDocs(fb.query(fb.collection(db, 'polls'), fb.where('ownerUid', '==', auth.currentUser.uid)));
  return s.docs.map(readPoll).sort((a, b) => b.createdAt - a.createdAt);
}
export const countResponses = async id => (await fb.getCount(sub(db, id, 'responses'))).data().count;
export const getOwnPoll = async id => readPoll(await fb.getDoc(pollRef(db, id)));
export const getSettings = async id => (await fb.getDoc(settingsRef(id))).data();
export const getMailLog = async id => (await fb.getDoc(fb.doc(db, 'polls', id, 'private', 'mail'))).data()?.sent ?? {};
export const getResponses = async id => (await fb.getDocs(sub(db, id, 'responses'))).docs.map(readResponse).sort(byTime);

const expiry = (poll, now) => Math.max(now, ...poll.slots.map(s => s.end), poll.deadline ?? 0) + RETENTION_DAYS * DAY;

export async function savePoll(id, poll, settings) {
  const now = Date.now();
  const isNew = !id;
  id ??= newId(22);
  const data = {
    ...poll, ownerUid: auth.currentUser.uid, updatedAt: now, createdAt: poll.createdAt ?? now,
    caps: Object.fromEntries(poll.slots.filter(s => s.places).map(s => [s.id, s.places])),
    expireAt: expiry(poll, now),
  };
  delete data.id;
  const batch = fb.writeBatch(db);
  batch.set(pollRef(db, id), data);
  batch.set(settingsRef(id), { ...settings, email: auth.currentUser.email });
  await batch.commit();
  if (!isNew) await matchClaims(id, data.caps);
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
  closed: false, deadline, deadlineMailAt: deadline ?? 0, expireAt: expiry({ ...poll, deadline }, Date.now()),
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
  const lists = await Promise.all(['responses', 'claims', 'private'].map(n => fb.getDocs(sub(db, id, n))));
  // The poll goes with the last of its answers, so that open pages never find a poll that is half gone.
  await deleteAll([...lists.flatMap(l => l.docs.map(d => d.ref)), pollRef(db, id)]);
}
export async function deleteResponse(id, rid) {
  const claims = await fb.getDocs(fb.query(sub(db, id, 'claims'), fb.where('rid', '==', rid)));
  await deleteAll([...claims.docs.map(c => c.ref), fb.doc(db, 'polls', id, 'responses', rid)]);
}
export const saveAsOrganiser = (poll, rid, response) => writeResponse(db, poll, rid ?? `manual-${newId(12)}`, auth.currentUser.uid, response, false);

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
  return (await fb.getDocs(sub(d, id, 'claims'))).docs.map(c => ({ slot: c.id.split('__')[0], n: +c.id.split('__')[1], rid: c.data().rid, ref: c.ref }));
}
export async function submitResponse(poll, response) {
  await guestAuth.authStateReady();
  // The guest id is only made on submitting, so simply opening a link leaves no trace.
  const u = guestAuth.currentUser ?? (await fb.signInAnonymously(guestAuth)).user;
  // The limits may have changed since the page was opened.
  poll = await getPoll(poll.id) ?? poll;
  return writeResponse(guestDb, poll, u.uid, u.uid, response, true);
}

export class SlotFull extends Error {}

async function writeResponse(d, poll, rid, uid, response, notify) {
  for (let attempt = 0; ; attempt++) {
    const batch = fb.writeBatch(d);
    batch.set(fb.doc(d, 'polls', poll.id, 'responses', rid), { ...response, uid, updatedAt: fb.serverTimestamp() });
    let claiming = false;
    if (Object.keys(poll.caps ?? {}).length) {
      const claims = await getClaims(poll.id, d);
      for (const c of claims) if (c.rid === rid && response.answers[c.slot] !== 'y') batch.delete(c.ref);
      for (const [slot, cap] of Object.entries(poll.caps)) {
        if (response.answers[slot] !== 'y' || claims.some(c => c.slot === slot && c.rid === rid)) continue;
        const taken = new Set(claims.filter(c => c.slot === slot).map(c => c.n));
        const n = Array.from({ length: cap }, (_, i) => i).find(i => !taken.has(i));
        if (n === undefined || taken.size >= cap) throw new SlotFull(slot);
        batch.set(fb.doc(d, 'polls', poll.id, 'claims', `${slot}__${n}`), { uid, rid });
        claiming = true;
      }
    }
    if (notify) batch.set(fb.doc(d, 'queue', `${poll.id}_response_${uid}`), { pollId: poll.id, kind: 'response', at: fb.serverTimestamp() });
    try { return await batch.commit(); } catch (e) {
      // Someone else took the same place between reading and writing: look again.
      if (!claiming || attempt >= 4 || e.code !== 'permission-denied') throw e;
    }
  }
}
