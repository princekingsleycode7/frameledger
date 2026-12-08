'use client';

import { Image as ImageIcon, MapPin, Plus, User } from 'lucide-react';
import { useState } from 'react';
import { getPrivateFileUrl } from '@/lib/client-api';
import type { CharacterProfile, LocationProfile, Project } from '@/lib/types';
import { ProvenanceIndicator } from './StatusIndicators';

interface ContinuityProfilesTabProps {
  project: Project;
  onPatchProject: (payload: Record<string, unknown>) => Promise<void>;
  onGenerateEntityImage: (targetType: 'character' | 'location', targetId: string) => void;
}

export function ContinuityProfilesTab({
  project,
  onPatchProject,
  onGenerateEntityImage,
}: ContinuityProfilesTabProps) {
  const [editingChar, setEditingChar] = useState<Partial<CharacterProfile> | null>(null);
  const [editingLoc, setEditingLoc] = useState<Partial<LocationProfile> | null>(null);
  const [traitsText, setTraitsText] = useState('');
  const [saving, setSaving] = useState(false);

  const openCharForm = (char?: CharacterProfile) => {
    if (char) {
      setEditingChar(char);
      setTraitsText(char.keyTraits.join(', '));
    } else {
      setEditingChar({
        name: '',
        role: 'Supporting Subject',
        appearance: '',
        wardrobe: '',
        continuityConstraints: '',
        linkedShotIds: [],
      });
      setTraitsText('');
    }
  };

  const saveCharForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingChar || !editingChar.name?.trim()) return;
    setSaving(true);
    try {
      await onPatchProject({
        action: 'upsert_character',
        character: {
          id: editingChar.id,
          name: editingChar.name.trim(),
          role: editingChar.role?.trim() || 'Subject',
          appearance: editingChar.appearance?.trim() || '',
          wardrobe: editingChar.wardrobe?.trim() || '',
          keyTraits: traitsText
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          continuityConstraints: editingChar.continuityConstraints?.trim() || '',
          linkedShotIds: editingChar.linkedShotIds ?? [],
        },
      });
      setEditingChar(null);
    } finally {
      setSaving(false);
    }
  };

  const openLocForm = (loc?: LocationProfile) => {
    if (loc) {
      setEditingLoc(loc);
    } else {
      setEditingLoc({
        name: '',
        environmentType: 'Interior / Exterior',
        lightingAndAtmosphere: '',
        architecturalDetails: '',
        continuityConstraints: '',
        linkedShotIds: [],
      });
    }
  };

  const saveLocForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLoc || !editingLoc.name?.trim()) return;
    setSaving(true);
    try {
      await onPatchProject({
        action: 'upsert_location',
        location: {
          id: editingLoc.id,
          name: editingLoc.name.trim(),
          environmentType: editingLoc.environmentType?.trim() || 'Location',
          lightingAndAtmosphere: editingLoc.lightingAndAtmosphere?.trim() || '',
          architecturalDetails: editingLoc.architecturalDetails?.trim() || '',
          continuityConstraints: editingLoc.continuityConstraints?.trim() || '',
          linkedShotIds: editingLoc.linkedShotIds ?? [],
        },
      });
      setEditingLoc(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Characters Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#141413]">Character Profiles</h2>
            <p className="text-xs text-[#5c5a54]">
              Reusable identity, wardrobe, and continuity traits passed into shot prompts and Image Studio.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openCharForm()}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 rounded-md whitespace-nowrap shrink-0 self-start"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Character</span>
          </button>
        </div>

        {editingChar && (
          <form
            onSubmit={saveCharForm}
            className="bg-white border border-[#e5e3dd] rounded-lg p-5 space-y-3.5"
          >
            <div className="text-sm font-semibold text-[#141413]">
              {editingChar.id ? 'Edit Character Profile' : 'New Character Profile'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Character Name</label>
                <input
                  type="text"
                  required
                  value={editingChar.name ?? ''}
                  onChange={(e) => setEditingChar({ ...editingChar, name: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Role</label>
                <input
                  type="text"
                  value={editingChar.role ?? ''}
                  onChange={(e) => setEditingChar({ ...editingChar, role: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Appearance</label>
                <textarea
                  rows={2}
                  value={editingChar.appearance ?? ''}
                  onChange={(e) => setEditingChar({ ...editingChar, appearance: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-[#e5e3dd] rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Wardrobe</label>
                <textarea
                  rows={2}
                  value={editingChar.wardrobe ?? ''}
                  onChange={(e) => setEditingChar({ ...editingChar, wardrobe: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-[#e5e3dd] rounded-md"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#141413] mb-1">
                Key Visual Traits (comma separated)
              </label>
              <input
                type="text"
                value={traitsText}
                onChange={(e) => setTraitsText(e.target.value)}
                placeholder="Charcoal apron, Linen shirt, Pocket notebook"
                className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#141413] mb-1">
                Continuity Constraints
              </label>
              <input
                type="text"
                value={editingChar.continuityConstraints ?? ''}
                onChange={(e) =>
                  setEditingChar({ ...editingChar, continuityConstraints: e.target.value })
                }
                className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingChar(null)}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 text-xs text-[#5c5a54]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md"
              >
                Save Character
              </button>
            </div>
          </form>
        )}

        {project.characters.length === 0 ? (
          <div className="bg-white border border-[#e5e3dd] rounded-lg p-6 text-xs text-[#5c5a54]">
            No character profiles extracted yet. Run video analysis or add a character manually.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {project.characters.map((char) => {
              const approved = project.assets.find((a) => a.id === char.approvedAssetId);
              return (
                <article
                  key={char.id}
                  className="bg-white border border-[#e5e3dd] rounded-lg p-4 flex flex-col sm:flex-row gap-4"
                >
                  <div className="w-full h-36 sm:w-24 sm:h-24 shrink-0 bg-[#efede8] rounded-md border border-[#e5e3dd] overflow-hidden flex items-center justify-center">
                    {approved ? (
                      <img
                        src={getPrivateFileUrl(project.id, approved.fileKey)}
                        alt={char.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-6 h-6 text-[#5c5a54]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-[#141413]">
                          {char.name}
                        </h3>
                        <div className="text-[11px] text-[#5c5a54]">
                          {char.role} · Linked to {char.linkedShotIds.length} shot(s)
                        </div>
                      </div>
                      <ProvenanceIndicator tag={char.provenance} />
                    </div>
                    <p className="text-xs text-[#141413] leading-relaxed">{char.appearance}</p>
                    <p className="text-xs text-[#5c5a54]">Wardrobe: {char.wardrobe}</p>
                    {char.keyTraits.length > 0 && (
                      <div className="text-[11px] text-[#5c5a54]">
                        Traits: {char.keyTraits.join(' · ')}
                      </div>
                    )}
                    <div className="pt-2 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onGenerateEntityImage('character', char.id)}
                        className="min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Generate Reference</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openCharForm(char)}
                        className="min-h-[40px] sm:min-h-[32px] px-2.5 py-1 text-xs text-[#5c5a54] hover:text-[#141413]"
                      >
                        Edit Profile
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Locations Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#141413]">Location Profiles</h2>
            <p className="text-xs text-[#5c5a54]">
              Architectural, lighting, and atmosphere continuity anchors for environment consistency.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openLocForm()}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 rounded-md whitespace-nowrap shrink-0 self-start"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Location</span>
          </button>
        </div>

        {editingLoc && (
          <form
            onSubmit={saveLocForm}
            className="bg-white border border-[#e5e3dd] rounded-lg p-5 space-y-3.5"
          >
            <div className="text-sm font-semibold text-[#141413]">
              {editingLoc.id ? 'Edit Location Profile' : 'New Location Profile'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Location Name</label>
                <input
                  type="text"
                  required
                  value={editingLoc.name ?? ''}
                  onChange={(e) => setEditingLoc({ ...editingLoc, name: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">
                  Environment Type
                </label>
                <input
                  type="text"
                  value={editingLoc.environmentType ?? ''}
                  onChange={(e) =>
                    setEditingLoc({ ...editingLoc, environmentType: e.target.value })
                  }
                  className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">
                  Lighting & Atmosphere
                </label>
                <textarea
                  rows={2}
                  value={editingLoc.lightingAndAtmosphere ?? ''}
                  onChange={(e) =>
                    setEditingLoc({ ...editingLoc, lightingAndAtmosphere: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-[#e5e3dd] rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">
                  Architectural Details
                </label>
                <textarea
                  rows={2}
                  value={editingLoc.architecturalDetails ?? ''}
                  onChange={(e) =>
                    setEditingLoc({ ...editingLoc, architecturalDetails: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-[#e5e3dd] rounded-md"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#141413] mb-1">
                Continuity Constraints
              </label>
              <input
                type="text"
                value={editingLoc.continuityConstraints ?? ''}
                onChange={(e) =>
                  setEditingLoc({ ...editingLoc, continuityConstraints: e.target.value })
                }
                className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingLoc(null)}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 text-xs text-[#5c5a54]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md"
              >
                Save Location
              </button>
            </div>
          </form>
        )}

        {project.locations.length === 0 ? (
          <div className="bg-white border border-[#e5e3dd] rounded-lg p-6 text-xs text-[#5c5a54]">
            No location profiles extracted yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {project.locations.map((loc) => {
              const approved = project.assets.find((a) => a.id === loc.approvedAssetId);
              return (
                <article
                  key={loc.id}
                  className="bg-white border border-[#e5e3dd] rounded-lg p-4 flex flex-col sm:flex-row gap-4"
                >
                  <div className="w-full h-36 sm:w-28 sm:h-20 shrink-0 bg-[#efede8] rounded-md border border-[#e5e3dd] overflow-hidden flex items-center justify-center">
                    {approved ? (
                      <img
                        src={getPrivateFileUrl(project.id, approved.fileKey)}
                        alt={loc.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <MapPin className="w-6 h-6 text-[#5c5a54]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-[#141413]">
                          {loc.name}
                        </h3>
                        <div className="text-[11px] text-[#5c5a54]">
                          {loc.environmentType} · {loc.linkedShotIds.length} shot(s)
                        </div>
                      </div>
                      <ProvenanceIndicator tag={loc.provenance} />
                    </div>
                    <p className="text-xs text-[#141413] leading-relaxed">{loc.lightingAndAtmosphere}</p>
                    <p className="text-xs text-[#5c5a54]">{loc.architecturalDetails}</p>
                    <div className="pt-2 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onGenerateEntityImage('location', loc.id)}
                        className="min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Generate Reference</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openLocForm(loc)}
                        className="min-h-[40px] sm:min-h-[32px] px-2.5 py-1 text-xs text-[#5c5a54] hover:text-[#141413]"
                      >
                        Edit Location
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
