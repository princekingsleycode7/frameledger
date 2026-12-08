'use client';

import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';
import {
  formatFirebaseAuthClientError,
  isAllowedAuthProvider,
  normalizeAuthDisplayName,
} from '@/lib/auth-providers';

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}

export function extractFirebaseErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return undefined;
}

export async function signInWithGoogle(): Promise<FirebaseUser> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const credential = await signInWithPopup(auth, provider);
    return credential.user;
  } catch (err) {
    const code = extractFirebaseErrorCode(err);
    throw new Error(
      formatFirebaseAuthClientError(code, err instanceof Error ? err.message : undefined)
    );
  }
}

export async function signUpWithEmail(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: FirebaseUser; verificationSent: boolean }> {
  const cleanName = input.name.trim();
  const cleanEmail = input.email.trim();
  if (cleanName.length < 2) {
    throw new Error('Please enter your full name (at least 2 characters).');
  }
  if (!cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (input.password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  try {
    const credential = await createUserWithEmailAndPassword(auth, cleanEmail, input.password);
    await updateProfile(credential.user, { displayName: cleanName });
    let verificationSent = false;
    try {
      await sendEmailVerification(credential.user);
      verificationSent = true;
    } catch {
      verificationSent = false;
    }
    return { user: credential.user, verificationSent };
  } catch (err) {
    const code = extractFirebaseErrorCode(err);
    throw new Error(
      formatFirebaseAuthClientError(code, err instanceof Error ? err.message : undefined)
    );
  }
}

export async function signInWithEmail(input: {
  email: string;
  password: string;
}): Promise<FirebaseUser> {
  const cleanEmail = input.email.trim();
  if (!cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (!input.password) {
    throw new Error('Please enter your password.');
  }

  try {
    const credential = await signInWithEmailAndPassword(auth, cleanEmail, input.password);
    return credential.user;
  } catch (err) {
    const code = extractFirebaseErrorCode(err);
    throw new Error(
      formatFirebaseAuthClientError(code, err instanceof Error ? err.message : undefined)
    );
  }
}

export async function resetEmailPassword(email: string): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail.includes('@')) {
    throw new Error('Enter the email address for your account.');
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err) {
    const code = extractFirebaseErrorCode(err);
    throw new Error(
      formatFirebaseAuthClientError(code, err instanceof Error ? err.message : undefined)
    );
  }
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('You must be signed in to send a verification link.');
  }
  try {
    await sendEmailVerification(auth.currentUser);
  } catch (err) {
    const code = extractFirebaseErrorCode(err);
    throw new Error(
      formatFirebaseAuthClientError(code, err instanceof Error ? err.message : undefined)
    );
  }
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

/**
 * Syncs verified user profile to Firestore `/users/{uid}` in compliance with security rules.
 * Skips Firestore write until `emailVerified === true` so new email signups do not trip verified-user rules.
 */
export async function syncVerifiedUserProfile(firebaseUser: FirebaseUser): Promise<void> {
  if (!firebaseUser.email || !firebaseUser.emailVerified) return;
  const rawProvider = firebaseUser.providerData[0]?.providerId ?? 'password';
  if (!isAllowedAuthProvider(rawProvider)) return;

  const userPath = `users/${firebaseUser.uid}`;
  const ref = doc(db, 'users', firebaseUser.uid);
  const displayName = normalizeAuthDisplayName(firebaseUser.displayName, firebaseUser.email);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName,
        authProvider: rawProvider,
        role: 'creator',
        planId: 'free',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.displayName !== displayName) {
      await updateDoc(ref, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribeFirebaseAuthReady(
  callback: (user: FirebaseUser | null) => void
): () => void {
  return onAuthStateChanged(auth, callback);
}
