'use client';

import {
  ArrowUpRight,
  Clapperboard,
  Coins,
  FolderKanban,
  HelpCircle,
  Image as ImageIcon,
  LayoutDashboard,
  LogIn,
  Menu,
  ShieldCheck,
  UserCircle,
  UserPlus,
  X,
} from 'lucide-react';
import { useState } from 'react';

export type AppSection =
  | 'dashboard'
  | 'projects'
  | 'workspace'
  | 'image_studio'
  | 'credits'
  | 'help'
  | 'account'
  | 'admin';

interface TopNavShellProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  isAuthenticated: boolean;
  onOpenAuth: (mode?: 'signin' | 'signup') => void;
  userName: string | null;
  userRole: 'creator' | 'admin';
  onNewProject: () => void;
  children: React.ReactNode;
}

export function TopNavShell({
  activeSection,
  onNavigate,
  isAuthenticated,
  onOpenAuth,
  userName,
  userRole,
  onNewProject,
  children,
}: TopNavShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const guestPrimaryNavItems: {
    id: AppSection;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: 'Home', shortLabel: 'Home', icon: LayoutDashboard },
    { id: 'credits', label: 'Plans', shortLabel: 'Plans', icon: Coins },
    { id: 'account', label: 'Account', shortLabel: 'Account', icon: UserCircle },
    { id: 'help', label: 'Help & Support', shortLabel: 'Help', icon: HelpCircle },
  ];

  const authedPrimaryNavItems: {
    id: AppSection;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: 'Home', shortLabel: 'Home', icon: LayoutDashboard },
    { id: 'projects', label: 'Projects', shortLabel: 'Projects', icon: FolderKanban },
    { id: 'workspace', label: 'Studio', shortLabel: 'Studio', icon: Clapperboard },
    { id: 'image_studio', label: 'Images', shortLabel: 'Images', icon: ImageIcon },
    { id: 'credits', label: 'Plans', shortLabel: 'Plans', icon: Coins },
  ];

  const desktopAuthedNavItems: { id: AppSection; label: string }[] = [
    { id: 'dashboard', label: 'Home' },
    { id: 'projects', label: 'Projects' },
    { id: 'workspace', label: 'Studio' },
    { id: 'credits', label: 'Plans' },
    { id: 'account', label: 'Account' },
  ];

  const authedUtilityNavItems: {
    id: AppSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'account', label: 'Account', icon: UserCircle },
    { id: 'help', label: 'Help & Support', icon: HelpCircle },
    ...(userRole === 'admin'
      ? [{ id: 'admin' as const, label: 'Admin Console', icon: ShieldCheck }]
      : []),
  ];

  const handleSelect = (id: AppSection) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f1ec] text-[#140e0b]">
      {/* Top Navigation Bar: Minimal 2-item mobile header, clean 3-zone desktop bar */}
      <header className="h-12 lg:h-16 bg-[#140b07]/95 backdrop-blur-md border-b border-white/10 sticky top-0 z-30">
        <div className="max-w-[1280px] h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => handleSelect('dashboard')}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] rounded"
          >
            FrameLedger
          </button>

          {/* Zone 2 (Desktop lg+): 5 concise single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-7 text-sm font-medium"
          >
            {isAuthenticated ? (
              desktopAuthedNavItems.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleSelect(item.id)}
                    className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'text-white border-[#ea580c]'
                        : 'text-white/70 border-transparent hover:text-white hover:border-white/30'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })
            ) : (
              <>
                {guestPrimaryNavItems.map((item) => {
                  const isActive = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => handleSelect(item.id)}
                      className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'text-white border-[#ea580c]'
                          : 'text-white/70 border-transparent hover:text-white hover:border-white/30'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => onOpenAuth('signin')}
                  className="py-1.5 border-b-2 border-transparent text-white/80 hover:text-white hover:border-white/30 transition-colors whitespace-nowrap shrink-0"
                >
                  Log in
                </button>
              </>
            )}
          </nav>

          {/* Zone 3: Single primary CTA on desktop / Hamburger menu on mobile */}
          <div className="flex items-center shrink-0">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={onNewProject}
                className="hidden lg:inline-flex items-center gap-2.5 pl-4 pr-1.5 py-1.5 rounded-full border border-white/25 bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <span>Start a project</span>
                <span className="w-7 h-7 rounded-full bg-white text-[#c2410c] inline-flex items-center justify-center shrink-0">
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('signup')}
                className="hidden lg:inline-flex items-center gap-2.5 pl-4 pr-1.5 py-1.5 rounded-full border border-white/25 bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <span>Sign up</span>
                <span className="w-7 h-7 rounded-full bg-white text-[#c2410c] inline-flex items-center justify-center shrink-0">
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </button>
            )}

            <button
              type="button"
              aria-label="Open menu"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center text-white/90 hover:text-white rounded-lg"
            >
              <Menu className="w-6 h-6" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Menu Slide-Over Sheet */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-[#140b07]/70 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-full max-w-xs bg-[#140b07] text-white border-l border-white/10 p-5 pb-safe z-10 flex flex-col justify-between h-full overflow-y-auto">
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div>
                  <div className="font-display text-base font-bold text-white">FrameLedger</div>
                  <div className="text-xs text-white/65 truncate">
                    {isAuthenticated && userName ? userName : 'AI Production Studio'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setDrawerOpen(false)}
                  className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-lg text-white/75 hover:text-white hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav aria-label="Full navigation" className="space-y-1">
                {(isAuthenticated
                  ? [...authedPrimaryNavItems, ...authedUtilityNavItems]
                  : guestPrimaryNavItems
                ).map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      className={`w-full flex items-center justify-between px-3 min-h-[46px] rounded-xl text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-[#ea580c] text-white font-semibold'
                          : 'text-white/80 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-5 border-t border-white/10 space-y-2.5">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onNewProject();
                  }}
                  className="w-full min-h-[48px] inline-flex items-center justify-between px-4 py-2 rounded-full border border-white/25 bg-white/10 hover:bg-white/15 text-sm font-semibold text-white"
                >
                  <span>Start a project</span>
                  <span className="w-8 h-8 rounded-full bg-white text-[#c2410c] inline-flex items-center justify-center shrink-0">
                    <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onOpenAuth('signup');
                    }}
                    className="w-full min-h-[48px] inline-flex items-center justify-between px-4 py-2 rounded-full bg-[#c2410c] hover:bg-[#ea580c] text-sm font-semibold text-white transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                      <span>Sign up</span>
                    </span>
                    <span className="w-8 h-8 rounded-full bg-white text-[#c2410c] inline-flex items-center justify-center shrink-0">
                      <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onOpenAuth('signin');
                    }}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full border border-white/25 bg-white/5 hover:bg-white/10 text-sm font-semibold text-white transition-colors"
                  >
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                    <span>Log in</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Canvas */}
      <main
        className={
          activeSection === 'dashboard'
            ? 'flex-1 w-full pb-14 lg:pb-0'
            : 'flex-1 w-full max-w-[1280px] mx-auto px-3.5 pt-4 pb-24 sm:px-6 sm:pt-6 lg:pb-12'
        }
      >
        {children}
      </main>

      {/* Quiet Studio Footer */}
      <footer className="hidden lg:block border-t border-[#dfd9cf] bg-[#ebe6de]/60">
        <div className="max-w-[1280px] mx-auto px-6 py-4 flex items-center justify-between gap-6 text-xs text-[#5d534b]">
          <div className="flex items-center gap-2.5">
            <span className="font-display font-semibold text-[#140e0b]">FrameLedger</span>
            <span aria-hidden="true">·</span>
            <span>AI Video-to-Storyboard Production Studio</span>
          </div>

          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => handleSelect('dashboard')}
              className={`hover:text-[#140e0b] transition-colors whitespace-nowrap ${
                activeSection === 'dashboard' ? 'text-[#c2410c] font-semibold' : ''
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => handleSelect('credits')}
              className={`hover:text-[#140e0b] transition-colors whitespace-nowrap ${
                activeSection === 'credits' ? 'text-[#c2410c] font-semibold' : ''
              }`}
            >
              Plans
            </button>
            <button
              type="button"
              onClick={() => handleSelect('account')}
              className={`hover:text-[#140e0b] transition-colors whitespace-nowrap ${
                activeSection === 'account' ? 'text-[#c2410c] font-semibold' : ''
              }`}
            >
              Account
            </button>
            <button
              type="button"
              onClick={() => handleSelect('help')}
              className={`hover:text-[#140e0b] transition-colors whitespace-nowrap ${
                activeSection === 'help' ? 'text-[#c2410c] font-semibold' : ''
              }`}
            >
              Help & Support
            </button>
            {isAuthenticated ? (
              userRole === 'admin' && (
                <button
                  type="button"
                  onClick={() => handleSelect('admin')}
                  className={`hover:text-[#140e0b] transition-colors whitespace-nowrap ${
                    activeSection === 'admin' ? 'text-[#c2410c] font-semibold' : ''
                  }`}
                >
                  Admin Console
                </button>
              )
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signin')}
                  className="hover:text-[#140e0b] transition-colors whitespace-nowrap"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="font-semibold text-[#c2410c] hover:text-[#9a3412] transition-colors whitespace-nowrap"
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </footer>

      {/* Mobile Thumb-Zone Bottom Tab Bar (< lg): 56px tall */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#140b07]/95 backdrop-blur-md border-t border-white/10 pb-safe"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {isAuthenticated ? (
            authedPrimaryNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleSelect(item.id)}
                  className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                    isActive ? 'text-white font-semibold' : 'text-white/60 hover:text-white/85'
                  }`}
                >
                  <Icon className={`w-5 h-5 ${isActive ? 'text-[#fb923c]' : ''}`} />
                  <span className="text-[10px] leading-none tracking-tight whitespace-nowrap">
                    {item.shortLabel}
                  </span>
                </button>
              );
            })
          ) : (
            <>
              {guestPrimaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleSelect(item.id)}
                    className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                      isActive ? 'text-white font-semibold' : 'text-white/60 hover:text-white/85'
                    }`}
                  >
                    <Icon className={`w-5 h-5 ${isActive ? 'text-[#fb923c]' : ''}`} />
                    <span className="text-[10px] leading-none tracking-tight whitespace-nowrap">
                      {item.shortLabel}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-label="Log in"
                onClick={() => onOpenAuth('signin')}
                className="h-full min-h-[44px] flex flex-col items-center justify-center gap-1 text-[#fb923c] hover:text-white transition-colors"
              >
                <LogIn className="w-5 h-5" />
                <span className="text-[10px] leading-none tracking-tight whitespace-nowrap font-semibold">
                  Log in
                </span>
              </button>
            </>
          )}
        </div>
      </nav>
    </div>
  );
}
