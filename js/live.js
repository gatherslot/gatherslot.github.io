import * as fb from '../vendor/live.js';
import { firebaseConfig } from './config.js';

// Taken places as they change. Only pages with limited places load this, because it needs the larger Firestore library.
// It signs nobody in: places are readable for everyone with the link, and hold no names.
const db = fb.getFirestore(fb.initializeApp(firebaseConfig, 'live'));
if (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emulator')) fb.connectFirestoreEmulator(db, '127.0.0.1', 8080);

/** Calls `changed` with all taken places, now and after every change. Returns a function that stops it. */
export const watchClaims = (id, changed) => fb.onSnapshot(fb.collection(db, 'polls', id, 'claims'),
  s => changed(s.docs.map(d => ({ slot: d.id.split('__')[0], n: +d.id.split('__')[1], who: d.id.split('__')[1], rid: d.data().rid }))),
  // Without live updates everything still works: places are checked again on sending.
  e => console.warn('No live updates:', e.code));
