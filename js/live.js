import * as fb from '../vendor/live.js';
import { firebaseConfig } from './config.js';

// Taken places as they change. Only pages with limited places load this, because it needs the larger Firestore library.
// It signs nobody in: places are readable for everyone with the link, and hold no names.
const db = fb.getFirestore(fb.initializeApp(firebaseConfig, 'live'));
if (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emulator')) fb.connectFirestoreEmulator(db, '127.0.0.1', 8080);

const watch = (id, name, changed, read) => fb.onSnapshot(fb.collection(db, 'polls', id, name), { includeMetadataChanges: true },
  // What the browser still remembers can be older than what the page has just loaded, so only the server counts.
  s => { if (!s.metadata.fromCache) changed(read(s)); },
  // Without live updates everything still works: places are checked again on sending.
  e => console.warn('No live updates:', e.code));
const claimsOf = s => s.docs.map(d => ({ slot: d.id.split('__')[0], n: +d.id.split('__')[1], who: d.id.split('__')[1], rid: d.data().rid }));
const waitingOf = s => s.docs.map(d => ({ slot: d.id.split('__')[0], at: d.data({ serverTimestamps: 'estimate' }).at?.toMillis() ?? Date.now(), rid: d.data().rid }));
/** Calls `changed` with all taken places and everyone on a waiting list, now and after every change. Returns a function that stops it. */
export function watchClaims(id, changed, waitlist = false) {
  let claims = null, waiting = waitlist ? null : []; const tell = () => { if (claims && waiting) changed(claims, waiting); };
  const ends = [watch(id, 'claims', l => { claims = l; tell(); }, claimsOf), ...(waitlist ? [watch(id, 'waiting', l => { waiting = l; tell(); }, waitingOf)] : [])];
  return () => ends.forEach(f => f());
}
