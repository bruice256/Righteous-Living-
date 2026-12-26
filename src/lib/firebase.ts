import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  type UserCredential,
} from 'firebase/auth';
import { initializeFirestore, doc, getDocFromServer } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
    experimentalLongPollingOptions: { timeoutSeconds: 15 },
  },
  firebaseConfig.firestoreDatabaseId,
);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

export const OWNER_EMAIL = 'bruicetalentampereza@gmail.com';

export function isOwnerEmail(email?: string | null, emailVerified?: boolean): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === OWNER_EMAIL;
}

export function isOwnerAddress(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === OWNER_EMAIL;
}

export function isStandaloneAndroidWebView(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === 'localhost' && /Android/i.test(navigator.userAgent);
}

export async function signInWithEmail(email: string, password: string): Promise<UserCredential> {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function createAccountWithEmail(email: string, password: string): Promise<UserCredential> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (cred.user && !cred.user.emailVerified) {
    await sendEmailVerification(cred.user).catch(() => undefined);
  }
  return cred;
}

export async function resendVerificationEmail(): Promise<void> {
  if (auth.currentUser && !auth.currentUser.emailVerified) {
    await sendEmailVerification(auth.currentUser);
  }
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export function friendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. If this is your first time using email login, tap "Create account".';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to "Sign in" or tap "Forgot password?".';
    case 'auth/weak-password':
      return 'Please choose a password with at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not turned on yet. Enable it in Firebase Console → Authentication → Sign-in method → Email/Password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a minute and try again.';
    case 'auth/network-request-failed':
    case 'auth/popup-blocked':
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/unauthorized-domain':
      return 'Google popup sign-in is blocked inside Android APKs. Use your Email & Password above instead — it works directly inside this app.';
    default:
      return err instanceof Error ? err.message : 'Sign-in could not be completed.';
  }
}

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

export async function ensureFreshAuthToken(forceRefresh = false): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await Promise.race([
      user.getIdToken(forceRefresh),
      new Promise<void>((resolve) => setTimeout(resolve, 10000)),
    ]);
  } catch {
    // Ignore transient token refresh failures when offline or on slow connections
  }
}

export function isPermissionDeniedError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || '';
  if (code === 'permission-denied') return true;
  const msg = error instanceof Error ? error.message : String(error || '');
  return /missing or insufficient permissions|permission[-_\s]?denied/i.test(msg);
}

export function extractFriendlyErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!raw) return fallback;
  let inner = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      inner = parsed.error;
    }
  } catch {
    // Not JSON; continue with raw string
  }
  if (/missing or insufficient permissions|permission[-_\s]?denied/i.test(inner)) {
    return 'Permission needed — your sign-in session was refreshed. Please tap Save again. If it still fails, sign out once and sign back in.';
  }
  if (/unavailable|offline|network/i.test(inner)) {
    return 'You appear to be offline or the connection dropped. Please check your internet and try again.';
  }
  if (/quota|resource-exhausted/i.test(inner)) {
    return 'Free cloud daily quota reached for right now. Please try again shortly.';
  }
  return inner.length > 220 ? `${inner.slice(0, 217)}...` : inner;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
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
  throw new Error(extractFriendlyErrorMessage(errInfo.error));
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
