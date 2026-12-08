import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '@/firebase-applet-config.json';
import {
  isAllowedAuthProvider,
  normalizeAuthDisplayName,
  type AllowedAuthProvider,
} from '@/lib/auth-providers';

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  provider: AllowedAuthProvider;
}

function getFirebaseAdminApp(): App {
  if (!firebaseConfig.projectId || firebaseConfig.projectId === 'remixed-project-id') {
    throw new Error('Firebase authentication is not provisioned yet.');
  }
  const appName = 'frameledger-auth-verifier';
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;
  return initializeApp({ projectId: firebaseConfig.projectId }, appName);
}

/**
 * Verifies a Firebase ID token cryptographically using projectId only.
 * Per Firebase Admin SDK rules, verifyIdToken(token) needs no IAM roles and works on all tiers.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseIdentity> {
  if (!idToken || typeof idToken !== 'string' || idToken.length < 32) {
    throw new Error('Missing or invalid Firebase authentication token.');
  }

  const app = getFirebaseAdminApp();
  const decoded = await getAuth(app).verifyIdToken(idToken);

  const providerId = decoded.firebase?.sign_in_provider;
  if (!isAllowedAuthProvider(providerId)) {
    throw new Error('Only Google and Email sign-in providers are permitted.');
  }

  const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (!email) {
    throw new Error('An account email address is required to sign in.');
  }

  return {
    uid: decoded.uid,
    email,
    emailVerified: Boolean(decoded.email_verified),
    name: normalizeAuthDisplayName(
      typeof decoded.name === 'string' ? decoded.name : undefined,
      email
    ),
    provider: providerId,
  };
}
