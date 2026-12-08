'use client';

import { Archive, FolderOpen, Plus, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatProjectStatus } from '@/lib/client-api';
import type { CreditAccount, Job, Project, QuotaSnapshot } from '@/lib/types';
import { JobStatusLabel } from './StatusIndicators';

interface ProjectsDirectoryViewProps {
  projects: Project[];
  archivedProjects: Project[];
  jobs: Job[];
  creditAccount: CreditAccount | null;
  quota?: QuotaSnapshot | null;
  onOpenProject: (projectId: string) => void;
  onNewProject: () => void;
  onOpenCredits: () => void;
  onRenameProject: (projectId: string, name: string) => Promise<void>;
  onArchiveProject: (projectId: string, archived: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
}

export function ProjectsDirectoryView({
  projects,
  archivedProjects,
  jobs,
  creditAccount,
  quota,
  onOpenProject,
  onNewProject,
  onOpenCredits,
  onRenameProject,
  onArchiveProject,
  onDeleteProject,
}: ProjectsDirectoryViewProps) {
  const [filter, setFilter] = useState<'all' | 'needs_review' | 'in_progress' | 'completed' | 'archived'>('all');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const totalShots = projects.reduce((acc, p) => acc + p.shots.length, 0);
  const approvedAssetsTotal = projects.reduce(
    (acc, p) => acc + p.assets.filter((a) => a.approvalState === 'approved').length,
    0
  );

  const sourceList = filter === 'archived' ? archivedProjects : projects;
  const filtered = sourceList.filter((p) => {
    const matchesSearch =
      !search.trim() ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.clientOrCampaign.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filter === 'all' || filter === 'archived') return true;
    return p.status === filter;
  });

