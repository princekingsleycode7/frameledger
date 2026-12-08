'use client';

import { X } from 'lucide-react';
import { useState } from 'react';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: {
    name: string;
    clientOrCampaign: string;
    intent: string;
    targetFormat: string;
    aspectRatio: '16:9' | '9:16' | '1:1' | '4:3';
  }) => Promise<void>;
}

export function NewProjectModal({ open, onClose, onCreate }: NewProjectModalProps) {
  const [name, setName] = useState('');
  const [clientOrCampaign, setClientOrCampaign] = useState('');
  const [intent, setIntent] = useState(
    'Reverse engineer reference video into timestamped shots, model prompts, and continuity references.'
  );
  const [targetFormat, setTargetFormat] = useState('Commercial / Brand Film');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1' | '4:3'>('16:9');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Please enter a project name (at least 2 characters).');
      return;
    }
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        clientOrCampaign: clientOrCampaign.trim(),
        intent: intent.trim(),
        targetFormat: targetFormat.trim(),
        aspectRatio,
      });
      setName('');
      setClientOrCampaign('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#140b07]/65 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
    >
      <div className="bg-white border-t sm:border border-[#dfd9cf] rounded-t-3xl sm:rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="w-10 h-1 bg-[#dfd9cf] rounded-full mx-auto mt-3 sm:hidden" aria-hidden="true" />
        <div className="px-5 sm:px-6 py-4 border-b border-[#dfd9cf] flex items-center justify-between bg-[#faf8f5]">
          <h2 id="new-project-title" className="font-display text-base sm:text-lg font-bold text-[#140e0b]">
            Start a Video Breakdown
          </h2>
          <button
            type="button"
            aria-label="Close new project modal"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center text-[#5d534b] hover:text-[#140e0b] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-safe">
          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="project-name-input" className="block text-xs font-medium text-[#140e0b] mb-1.5">
              Project Name
            </label>
            <input
              id="project-name-input"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Autumn Footwear Teaser Breakdown"
              className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-[#dfd9cf] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="project-client-input" className="block text-xs font-medium text-[#140e0b] mb-1.5">
                Client or Campaign (Optional)
              </label>
              <input
                id="project-client-input"
                type="text"
                value={clientOrCampaign}
                onChange={(e) => setClientOrCampaign(e.target.value)}
                placeholder="e.g., Studio North"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-[#dfd9cf] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
              />
            </div>

            <div>
              <label htmlFor="project-aspect-select" className="block text-xs font-medium text-[#140e0b] mb-1.5">
                Target Aspect Ratio
              </label>
              <select
                id="project-aspect-select"
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16' | '1:1' | '4:3')}
                className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-[#dfd9cf] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
              >
                <option value="16:9">16:9 Widescreen</option>
                <option value="9:16">9:16 Vertical / Social</option>
                <option value="4:3">4:3 Classic Film</option>
                <option value="1:1">1:1 Square</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="project-format-input" className="block text-xs font-medium text-[#140e0b] mb-1.5">
              Production Format
            </label>
            <input
              id="project-format-input"
              type="text"
              value={targetFormat}
              onChange={(e) => setTargetFormat(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-[#dfd9cf] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
            />
          </div>

          <div>
            <label htmlFor="project-intent-input" className="block text-xs font-medium text-[#140e0b] mb-1.5">
              Creative Intent & Breakdown Focus
            </label>
            <textarea
              id="project-intent-input"
              rows={3}
              value={intent}
              onChange={(e) => setIntent(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#dfd9cf] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#c2410c]"
            />
          </div>

          <div className="pt-3 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 border-t border-[#dfd9cf]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-xs font-medium text-[#5d534b] hover:text-[#140e0b] rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-6 py-2 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-60 rounded-xl"
            >
              {submitting ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
