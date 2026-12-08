'use client';

import {
  CheckCircle2,
  HelpCircle,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useState } from 'react';
import { formatAuthProviderLabel } from '@/lib/auth-providers';
import { apiFetch, setAuthToken } from '@/lib/client-api';
import { resendVerificationEmail, signOutFirebase } from '@/lib/firebase/client';
import type { UserRole } from '@/lib/types';

interface AccountHelpViewProps {
  mode: 'account' | 'help';
  user: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    planId: string;
    authProvider?: 'google.com' | 'password';
    emailVerified?: boolean;
  } | null;
  onSessionChanged: () => Promise<void>;
  onOpenAuth: (mode?: 'signin' | 'signup') => void;
}

export function AccountHelpView({
  mode,
  user,
  onSessionChanged,
  onOpenAuth,
}: AccountHelpViewProps) {
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busyResend, setBusyResend] = useState(false);

  const [ticketCategory, setTicketCategory] = useState<
    'failed_job' | 'billing_dispute' | 'analysis_quality' | 'feedback'
  >('feedback');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketSent, setTicketSent] = useState(false);

  const handleSignOut = async () => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      await signOutFirebase().catch(() => undefined);
      await apiFetch('/api/auth/session', {
        method: 'POST',
        body: JSON.stringify({ action: 'logout' }),
      });
      setAuthToken(null);
      await onSessionChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  };

  const handleResendVerification = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setBusyResend(true);
    try {
      await resendVerificationEmail();
      setAuthNotice(`Verification email resent to ${user?.email ?? 'your inbox'}.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setBusyResend(false);
    }
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth('signin');
      return;
    }
    await apiFetch('/api/support', {
      method: 'POST',
      body: JSON.stringify({
        category: ticketCategory,
        subject: ticketSubject,
        message: ticketMessage,
      }),
    });
    setTicketSubject('');
    setTicketMessage('');
    setTicketSent(true);
  };

  if (mode === 'help') {
    return (
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#140e0b]">
            Help, Transparency & Alpha Disclosures
          </h1>
          <p className="text-xs sm:text-sm text-[#5d534b]">
            Workflow guidance, known reconstruction boundaries, privacy handling, and direct support.
          </p>
        </div>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="bg-white border border-[#dfd9cf] rounded-2xl p-5 space-y-2">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-[#140e0b]">
              <HelpCircle className="w-4 h-4 text-[#c2410c]" />
              <span>How Video-to-Storyboard Works</span>
            </div>
            <p className="text-xs text-[#5d534b] leading-relaxed">
              Upload MP4, MOV, or WebM (or load the 12s sample clip), confirm the credit estimate
              before starting analysis, review scenes and Observed vs. Inferred markers, refine
              prompts or generate approved reference images, and download a portable ZIP package at 0
              extra credits.
            </p>
          </div>

          <div className="bg-white border border-[#dfd9cf] rounded-2xl p-5 space-y-2">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-[#140e0b]">
              <ShieldAlert className="w-4 h-4 text-[#c2410c]" />
              <span>Known Alpha Scope & Accuracy Limits</span>
            </div>
            <p className="text-xs text-[#5d534b] leading-relaxed">
              Analysis interprets visible keyframes only; unseen backs of objects, off-screen
              geometry, and exact lens focal lengths are estimates and labeled Inferred. Generative
              image models may vary across renders—use explicit Approval to lock final references.
            </p>
          </div>

          <div className="bg-white border border-[#dfd9cf] rounded-2xl p-5 space-y-2 md:col-span-2">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-[#140e0b]">
              <Lock className="w-4 h-4 text-[#c2410c]" />
              <span>Privacy, Private Storage & Third-Party AI Disclosure</span>
            </div>
            <p className="text-xs text-[#5d534b] leading-relaxed">
              Uploaded videos, keyframes, and generated assets are stored privately per user account
              and served only through authenticated ownership checks. Extracted frames, audio
              snippets, and prompts are sent to configured Gemini AI endpoints solely to execute your
              requested jobs. ZIP exports exclude internal logs and credentials.
            </p>
          </div>
        </section>

        <section className="bg-white border border-[#dfd9cf] rounded-2xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#140e0b]">
            Submit Alpha Feedback or Billing Dispute
          </h2>
          {ticketSent && (
            <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Ticket logged for operations review.</span>
            </div>
          )}
          <form onSubmit={handleSupportSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#140e0b] mb-1">Category</label>
                <select
                  value={ticketCategory}
                  onChange={(e) =>
                    setTicketCategory(
                      e.target.value as
                        | 'failed_job'
                        | 'billing_dispute'
                        | 'analysis_quality'
                        | 'feedback'
                    )
                  }
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white border border-[#dfd9cf] rounded-xl"
                >
                  <option value="feedback">General Product Feedback</option>
                  <option value="analysis_quality">Storyboard Analysis Quality</option>
                  <option value="failed_job">Stuck or Failed Job</option>
                  <option value="billing_dispute">Credit / Billing Dispute</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#140e0b] mb-1">Subject</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Brief summary..."
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs border border-[#dfd9cf] rounded-xl"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#140e0b] mb-1">Details</label>
              <textarea
                rows={3}
                required
                minLength={8}
                value={ticketMessage}
                onChange={(e) => setTicketMessage(e.target.value)}
                placeholder="Include project name or job details if reporting an issue..."
                className="w-full px-3 py-2 text-xs border border-[#dfd9cf] rounded-xl"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] sm:min-h-[38px] px-5 py-2 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl"
            >
              {user ? 'Send Support Request' : 'Sign In to Send Request'}
            </button>
          </form>
        </section>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="space-y-5 max-w-xl">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#140e0b]">
            Account & Access
          </h1>
          <p className="text-xs sm:text-sm text-[#5d534b]">
            Sign in or create an account with Google or email to access your workspaces.
          </p>
        </div>

        <section className="bg-white border border-[#dfd9cf] rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#140e0b]">
            You are not signed in
          </h2>
          <p className="text-xs text-[#5d534b] leading-relaxed">
            Sign in with your Google account or email address to create video breakdowns, save
            continuity profiles, and manage your credits.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onOpenAuth('signup')}
              className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl"
            >
              Sign up
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('signin')}
              className="min-h-[44px] px-5 py-2 text-xs font-semibold text-[#140e0b] bg-[#ebe6de] hover:bg-[#dfd9cf] rounded-xl"
            >
              Log in
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-[#140e0b]">Account & Access</h1>
        <p className="text-xs sm:text-sm text-[#5d534b]">
          Manage your signed-in Google or Email identity, verification state, and session access.
        </p>
      </div>

      {authNotice && (
        <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl">
          {authNotice}
        </div>
      )}
      {authError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
          {authError}
        </div>
      )}

      <section className="bg-white border border-[#dfd9cf] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#140e0b]">
            <UserCheck className="w-4 h-4 text-emerald-700" />
            <span>{user.name}</span>
          </div>
          <div className="text-xs text-[#5d534b] font-mono">
            {user.email} · {formatAuthProviderLabel(user.authProvider)} · {user.planId} plan
          </div>
          <div className="text-xs text-[#5d534b]">
            {user.emailVerified !== false
              ? 'Email verified'
              : 'Email verification pending — check your inbox to enable cloud profile sync'}
          </div>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-[#140e0b] border border-[#dfd9cf] hover:border-[#b8afa2] rounded-xl shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </section>

      {user.authProvider === 'password' && user.emailVerified === false && (
        <section className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
              <MailCheck className="w-4 h-4" />
              <span>Verify your email address</span>
            </div>
            <p className="text-xs text-amber-800">
              Confirm the verification link sent to {user.email}, then refresh your session.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResendVerification}
            disabled={busyResend}
            className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl shrink-0"
          >
            {busyResend ? 'Sending...' : 'Resend Link'}
          </button>
        </section>
      )}

      <section className="bg-white border border-[#dfd9cf] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-sm font-bold text-[#140e0b]">Switch Account</h2>
          <p className="text-xs text-[#5d534b]">
            Sign in with a different Google account or email address. Supported providers: Google
            and Email only.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenAuth('signin')}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#140b07] hover:bg-[#2b1409] rounded-xl shrink-0 whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Switch Account</span>
        </button>
      </section>
    </div>
  );
}
