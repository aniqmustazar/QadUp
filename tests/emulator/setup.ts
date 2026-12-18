import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

export const PROJECT = 'qadup-staging';
export const HOST = process.env.FIRESTORE_EMULATOR_HOST;
// Guard: without the emulator the Admin SDK would reach a real project.
if (!HOST) throw new Error('FIRESTORE_EMULATOR_HOST is unset: run this suite under firebase emulators:exec');

if (!getApps().length) initializeApp({ projectId: PROJECT });
export const db = getFirestore();

export const clearFirestore = () =>
  fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
