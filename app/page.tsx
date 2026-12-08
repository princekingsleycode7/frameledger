'use client';

import { MotionConfig } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { AccountHelpView } from '@/components/AccountHelpView';
import { AdminConsoleView } from '@/components/AdminConsoleView';
import { AuthModal, type AuthModalMode } from '@/components/AuthModal';
import { CreditsBillingView } from '@/components/CreditsBillingView';
import { DashboardView } from '@/components/DashboardView';
import { GlobalImageStudioView } from '@/components/GlobalImageStudioView';
import { NewProjectModal } from '@/components/NewProjectModal';
import { ProjectsDirectoryView } from '@/components/ProjectsDirectoryView';
import { ProjectWorkspaceView, type WorkspaceTab } from '@/components/ProjectWorkspaceView';
import { TopNavShell, type AppSection } from '@/components/TopNavShell';
import { apiFetch, setAuthToken, setMediaToken } from '@/lib/client-api';
import {
  captureClientException,
  setClientErrorTrackingUser,
} from '@/lib/error-tracking';
import { auth, syncVerifiedUserProfile, testFirestoreConnection } from '@/lib/firebase/client';
import type {
  CreditAccount,
  Job,
  Project,
  QuotaSnapshot,
  SubscriptionPlanId,
  UserRole,
} from '@/lib/types';

interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  planId: SubscriptionPlanId;
  authProvider?: 'google.com' | 'password';
  emailVerified?: boolean;
}

interface SessionResponse {
  authenticated: boolean;
  user: SessionUser | null;
  token?: string;
  mediaToken?: string;
  creditAccount: CreditAccount | null;
  quota?: QuotaSnapshot | null;
}

type PendingAction =
  | { type: 'new_project' }
  | { type: 'navigate'; section: AppSection; tab?: WorkspaceTab }
  | null;

