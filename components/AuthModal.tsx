'use client';

import { Eye, EyeOff, Loader2, Mail, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { apiFetch, setAuthToken, setMediaToken } from '@/lib/client-api';
import {
  resetEmailPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  syncVerifiedUserProfile,
} from '@/lib/firebase/client';

export type AuthModalMode = 'signin' | 'signup' | 'reset';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  reason?: string | null;
  onClose: () => void;
  onAuthenticated: () => Promise<void>;
}

export function AuthModal({
  open,
  initialMode = 'signin',
  reason,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  if (!open) return null;

  return (
    <AuthModalContent
      initialMode={initialMode}
      reason={reason}
      onClose={onClose}
      onAuthenticated={onAuthenticated}
    />
  );
}

function AuthModalContent({
  initialMode = 'signin',
  reason,
  onClose,
  onAuthenticated,
}: Omit<AuthModalProps, 'open'>) {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busyGoogle, setBusyGoogle] = useState(false);
  const [busyEmail, setBusyEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isBusy = busyGoogle || busyEmail;

  const finishExchange = async (
    idToken: string,
    displayNameOverride?: string
  ): Promise<void> => {
    const exchanged = await apiFetch<{
      authenticated: boolean;
      token: string;
      mediaToken?: string;
    }>('/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({
        action: 'firebase_exchange',
        idToken,
        displayNameOverride,
      }),
    });

    if (exchanged.token) setAuthToken(exchanged.token);
    if (exchanged.mediaToken) setMediaToken(exchanged.mediaToken);
    await onAuthenticated();
  };

  const handleGoogleContinue = async () => {
    setError(null);
    setNotice(null);
    setBusyGoogle(true);
    try {
      const fbUser = await signInWithGoogle();
      const idToken = await fbUser.getIdToken();
      await finishExchange(idToken);
      void syncVerifiedUserProfile(fbUser).catch(() => {
        // Non-blocking background profile sync
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusyGoogle(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyEmail(true);

    try {
      if (mode === 'reset') {
        await resetEmailPassword(email);
        setNotice(`Password reset link sent to ${email.trim()}. Check your inbox and spam folder.`);
        return;
      }

      if (mode === 'signup') {
        const { user: fbUser, verificationSent } = await signUpWithEmail({
          name,
          email,
          password,
        });
        const idToken = await fbUser.getIdToken(true);
        await finishExchange(idToken, name.trim());
        setPassword('');
        if (verificationSent) {
          setNotice(`Account created. Verification email sent to ${email.trim()}.`);
        }
        onClose();
        return;
      }

      // mode === 'signin'
      const fbUser = await signInWithEmail({ email, password });
      const idToken = await fbUser.getIdToken();
      await finishExchange(idToken);
      setPassword('');
      void syncVerifiedUserProfile(fbUser).catch(() => {
        // Non-blocking background profile sync
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusyEmail(false);
    }
  };

  const switchMode = (nextMode: AuthModalMode) => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#140b07]/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-white border border-[#dfd9cf] rounded-t-3xl sm:rounded-3xl w-full max-w-md shadow-xl overflow-hidden max-h-[92vh] overflow-y-auto pb-safe">
        <div className="flex items-start justify-between gap-4 px-5 py-4 bg-[#140b07] text-white">
          <div className="space-y-1">
            <h2 id="auth-modal-title" className="font-display text-lg font-bold text-white">
              {mode === 'signup'
                ? 'Create your account'
                : mode === 'reset'
                  ? 'Reset your password'
                  : 'Sign in to FrameLedger'}
            </h2>
            <p className="text-xs text-[#fed7aa]">
              {reason || 'Continue with Google or your email address.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={onClose}
            disabled={isBusy}
            className="min-h-[40px] min-w-[40px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-xl text-white/75 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {mode !== 'reset' && (
            <>
              <button
                type="button"
                onClick={handleGoogleContinue}
                disabled={isBusy}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-[#dfd9cf] bg-white hover:bg-[#faf8f5] text-sm font-semibold text-[#140e0b] inline-flex items-center justify-center gap-3 transition-colors disabled:opacity-60"
              >
                {busyGoogle ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#c2410c]" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="w-5 h-5 rounded-full border border-[#dfd9cf] bg-[#faf8f5] text-[11px] font-bold text-[#c2410c] inline-flex items-center justify-center shrink-0"
                  >
                    G
                  </span>
                )}
                <span>{busyGoogle ? 'Connecting to Google...' : 'Continue with Google'}</span>
              </button>

              <div className="relative flex items-center justify-center">
                <div className="absolute inset-x-0 border-t border-[#ebe6de]" />
                <span className="relative bg-white px-3 text-[11px] font-medium text-[#5d534b]">
                  or continue with email
                </span>
              </div>

              <div className="grid grid-cols-2 p-1 bg-[#ebe6de] rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  disabled={isBusy}
                  className={`min-h-[38px] text-xs font-semibold rounded-lg transition-colors ${
                    mode === 'signin'
                      ? 'bg-white text-[#140e0b] shadow-xs'
                      : 'text-[#5d534b] hover:text-[#140e0b]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  disabled={isBusy}
                  className={`min-h-[38px] text-xs font-semibold rounded-lg transition-colors ${
                    mode === 'signup'
                      ? 'bg-white text-[#140e0b] shadow-xs'
                      : 'text-[#5d534b] hover:text-[#140e0b]'
                  }`}
                >
                  Create Account
                </button>
              </div>
            </>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl leading-relaxed"
            >
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl leading-relaxed flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-[#140e0b] mb-1">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Kemi Adeyemi"
                  disabled={isBusy}
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#dfd9cf] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#140e0b] mb-1">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@studio.com"
                disabled={isBusy}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#dfd9cf] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
              />
            </div>

            {mode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="text-xs font-medium text-[#140e0b]">
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-[11px] font-medium text-[#c2410c] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'signup' ? 8 : 1}
                    maxLength={128}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'Minimum 8 characters' : 'Enter password'}
                    disabled={isBusy}
                    className="w-full min-h-[44px] pl-3 pr-11 py-2 text-sm border border-[#dfd9cf] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[#5d534b] hover:text-[#140e0b] rounded-lg"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[48px] px-5 py-2.5 text-sm font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {busyEmail ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Mail className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {mode === 'signup'
                  ? busyEmail
                    ? 'Creating account...'
                    : 'Create Account with Email'
                  : mode === 'reset'
                    ? busyEmail
                      ? 'Sending link...'
                      : 'Send Reset Link'
                    : busyEmail
                      ? 'Signing in...'
                      : 'Sign In with Email'}
              </span>
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="w-full min-h-[40px] text-xs font-medium text-[#5d534b] hover:text-[#140e0b]"
              >
                Back to Sign In
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
