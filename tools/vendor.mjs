// Bundles the third-party libraries into /vendor, so the site needs no build step to deploy.
import { build } from 'esbuild';
import { copyFileSync } from 'node:fs';
const lib = (contents, outfile) => build({
  stdin: { contents, resolveDir: process.cwd() }, bundle: true, minify: true,
  format: 'esm', target: 'es2022', legalComments: 'eof', outfile,
});
await Promise.all([
  lib(`export { initializeApp } from 'firebase/app';
export { getAuth, connectAuthEmulator, signInAnonymously, signInWithPopup, signInWithCredential, GoogleAuthProvider, signOut, onAuthStateChanged } from 'firebase/auth';
export { getFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, getCount, query, where, writeBatch, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore/lite';`, 'vendor/firebase.js'),
  lib(`export { default } from 'write-excel-file/universal-single-thread';`, 'vendor/xlsx.js'),
]);
const f = 'node_modules/@fontsource-variable/stix-two-text/';
copyFileSync(f + 'files/stix-two-text-latin-wght-normal.woff2', 'fonts/stix-latin.woff2');
copyFileSync(f + 'files/stix-two-text-latin-ext-wght-normal.woff2', 'fonts/stix-latin-ext.woff2');
copyFileSync(f + 'LICENSE', 'fonts/STIX-OFL.txt');
// fonts/reyk-black.woff2 is copied from https://github.com/nwah/Reyk