export default function HomePage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [archivedProjects, setArchivedProjects] = useState<Project[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [creditAccount, setCreditAccount] = useState<CreditAccount | null>(null);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [paymentBanner, setPaymentBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<AppSection>('dashboard');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('storyboard');
  const [newProjectOpen, setNewProjectOpen] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('signin');
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const loadAllData = useCallback(async (): Promise<SessionUser | null> => {
    let sess = await apiFetch<SessionResponse>('/api/auth/session');

    // If browser has an active Firebase Auth user after reload or Paystack return, restore server session
    if (!sess.authenticated && auth.currentUser) {
      try {
        const idToken = await auth.currentUser.getIdToken();
        sess = await apiFetch<SessionResponse>('/api/auth/session', {
          method: 'POST',
          body: JSON.stringify({ action: 'firebase_exchange', idToken }),
        });
        void syncVerifiedUserProfile(auth.currentUser).catch(() => undefined);
      } catch {
        // Ignore stale client credential; render signed-out landing state
      }
    }

    if (!sess.authenticated || !sess.user) {
      setAuthToken(null);
      setClientErrorTrackingUser(null);
      setUser(null);
      setProjects([]);
      setArchivedProjects([]);
      setJobs([]);
      setCreditAccount(null);
      setQuota(null);
      setActiveProjectId(null);
      return null;
    }

    if (sess.token) setAuthToken(sess.token);
    if (sess.mediaToken) setMediaToken(sess.mediaToken);
    setClientErrorTrackingUser({
      id: sess.user.id,
      role: sess.user.role,
      planId: sess.user.planId,
    });
    setUser(sess.user);

    const listRes = await apiFetch<{
      projects: Project[];
      archivedProjects: Project[];
      jobs: Job[];
      creditAccount: CreditAccount | null;
      quota?: QuotaSnapshot | null;
    }>('/api/projects');

    setProjects(listRes.projects);
    setArchivedProjects(listRes.archivedProjects);
    setJobs(listRes.jobs);
    setCreditAccount(listRes.creditAccount ?? sess.creditAccount);
    setQuota(listRes.quota ?? sess.quota ?? null);
    setActiveProjectId((prev) => {
      if (prev && listRes.projects.some((p) => p.id === prev)) return prev;
      return listRes.projects[0]?.id ?? null;
    });

    return sess.user;
  }, []);

  useEffect(() => {
    let mounted = true;
    void testFirestoreConnection();

    (async () => {
      try {
        const signedInUser = await loadAllData();
        if (typeof window !== 'undefined' && signedInUser) {
          const url = new URL(window.location.href);
          const paystackRef =
            url.searchParams.get('paystack_ref') || url.searchParams.get('reference');
          if (paystackRef) {
            url.searchParams.delete('paystack_ref');
            url.searchParams.delete('reference');
            url.searchParams.delete('trxref');
            window.history.replaceState({}, '', url.pathname + url.search + url.hash);
            try {
              const verified = await apiFetch<{
                planId: SubscriptionPlanId;
                creditsGranted: number;
                amountNgn: number;
              }>('/api/payments/paystack/verify', {
                method: 'POST',
                body: JSON.stringify({ reference: paystackRef }),
              });
              await loadAllData();
              if (mounted) {
                setActiveSection('credits');
                setPaymentBanner({
                  type: 'success',
                  text: `Paystack payment verified! Plan is ${verified.planId.toUpperCase()} (+${verified.creditsGranted.toLocaleString()} credits).`,
                });
              }
            } catch (verifyErr) {
              if (mounted) {
                setActiveSection('credits');
                setPaymentBanner({
                  type: 'error',
                  text:
                    verifyErr instanceof Error
                      ? verifyErr.message
                      : 'Could not verify Paystack payment reference.',
                });
              }
            }
          }
        }
      } catch (err) {
        captureClientException(err, { stage: 'workspace_boot' });
        if (mounted) {
          setBootError(err instanceof Error ? err.message : 'Unable to load workspace.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadAllData]);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;

  const isAuthenticated = Boolean(user);

  const openAuthPrompt = (
    mode: AuthModalMode = 'signin',
    reason: string | null = null,
    nextAction: PendingAction = null
  ) => {
    setAuthModalMode(mode);
    setAuthModalReason(reason);
    setPendingAction(nextAction);
    setAuthModalOpen(true);
  };

  const handleProtectedNavigate = (sec: AppSection) => {
    if (sec === 'dashboard' || sec === 'help' || sec === 'account' || sec === 'credits') {
      setActiveSection(sec);
      return;
    }

    if (!user) {
      const sectionLabels: Record<AppSection, string> = {
        dashboard: 'Home',
        projects: 'Projects',
        workspace: 'Production Studio',
        image_studio: 'Image Studio',
        credits: 'Plans',
        help: 'Help & Support',
        account: 'Account',
        admin: 'Operations',
      };
      openAuthPrompt('signin', `Sign in or sign up with Google or email to access ${sectionLabels[sec]}.`, {
        type: 'navigate',
        section: sec,
      });
      return;
    }

    if (sec === 'workspace' && !activeProject && projects.length === 0) {
      setNewProjectOpen(true);
      return;
    }

    setActiveSection(sec);
  };

  const handleOpenProject = (projectId: string, tab?: WorkspaceTab) => {
    if (!user) {
      openAuthPrompt('signin', 'Sign in with Google or email to open your project studio.', {
        type: 'navigate',
        section: 'workspace',
        tab: tab ?? 'storyboard',
      });
      return;
    }
    setActiveProjectId(projectId);
    const target = projects.find((p) => p.id === projectId);
    setWorkspaceTab(tab ?? (target && target.shots.length > 0 ? 'storyboard' : 'source'));
    setActiveSection('workspace');
  };

  const handleRequestNewProject = () => {
    if (!user) {
      openAuthPrompt('signup', 'Sign up or sign in with Google or email to start a project.', {
        type: 'new_project',
      });
      return;
    }
    setNewProjectOpen(true);
  };

  const handleCreateProject = async (input: {
    name: string;
    clientOrCampaign: string;
    intent: string;
    targetFormat: string;
    aspectRatio: '16:9' | '9:16' | '1:1' | '4:3';
  }) => {
    const res = await apiFetch<{ project: Project }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    await loadAllData();
    setActiveProjectId(res.project.id);
    setWorkspaceTab('source');
    setActiveSection('workspace');
  };

  const refreshAll = useCallback(async (): Promise<void> => {
    await loadAllData();
  }, [loadAllData]);

  const handleAuthenticatedSuccess = async () => {
    const signedIn = await loadAllData();
    if (!signedIn) {
      setActiveSection('dashboard');
      return;
    }
    const action = pendingAction;
    setPendingAction(null);
    if (action?.type === 'new_project') {
      setNewProjectOpen(true);
    } else if (action?.type === 'navigate') {
      setActiveSection(action.section);
      if (action.tab) setWorkspaceTab(action.tab);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#140b07] flex items-center justify-center p-4">
        <div className="bg-[#1e120c] border border-[#3c2214] rounded-2xl p-6 w-full max-w-sm space-y-3">
          <div className="h-4 w-32 bg-[#ea580c]/30 rounded animate-pulse" />
          <div className="h-3.5 w-full bg-white/10 rounded animate-pulse" />
          <div className="h-3.5 w-2/3 bg-white/10 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen bg-[#f4f1ec] flex items-center justify-center p-4">
        <div className="bg-white border border-red-200 rounded-2xl p-6 max-w-md space-y-3">
          <h1 className="font-display text-lg font-bold text-[#140e0b]">Service Unavailable</h1>
          <p className="text-sm text-red-700">{bootError}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setBootError(null);
              void loadAllData().finally(() => setLoading(false));
            }}
            className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <TopNavShell
        activeSection={activeSection}
        onNavigate={handleProtectedNavigate}
        isAuthenticated={isAuthenticated}
        onOpenAuth={(mode = 'signin') => openAuthPrompt(mode)}
        userName={user?.name ?? null}
        userRole={user?.role ?? 'creator'}
        onNewProject={handleRequestNewProject}
      >
        {paymentBanner && activeSection !== 'credits' && (
          <div
            className={`mb-5 p-3.5 text-xs rounded-xl border flex items-center justify-between gap-3 ${
              paymentBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            <span>{paymentBanner.text}</span>
            <button
              type="button"
              onClick={() => setPaymentBanner(null)}
              className="font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeSection === 'dashboard' && (
          <DashboardView
            isAuthenticated={isAuthenticated}
            onNewProject={handleRequestNewProject}
            onSignUp={() =>
              openAuthPrompt(
                'signup',
                'Sign up with Google or email to start creating videos.',
                { type: 'new_project' }
              )
            }
            onLogIn={() =>
              openAuthPrompt(
                'signin',
                'Log in with Google or email to start creating videos.',
                { type: 'new_project' }
              )
            }
            onExploreProjects={() => handleProtectedNavigate('projects')}
            onOpenStudio={() => {
              if (!user) {
                openAuthPrompt(
                  'signin',
                  'Log in or sign up with Google or email to open the production studio.',
                  { type: 'navigate', section: 'workspace', tab: 'storyboard' }
                );
                return;
              }
              if (activeProject) {
                handleOpenProject(
                  activeProject.id,
                  activeProject.shots.length > 0 ? 'storyboard' : 'source'
                );
              } else {
                setNewProjectOpen(true);
              }
            }}
            onOpenCredits={() => setActiveSection('credits')}
          />
        )}

        {activeSection === 'projects' && user && (
          <ProjectsDirectoryView
            projects={projects}
            archivedProjects={archivedProjects}
            jobs={jobs}
            creditAccount={creditAccount}
            quota={quota}
            onOpenProject={(id) => handleOpenProject(id)}
            onNewProject={() => setNewProjectOpen(true)}
            onOpenCredits={() => setActiveSection('credits')}
            onRenameProject={async (id, name) => {
              await apiFetch(`/api/projects/${encodeURIComponent(id)}`, {
                method: 'PATCH',
                body: JSON.stringify({ action: 'update_meta', name }),
              });
              await refreshAll();
            }}
            onArchiveProject={async (id, archived) => {
              await apiFetch(`/api/projects/${encodeURIComponent(id)}`, {
                method: 'PATCH',
                body: JSON.stringify({ action: 'archive', archived }),
              });
              await refreshAll();
            }}
            onDeleteProject={async (id) => {
              await apiFetch(`/api/projects/${encodeURIComponent(id)}`, {
                method: 'DELETE',
              });
              await refreshAll();
            }}
          />
        )}

        {activeSection === 'workspace' && user && activeProject && (
          <ProjectWorkspaceView
            project={activeProject}
            jobs={jobs}
            userPlanId={user.planId}
            quota={quota}
            activeTab={workspaceTab}
            onChangeTab={setWorkspaceTab}
            onRefreshProject={refreshAll}
            onRefreshCredits={refreshAll}
            onOpenCredits={() => setActiveSection('credits')}
          />
        )}

        {activeSection === 'image_studio' && user && (
          <GlobalImageStudioView
            projects={projects}
            activeProjectId={activeProjectId}
            userPlanId={user.planId}
            quota={quota}
            onSelectProject={setActiveProjectId}
            onRefreshData={refreshAll}
            onOpenCredits={() => setActiveSection('credits')}
          />
        )}

        {activeSection === 'credits' && (
          <CreditsBillingView
            isAuthenticated={isAuthenticated}
            onCreditsChanged={refreshAll}
            onOpenAuth={(mode = 'signup') => openAuthPrompt(mode)}
            userEmail={user?.email ?? ''}
            initialBanner={paymentBanner}
            onDismissBanner={() => setPaymentBanner(null)}
          />
        )}

        {activeSection === 'help' && (
          <AccountHelpView
            mode="help"
            user={user}
            onSessionChanged={async () => {
              const u = await loadAllData();
              if (!u) setActiveSection('dashboard');
            }}
            onOpenAuth={(mode = 'signin') => openAuthPrompt(mode)}
          />
        )}

        {activeSection === 'account' && (
          <AccountHelpView
            mode="account"
            user={user}
            onSessionChanged={async () => {
              const u = await loadAllData();
              if (!u) setActiveSection('dashboard');
            }}
            onOpenAuth={(mode = 'signin') => openAuthPrompt(mode)}
          />
        )}

        {activeSection === 'admin' && user && <AdminConsoleView onSessionChanged={refreshAll} />}

        <NewProjectModal
          open={newProjectOpen}
          onClose={() => setNewProjectOpen(false)}
          onCreate={handleCreateProject}
        />

        <AuthModal
          key={`${authModalMode}-${authModalOpen ? 'open' : 'closed'}`}
          open={authModalOpen}
          initialMode={authModalMode}
          reason={authModalReason}
          onClose={() => {
            setAuthModalOpen(false);
            setPendingAction(null);
          }}
          onAuthenticated={handleAuthenticatedSuccess}
        />
      </TopNavShell>
    </MotionConfig>
  );
}
