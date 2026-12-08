'use client';

import { FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { apiFetch } from '@/lib/client-api';
import type { ImageModelId } from '@/lib/pricing';
import type { Project, QuotaSnapshot, SubscriptionPlanId } from '@/lib/types';
import { ImageStudioTab } from './ImageStudioTab';

interface GlobalImageStudioViewProps {
  projects: Project[];
  activeProjectId: string | null;
  userPlanId?: SubscriptionPlanId;
  quota?: QuotaSnapshot | null;
  onSelectProject: (id: string) => void;
  onRefreshData: () => Promise<void>;
  onOpenCredits?: () => void;
}

export function GlobalImageStudioView({
  projects,
  activeProjectId,
  userPlanId = 'free',
  quota,
  onSelectProject,
  onRefreshData,
  onOpenCredits,
}: GlobalImageStudioViewProps) {
  const [selectedId, setSelectedId] = useState(activeProjectId ?? projects[0]?.id ?? '');
  const activeProject = projects.find((p) => p.id === selectedId) ?? projects[0] ?? null;

  if (!activeProject) {
    return (
      <div className="bg-white border border-[#dfd9cf] rounded-2xl p-8 text-center space-y-2">
        <FolderOpen className="w-8 h-8 text-[#c2410c] mx-auto" />
        <h2 className="font-display text-base font-semibold text-[#140e0b]">
          Create a project to use Image Studio
        </h2>
        <p className="text-sm text-[#5d534b]">
          Generated references and approvals are always stored inside a project workspace for continuity.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#140e0b]">Image Studio</h1>
          <p className="text-xs sm:text-sm text-[#5d534b]">
            Generate, modify, compare, and approve character, location, and shot visual references.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="global-img-project" className="text-xs font-medium text-[#5d534b] whitespace-nowrap">
            Project:
          </label>
          <select
            id="global-img-project"
            value={activeProject.id}
            onChange={(e) => {
              setSelectedId(e.target.value);
              onSelectProject(e.target.value);
            }}
            className="min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white border border-[#dfd9cf] rounded-xl w-full sm:w-auto focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ImageStudioTab
        key={activeProject.id}
        project={activeProject}
        userPlanId={userPlanId}
        quota={quota}
        onOpenCredits={onOpenCredits}
        onGenerateImage={async (params: {
          targetType: 'shot' | 'character' | 'location' | 'prop';
          targetId: string;
          prompt: string;
          model: ImageModelId;
          aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
          quality: 'standard' | 'high';
          sourceAssetId?: string;
        }) => {
          await apiFetch(`/api/projects/${encodeURIComponent(activeProject.id)}/images`, {
            method: 'POST',
            body: JSON.stringify({
              ...params,
              confirmCharge: true,
              idempotencyKey: `global_img_${params.targetId}_${Date.now()}`,
            }),
          });
          await onRefreshData();
        }}
        onPatchProject={async (payload) => {
          await apiFetch(`/api/projects/${encodeURIComponent(activeProject.id)}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          });
          await onRefreshData();
        }}
      />
    </div>
  );
}
