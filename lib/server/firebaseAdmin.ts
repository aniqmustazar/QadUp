// Admin SDK for route handlers only. Reads env names from guide §11.4; client rules deny all (05 §6).
import 'server-only';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export function adminDb(): Firestore {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  const app = getApps()[0] ?? initializeApp(
    clientEmail && privateKey
      // Fallback credential (Q-07): Vercel env keeps the key's newlines escaped as \n.
      ? { projectId, credential: cert({ projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, '\n') }) }
      // No key: Application Default Credentials. The emulator needs none (FIRESTORE_EMULATOR_HOST).
      // shortcut: Vercel OIDC → GCP_WORKLOAD_IDENTITY_PROVIDER / GCP_SERVICE_ACCOUNT_EMAIL is not wired (needs an
      // external_account credential and a package not installed); use the key fallback until T0 adds it.
      : { projectId },
  );
  return getFirestore(app);
}
