// Bundles the third-party libraries into /vendor, so the site needs no build step to deploy.
import { build } from 'esbuild';
import { copyFileSync } from 'node:fs';
const lib = (contents, outfile) => build({
  stdin: { contents, resolveDir: process.cwd() }, bundle: true, minify: true,
  format: 'esm', target: 'es2022', legalComments: 'eof', outfile,
});
await Promise.all([
  lib(`export { initializeApp } from 'firebase/app';
export { getAuth, connectAuthEmulator, signInAnonymously, signInWithPopup, signInWithCredential, linkWithPopup, linkWithCredential, unlink, updatePassword, EmailAuthProvider, GoogleAuthProvider, OAuthProvider, GithubAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, applyActionCode, verifyPasswordResetCode, confirmPasswordReset, updateProfile, verifyBeforeUpdateEmail, deleteUser, signOut, onAuthStateChanged } from 'firebase/auth';
export { getFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, getCount, query, where, writeBatch, updateDoc, deleteDoc, serverTimestamp, Timestamp } from 'firebase/firestore/lite';`, 'vendor/firebase.js'),
  lib(`export { initializeApp } from 'firebase/app';
export { getFirestore, connectFirestoreEmulator, collection, onSnapshot } from 'firebase/firestore';`, 'vendor/live.js'),
  lib(`export { default } from 'write-excel-file/universal-single-thread';`, 'vendor/xlsx.js'),
  lib(`export { default } from 'qrcode-generator';`, 'vendor/qr.js'),
]);
const f = 'node_modules/@fontsource-variable/atkinson-hyperlegible-next/';
copyFileSync(f + 'files/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'fonts/atkinson-latin.woff2');
copyFileSync(f + 'files/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2', 'fonts/atkinson-latin-ext.woff2');
copyFileSync(f + 'LICENSE', 'fonts/LICENSE');