  const handleSaveRename = async (id: string) => {
    if (draftName.trim().length >= 2) {
      await onRenameProject(id, draftName.trim());
    }
    setEditingId(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#140e0b]">Projects & Workspaces</h1>
          <p className="text-xs sm:text-sm text-[#5d534b]">
            Manage video reverse-engineering workspaces, review status, credits, and processing jobs.
          </p>
        </div>

        <button
          type="button"
          onClick={onNewProject}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl whitespace-nowrap shrink-0 self-start"
        >
          <Plus className="w-4 h-4" />
          <span>New Project</span>
        </button>
      </div>

      {/* Studio Telemetry Strip (In-App Operational Overview) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="bg-white border border-[#dfd9cf] rounded-2xl p-3.5 sm:p-4">
          <div className="text-xs text-[#5d534b]">Active Projects</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#140e0b] tabular-nums">
            {projects.length}
          </div>
        </div>
        <div className="bg-white border border-[#dfd9cf] rounded-2xl p-3.5 sm:p-4">
          <div className="text-xs text-[#5d534b]">Extracted Shots</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#140e0b] tabular-nums">
            {totalShots}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenCredits}
          className="bg-white border border-[#dfd9cf] hover:border-[#c2410c]/50 rounded-2xl p-3.5 sm:p-4 text-left transition-colors"
        >
          <div className="text-xs text-[#5d534b]">Daily Runs Left</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#140e0b] tabular-nums">
            {quota?.dailyLimit !== null && quota?.dailyLimit !== undefined
              ? `${quota.remainingToday ?? 0}/${quota.dailyLimit}`
              : `${approvedAssetsTotal} assets`}
          </div>
        </button>
        <button
          type="button"
          onClick={onOpenCredits}
          className="bg-white border border-[#dfd9cf] hover:border-[#c2410c]/50 rounded-2xl p-3.5 sm:p-4 text-left transition-colors"
        >
          <div className="text-xs text-[#5d534b]">Available Credits</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#c2410c] tabular-nums">
            {creditAccount?.availableBalance ?? 0} <span className="text-xs font-normal text-[#5d534b]">cr</span>
          </div>
        </button>
      </section>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="w-full md:w-auto overflow-x-auto no-scrollbar">
          <div className="inline-flex items-center gap-1 p-1 bg-[#ebe6de] rounded-xl min-w-max">
            {(
              [
                { id: 'all', label: 'All Active' },
                { id: 'needs_review', label: 'Needs Review' },
                { id: 'in_progress', label: 'In Progress' },
                { id: 'completed', label: 'Completed' },
                { id: 'archived', label: `Archived (${archivedProjects.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-white text-[#140e0b] shadow-xs'
                    : 'text-[#5d534b] hover:text-[#140e0b]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#5d534b] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label="Search projects"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects or campaigns..."
            className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 text-xs bg-white border border-[#dfd9cf] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
          />
        </div>
      </div>

      {/* Directory Container */}
      <div className="bg-white border border-[#dfd9cf] rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5d534b]">
            No matching projects in this view.
          </div>
        ) : (
          <>
            {/* Mobile Tap Cards (< md) */}
            <div className="md:hidden divide-y divide-[#efede8]">
              {filtered.map((project) => {
                const approvedCount = project.assets.filter((a) => a.approvalState === 'approved').length;
                return (
                  <div key={project.id} className="p-4 space-y-3">
                    {editingId === project.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label="Rename project"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          className="min-h-[44px] px-3 py-2 text-xs border border-[#e5e3dd] rounded-md w-full"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveRename(project.id)}
                          className="min-h-[44px] px-4 py-2 text-xs font-semibold bg-[#141413] text-white rounded-md shrink-0"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id)}
                          className="font-display text-sm font-semibold text-[#141413] hover:text-amber-700 text-left block w-full"
                        >
                          {project.name}
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#5c5a54]">
                          <span>{formatProjectStatus(project.status)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{project.shots.length} shots</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{approvedCount} approved</span>
                          {project.clientOrCampaign && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{project.clientOrCampaign}</span>
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-[#141413] bg-[#f6f5f2] border border-[#e5e3dd] hover:border-[#cbc6bc] rounded-md"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Open Workspace</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(project.id);
                          setDraftName(project.name);
                        }}
                        className="min-h-[44px] px-3 text-xs font-medium text-[#5c5a54] hover:text-[#141413] border border-[#e5e3dd] rounded-md"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        aria-label={project.archived ? `Restore ${project.name}` : `Archive ${project.name}`}
                        onClick={() => onArchiveProject(project.id, !project.archived)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[#5c5a54] hover:text-[#141413] border border-[#e5e3dd] rounded-md"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${project.name}`}
                        onClick={() => onDeleteProject(project.id)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[#5c5a54] hover:text-red-700 border border-[#e5e3dd] rounded-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#faf9f6] border-b border-[#e5e3dd] text-[#5c5a54]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Project</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Shots</th>
                    <th className="py-3 px-4 font-medium text-right">Approved Assets</th>
                    <th className="py-3 px-4 font-medium">Updated</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efede8]">
                  {filtered.map((project) => {
                    const approvedCount = project.assets.filter((a) => a.approvalState === 'approved').length;
                    return (
                      <tr key={project.id} className="hover:bg-[#faf9f6]">
                        <td className="py-3 px-4 max-w-xs">
                          {editingId === project.id ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                aria-label="Rename project"
                                value={draftName}
                                onChange={(e) => setDraftName(e.target.value)}
                                className="px-2 py-1 text-xs border border-[#e5e3dd] rounded w-full"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveRename(project.id)}
                                className="px-2.5 py-1 text-xs font-medium bg-[#141413] text-white rounded"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <div>
                              <button
                                type="button"
                                onClick={() => onOpenProject(project.id)}
                                className="font-semibold text-[#141413] hover:text-amber-700 text-left"
                              >
                                {project.name}
                              </button>
                              {project.clientOrCampaign && (
                                <div className="text-[11px] text-[#5c5a54]">{project.clientOrCampaign}</div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-[#5c5a54]">
                          {formatProjectStatus(project.status)}
                        </td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums text-[#141413]">
                          {project.shots.length}
                        </td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums text-[#141413]">
                          {approvedCount}
                        </td>
                        <td className="py-3 px-4 text-[#5c5a54] whitespace-nowrap font-mono tabular-nums">
                          {new Date(project.updatedAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenProject(project.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#141413] bg-[#f6f5f2] border border-[#e5e3dd] hover:border-[#cbc6bc] rounded"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              <span>Open</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(project.id);
                                setDraftName(project.name);
                              }}
                              className="px-2 py-1 text-xs text-[#5c5a54] hover:text-[#141413]"
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              aria-label={project.archived ? `Restore ${project.name}` : `Archive ${project.name}`}
                              onClick={() => onArchiveProject(project.id, !project.archived)}
                              className="p-1.5 text-[#5c5a54] hover:text-[#141413]"
                              title={project.archived ? 'Restore project' : 'Archive project'}
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${project.name}`}
                              onClick={() => onDeleteProject(project.id)}
                              className="p-1.5 text-[#5c5a54] hover:text-red-700"
                              title="Delete project"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Recent Processing & Export Jobs (Inside App) */}
      <section className="space-y-2.5 pt-2">
        <h2 className="font-display text-base sm:text-lg font-bold text-[#140e0b]">
          Recent Jobs
        </h2>
        <div className="bg-white border border-[#dfd9cf] rounded-2xl overflow-hidden">
          {jobs.length === 0 ? (
            <div className="p-5 text-xs sm:text-sm text-[#5d534b]">
              No processing jobs have run yet. Open a project to upload and analyze footage.
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-[#ebe6de]">
                {jobs.slice(0, 8).map((job) => (
                  <div key={job.id} className="p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#140e0b] capitalize">
                        {job.type.replace(/_/g, ' ')}
                      </span>
                      <JobStatusLabel status={job.status} />
                    </div>
                    <p className="text-xs text-[#5d534b] line-clamp-1">{job.stageLabel}</p>
                    <div className="flex items-center justify-between text-[11px] text-[#5d534b] pt-0.5 font-mono tabular-nums">
                      <span className="truncate max-w-[180px]">{job.model}</span>
                      <span className="font-semibold text-[#140e0b]">
                        {job.status === 'failed'
                          ? '0 cr (refunded)'
                          : `${job.chargedCredits || job.estimatedCredits} cr`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#faf8f5] border-b border-[#dfd9cf] text-[#5d534b]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Operation</th>
                      <th className="py-2.5 px-4 font-medium">Summary</th>
                      <th className="py-2.5 px-4 font-medium">Model</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Credits</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ebe6de]">
                    {jobs.slice(0, 8).map((job) => (
                      <tr key={job.id} className="hover:bg-[#faf8f5]">
                        <td className="py-2.5 px-4 font-medium text-[#140e0b] whitespace-nowrap capitalize">
                          {job.type.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 px-4 text-[#5d534b] max-w-sm truncate">
                          {job.stageLabel}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#5d534b] whitespace-nowrap">
                          {job.model}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <JobStatusLabel status={job.status} />
                        </td>
                        <td className="py-2.5 px-4 font-mono text-right tabular-nums text-[#140e0b]">
                          {job.status === 'failed'
                            ? '0 (refunded)'
                            : job.chargedCredits || job.estimatedCredits}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
