export const ALLOWED_AUTH_PROVIDERS = ['google.com', 'password'] as const;

export type AllowedAuthProvider = (typeof ALLOWED_AUTH_PROVIDERS)[number];

export function isAllowedAuthProvider(providerId?: string | null): providerId is AllowedAuthProvider {
  return providerId === 'google.com' || providerId === 'password';
}

export function normalizeAuthDisplayName(name?: string | null, email?: string | null): string {
  const cleaned = (name ?? '').trim().slice(0, 80);
  if (cleaned.length >= 2) return cleaned;
  const emailPrefix = (email ?? '').split('@')[0]?.trim() ?? '';
  if (emailPrefix.length >= 2) return emailPrefix.slice(0, 80);
  return 'Creator';
}

export function formatAuthProviderLabel(provider?: string | null): string {
  if (provider === 'google.com') return 'Google';
  if (provider === 'password') return 'Email & Password';
  return 'Account';
}

export function formatFirebaseAuthClientError(code?: string, fallbackMessage?: string): string {
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before finishing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Please allow popups for this site and try again.';
    case 'auth/cancelled-popup-request':
      return 'Sign-in request was replaced by another sign-in attempt.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication settings.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Enable Email/Password there or sign in with Google.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters (use 8+ characters for better security).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Double-check your credentials or reset your password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment before trying again.';
    case 'auth/network-request-failed':
      return 'Network error communicating with authentication service. Please check your connection.';
    default:
      return fallbackMessage || 'Authentication failed. Please try again.';
  }
}
