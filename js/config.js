// These values identify the Firebase project. They are public by design:
// access is controlled by firestore.rules, not by keeping them secret.
export const firebaseConfig = {
  apiKey: 'AIzaSyDdQFirrsRt4teJJyaBZ2faE0NTzcQhy-U',
  authDomain: 'gatherslot.firebaseapp.com',
  projectId: 'gatherslot',
  storageBucket: 'gatherslot.firebasestorage.app',
  messagingSenderId: '155217317460',
  appId: '1:155217317460:web:2f5cd8e55062d6049867c1',
};
export const RETENTION_DAYS = 90;
// Ways for organisers to sign in. Each one must also be switched on in Firebase, under Authentication > Sign-in method.
export const SIGN_IN = { google: true, microsoft: true, github: false, email: true };
