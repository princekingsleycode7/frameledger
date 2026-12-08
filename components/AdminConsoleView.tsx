'use client';

import { CheckCircle2, Search, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/client-api';
import type { AuditEvent, CreditTransaction, Job, SupportTicket } from '@/lib/types';
import { JobStatusLabel } from './StatusIndicators';

interface AdminPayload {
  authorized: boolean;
  users?: {
    id: string;
    email: string;
    name: string;
    role: string;
    status: 'active' | 'disabled';
    planId: string;
    availableCredits: number;
    reservedCredits: number;
  }[];
  projects?: {
    id: string;
    name: string;
    ownerId: string;
    status: string;
    shotCount: number;
    assetCount: number;
    updatedAt: string;
  }[];
  jobs?: Job[];
  transactions?: CreditTransaction[];
  auditEvents?: AuditEvent[];
  supportTickets?: SupportTicket[];
}

interface AdminConsoleViewProps {
  onSessionChanged: () => Promise<void>;
}

export function AdminConsoleView({ onSessionChanged }: AdminConsoleViewProps) {
  const [data, setData] = useState<AdminPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const [adjustUserId, setAdjustUserId] = useState('');
  const [adjustAmount, setAdjustAmount] = useState(50);
  const [adjustMode, setAdjustMode] = useState<'grant' | 'refund'>('refund');
  const [adjustReason, setAdjustReason] = useState('Failed job compensation');
  const [notice, setNotice] = useState<string | null>(null);

  const loadAdmin = useCallback(async (q = '') => {
    try {
      const res = await apiFetch<AdminPayload>(`/api/admin?q=${encodeURIComponent(q)}`);
      setData(res);
      if (res.users && res.users.length > 0) {
        setAdjustUserId((prev) => prev || res.users![0].id);
      }
    } catch {
      setData({ authorized: false });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<AdminPayload>('/api/admin?q=');
        if (!active) return;
        setData(res);
        if (res.users && res.users.length > 0) {
          setAdjustUserId((prev) => prev || res.users![0].id);
        }
      } catch {
        if (active) setData({ authorized: false });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleAdjustCredits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustUserId) return;
    setNotice(null);
    setActionError(null);
    try {
      await apiFetch('/api/admin', {
        method: 'POST',
        body: JSON.stringify({
          action: 'adjust_credits',
          targetUserId: adjustUserId,
          amount: Number(adjustAmount),
          mode: adjustMode,
          reason: adjustReason,
        }),
      });
      setNotice(`Issued audited ${adjustMode} of ${adjustAmount} credits.`);
      await loadAdmin(searchQuery);
      await onSessionChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to adjust credits.');
    }
  };

  const handleToggleUser = async (userId: string, nextStatus: 'active' | 'disabled') => {
    setActionError(null);
    try {
      await apiFetch('/api/admin', {
        method: 'POST',
        body: JSON.stringify({
          action: 'toggle_user_status',
          targetUserId: userId,
          status: nextStatus,
        }),
      });
      await loadAdmin(searchQuery);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update user status.');
    }
  };

  const handleResolveTicket = async (ticketId: string) => {
    setActionError(null);
    try {
      await apiFetch('/api/admin', {
        method: 'POST',
        body: JSON.stringify({
          action: 'resolve_ticket',
          ticketId,
        }),
      });
      await loadAdmin(searchQuery);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to resolve ticket.');
    }
  };

  if (loading) {
    return (
      <div className="max-w-md mx-auto bg-white border border-[#dfd9cf] rounded-2xl p-6 space-y-3">
        <div className="h-4 w-36 bg-[#e5dfd7] rounded animate-pulse" />
        <div className="h-3 w-full bg-[#efebe5] rounded animate-pulse" />
      </div>
    );
  }

  if (!data?.authorized) {
    return (
      <div className="max-w-md mx-auto bg-white border border-[#dfd9cf] rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-[#140e0b]">
          <ShieldCheck className="w-5 h-5 text-[#c2410c]" />
          <h1 className="font-display text-lg font-bold">Administrator Access Required</h1>
        </div>
        <p className="text-xs text-[#5c5a54] leading-relaxed">
          Operations tools are restricted to verified workspace administrator accounts signed in
          through Google or verified email authentication.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {actionError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
          {actionError}
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#140e0b]">Admin & Operations</h1>
          <p className="text-xs sm:text-sm text-[#5d534b]">
            Search accounts, inspect provider jobs, issue audited credit refunds, and manage support tickets.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadAdmin(searchQuery);
          }}
          className="flex items-center gap-2 w-full sm:w-auto"
        >
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-[#5c5a54] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search users, projects, or jobs"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter ID, email, project..."
              className="w-full sm:w-60 min-h-[44px] sm:min-h-[36px] pl-8 pr-3 py-1.5 text-xs bg-white border border-[#e5e3dd] rounded-md"
            />
          </div>
          <button
            type="submit"
            className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 text-xs font-medium bg-[#141413] text-white rounded-md shrink-0"
          >
            Filter
          </button>
        </form>
      </div>

      {notice && (
        <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Audited Credit Adjustment Form */}
      <section className="bg-white border border-[#e5e3dd] rounded-lg p-5 space-y-4">
        <h2 className="font-display text-base font-semibold text-[#141413]">
          Issue Audited Credit Adjustment / Refund
        </h2>
        <form onSubmit={handleAdjustCredits} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-[#141413] mb-1">User Account</label>
            <select
              value={adjustUserId}
              onChange={(e) => setAdjustUserId(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 text-xs bg-white border border-[#e5e3dd] rounded-md"
            >
              {(data.users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.email} ({u.availableCredits} cr)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#141413] mb-1">Type</label>
            <select
              value={adjustMode}
              onChange={(e) => setAdjustMode(e.target.value as 'grant' | 'refund')}
              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 text-xs bg-white border border-[#e5e3dd] rounded-md"
            >
              <option value="refund">Refund</option>
              <option value="grant">Manual Grant</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#141413] mb-1">Credits</label>
            <input
              type="number"
              min={1}
              max={10000}
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(Number(e.target.value))}
              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 text-xs border border-[#e5e3dd] rounded-md font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#141413] mb-1">Audit Reason</label>
            <input
              type="text"
              required
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 text-xs border border-[#e5e3dd] rounded-md"
            />
          </div>
          <button
            type="submit"
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl"
          >
            Apply Adjustment
          </button>
        </form>
      </section>

      {/* Users Table + Mobile Cards */}
      <section className="space-y-2">
        <h2 className="font-display text-base font-semibold text-[#141413]">
          Users ({data.users?.length ?? 0})
        </h2>
        <div className="bg-white border border-[#e5e3dd] rounded-lg overflow-hidden">
          <div className="md:hidden divide-y divide-[#efede8]">
            {(data.users ?? []).map((u) => (
              <div key={u.id} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-semibold text-[#141413] truncate">{u.name}</div>
                  <div className="text-[11px] text-[#5c5a54] font-mono truncate">{u.email}</div>
                  <div className="text-[11px] text-[#5c5a54] capitalize font-mono tabular-nums">
                    {u.role} · {u.planId} · {u.availableCredits} cr ·{' '}
                    <span className={u.status === 'active' ? 'text-emerald-700' : 'text-red-700'}>
                      {u.status}
                    </span>
                  </div>
                </div>
                {u.role !== 'admin' && (
                  <button
                    type="button"
                    onClick={() =>
                      handleToggleUser(u.id, u.status === 'active' ? 'disabled' : 'active')
                    }
                    className="min-h-[44px] px-3 text-xs font-medium text-[#141413] border border-[#e5e3dd] rounded-md shrink-0"
                  >
                    {u.status === 'active' ? 'Disable' : 'Re-enable'}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#faf9f6] border-b border-[#e5e3dd] text-[#5c5a54]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">User</th>
                  <th className="py-2.5 px-4 font-medium">Role / Plan</th>
                  <th className="py-2.5 px-4 font-medium text-right">Credits</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efede8]">
                {(data.users ?? []).map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[#141413]">{u.name}</div>
                      <div className="text-[11px] text-[#5c5a54] font-mono">{u.email}</div>
                    </td>
                    <td className="py-2.5 px-4 capitalize text-[#5c5a54]">
                      {u.role} · {u.planId}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#141413]">
                      {u.availableCredits}
                    </td>
                    <td className="py-2.5 px-4 capitalize">
                      <span className={u.status === 'active' ? 'text-emerald-700' : 'text-red-700'}>
                        {u.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {u.role !== 'admin' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleUser(u.id, u.status === 'active' ? 'disabled' : 'active')
                          }
                          className="text-xs text-[#5c5a54] hover:text-red-700 underline"
                        >
                          {u.status === 'active' ? 'Disable' : 'Re-enable'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Jobs & Provider Usage */}
      <section className="space-y-2">
        <h2 className="font-display text-base font-semibold text-[#141413]">
          Recent Jobs & Provider Audit ({data.jobs?.length ?? 0})
        </h2>
        <div className="bg-white border border-[#e5e3dd] rounded-lg overflow-hidden">
          <div className="md:hidden divide-y divide-[#efede8]">
            {(data.jobs ?? []).map((j) => (
              <div key={j.id} className="p-4 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[#5c5a54]">{j.id}</span>
                  <JobStatusLabel status={j.status} />
                </div>
                <div className="text-xs font-semibold text-[#141413] capitalize">
                  {j.type.replace(/_/g, ' ')}
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-[#5c5a54] tabular-nums">
                  <span className="truncate max-w-[200px]">{j.model}</span>
                  <span className="font-semibold text-[#141413]">{j.chargedCredits} cr</span>
                </div>
                {j.errorMessage && (
                  <div className="text-[11px] text-red-700 truncate">{j.errorMessage}</div>
                )}
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#faf9f6] border-b border-[#e5e3dd] text-[#5c5a54]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Job ID</th>
                  <th className="py-2.5 px-4 font-medium">Operation</th>
                  <th className="py-2.5 px-4 font-medium">Model</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Charged</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efede8]">
                {(data.jobs ?? []).map((j) => (
                  <tr key={j.id}>
                    <td className="py-2.5 px-4 font-mono text-[#5c5a54]">{j.id}</td>
                    <td className="py-2.5 px-4 text-[#141413]">{j.type}</td>
                    <td className="py-2.5 px-4 font-mono text-[#5c5a54]">{j.model}</td>
                    <td className="py-2.5 px-4">
                      <JobStatusLabel status={j.status} />
                      {j.errorMessage && (
                        <div className="text-[11px] text-red-700 max-w-xs truncate">
                          {j.errorMessage}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#141413]">
                      {j.chargedCredits} cr
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Support Tickets & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#e5e3dd] rounded-lg p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-[#141413]">
            Support Tickets ({data.supportTickets?.length ?? 0})
          </h2>
          {(data.supportTickets ?? []).length === 0 ? (
            <p className="text-xs text-[#5c5a54]">No open support tickets.</p>
          ) : (
            <div className="space-y-2.5">
              {(data.supportTickets ?? []).map((t) => (
                <div key={t.id} className="p-3 border border-[#e5e3dd] rounded-md text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#141413]">{t.subject}</span>
                    {t.status === 'open' ? (
                      <button
                        type="button"
                        onClick={() => handleResolveTicket(t.id)}
                        className="min-h-[36px] px-2 text-amber-700 hover:underline font-medium shrink-0"
                      >
                        Mark Resolved
                      </button>
                    ) : (
                      <span className="text-emerald-700">Resolved</span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#5c5a54]">
                    {t.userEmail} · {t.category}
                  </div>
                  <p className="text-[#141413]">{t.message}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-[#e5e3dd] rounded-lg p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-[#141413]">
            Recent Audit Events ({data.auditEvents?.length ?? 0})
          </h2>
          <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
            {(data.auditEvents ?? []).map((ev) => (
              <div key={ev.id} className="py-1.5 border-b border-[#efede8] flex justify-between gap-2">
                <div>
                  <span className="font-medium text-[#141413]">{ev.action}</span>
                  <span className="text-[#5c5a54]"> · {ev.targetId}</span>
                </div>
                <span className="font-mono text-[11px] text-[#5c5a54] whitespace-nowrap tabular-nums">
                  {new Date(ev.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
