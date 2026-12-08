'use client';

import {
  ArrowRight,
  ArrowUpRight,
  Clapperboard,
  Film,
  Layers,
  PackageCheck,
  Scissors,
  Sliders,
} from 'lucide-react';
import Image from 'next/image';
import cinemaLensImg from '@/src/assets/images/cinema_lens_reel_1796688113910.jpg';
import heroPortraitImg from '@/src/assets/images/hero_cinema_portrait_1796688113504.jpg';

interface DashboardViewProps {
  isAuthenticated: boolean;
  onNewProject: () => void;
  onSignUp: () => void;
  onLogIn: () => void;
  onExploreProjects: () => void;
  onOpenStudio: () => void;
  onOpenCredits: () => void;
}

const CAPABILITIES = [
  {
    number: '01',
    title: 'Intelligent Frame & Cut Scanning',
    summary:
      'Every frame is scanned for scene transitions and visual changes before AI tagging, preventing skipped moments and duplicate storyboard plates.',
    meta: 'FFmpeg thresholding · Adaptive keyframes',
    wide: true,
    icon: Scissors,
  },
  {
    number: '02',
    title: 'Observed Continuity Profiles',
    summary:
      'Recurring wardrobe, lighting setups, locations, and props stay grounded in what the camera actually shows—clearly separated from inferred notes.',
    meta: 'Character sheets · Environment traits',
    wide: false,
    icon: Layers,
  },
  {
    number: '03',
    title: 'Lean Model-Ready Contact Sheets',
    summary:
      'Format concise 6-frame storyboard sheets or full technical manifests calibrated for Veo, Kling, Runway, and Sora generation pipelines.',
    meta: 'Custom grid density · Prompt templates',
    wide: false,
    icon: Sliders,
  },
  {
    number: '04',
    title: 'Non-Destructive Asset Approval',
    summary:
      'Revise a single shot description, regenerate one reference plate, and assemble portable ZIP handoffs without overwriting locked director edits.',
    meta: 'Version history · Portable ZIP package',
    wide: true,
    icon: PackageCheck,
  },
] as const;

const SAMPLE_SHOWCASE = [
  {
    src: '/demo/shot_cafe_exterior_1796549997179.jpg',
    title: 'Rain-Slicked Storefront Arrival',
    kicker: 'Shot 01 · 00:00 — 00:04',
    detail: 'Establishing wide · Tungsten window glow against cool dusk street reflections.',
  },
  {
    src: '/demo/shot_barista_pour_1796549997515.jpg',
    title: 'Espresso Pour Close-Up',
    kicker: 'Shot 02 · 00:04 — 00:08',
    detail: 'Tight overhead angle · Shallow depth of field tracking steam and crema texture.',
  },
  {
    src: '/demo/loc_artisan_roastery_1796549998351.jpg',
    title: 'Artisan Concrete Roastery',
    kicker: 'Location Profile · Observed Set',
    detail: 'Brushed brass machine, warm oak counter, pendant filament lights.',
  },
  {
    src: '/demo/char_lead_barista_1796549997123.jpg',
    title: 'Lead Artisan Wardrobe Study',
    kicker: 'Character Profile · Continuity Ref',
    detail: 'Charcoal canvas apron, rolled linen sleeves, natural diffused side light.',
  },
] as const;

export function DashboardView({
  isAuthenticated,
  onNewProject,
  onSignUp,
  onLogIn,
  onExploreProjects,
  onOpenStudio,
  onOpenCredits,
}: DashboardViewProps) {
  return (
    <div className="w-full">
      {/* 1. Full-Bleed Cinema Agency Hero */}
      <section className="relative overflow-hidden bg-[#140b07] text-white min-h-[calc(100svh-104px)] lg:min-h-[680px] flex items-end">
        {/* Bespoke Warm Burnt-Orange Rim-Lit Director Portrait */}
        <Image
          src={heroPortraitImg}
          alt="Film director illuminated by warm burnt-orange cinema rim light"
          fill
          priority
          referrerPolicy="no-referrer"
          sizes="100vw"
          className="object-cover object-[66%_22%] sm:object-[72%_24%] lg:object-right scale-[1.03] opacity-90 select-none pointer-events-none"
        />

        {/* Fiery Burnt-Orange to Deep Espresso Chiaroscuro Scrims */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-tr from-[#c2410c]/75 via-[#ea580c]/30 to-transparent mix-blend-screen pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#140b07] via-[#140b07]/55 to-[#140b07]/20 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-0 bg-gradient-to-r from-[#140b07]/95 via-[#140b07]/60 to-transparent pointer-events-none"
        />

        {/* Edge-aligned Editorial Hero Copy & Single Signature CTA */}
        <div className="relative z-10 w-full max-w-[1280px] mx-auto px-5 pt-28 pb-9 sm:px-8 sm:pb-14 lg:py-20">
          <div className="max-w-xl space-y-5 sm:space-y-6">
            <div className="space-y-3">
              <p className="text-xs sm:text-sm font-medium tracking-wide text-[#fed7aa]">
                AI Production Studio
              </p>
              <h1 className="font-display text-[38px] sm:text-5xl lg:text-[58px] font-bold leading-[1.02] tracking-tight text-white text-balance">
                Shape visual stories that stand out
              </h1>
              <p className="text-sm sm:text-base text-[#fff1e6]/85 leading-relaxed max-w-md">
                Turn reference footage into structured storyboards, observed continuity profiles, and
                generator-ready contact sheets crafted for real production teams.
              </p>
            </div>

            <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-4">
              {isAuthenticated ? (
                <>
                  <button
                    type="button"
                    onClick={onNewProject}
                    className="min-h-[54px] w-full sm:w-auto inline-flex items-center justify-between gap-7 pl-6 pr-2 py-2 rounded-full border border-white/40 bg-[#140b07]/45 hover:bg-[#140b07]/70 backdrop-blur-md text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
                  >
                    <span>Start a project</span>
                    <span className="w-10 h-10 rounded-full bg-white text-[#c2410c] inline-flex items-center justify-center shrink-0">
                      <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onExploreProjects}
                    className="min-h-[44px] inline-flex items-center justify-center sm:justify-start gap-1.5 px-2 text-xs font-semibold text-[#fed7aa] hover:text-white transition-colors whitespace-nowrap"
                  >
                    <span>Open workspaces</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onSignUp}
                    className="min-h-[54px] w-full sm:w-auto inline-flex items-center justify-between gap-7 pl-6 pr-2 py-2 rounded-full border border-white/40 bg-[#140b07]/45 hover:bg-[#140b07]/70 backdrop-blur-md text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
                  >
                    <span>Sign up to create</span>
                    <span className="w-10 h-10 rounded-full bg-white text-[#c2410c] inline-flex items-center justify-center shrink-0">
                      <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onLogIn}
                    className="min-h-[44px] inline-flex items-center justify-center sm:justify-start gap-1.5 px-2 text-xs font-semibold text-[#fed7aa] hover:text-white underline underline-offset-4 transition-colors whitespace-nowrap"
                  >
                    <span>Log in to existing account</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Asymmetric Capabilities Bento Grid (01 - 04) */}
      <section className="bg-[#f4f1ec] py-14 sm:py-20 lg:py-24 px-5 sm:px-8">
        <div className="max-w-[1280px] mx-auto space-y-8 sm:space-y-12">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#dfd9cf] pb-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-[#c2410c]">Production Workflow</p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#140e0b] text-balance">
                Precision pre-production built for directors and AI video creators
              </h2>
            </div>
            <p className="text-sm text-[#5d534b] max-w-md leading-relaxed">
              Analyze reference cuts without losing human control over framing, pacing, continuity,
              and model formatting.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {CAPABILITIES.map((cap, idx) => {
              const Icon = cap.icon;
              if (idx === 0) {
                return (
                  <article
                    key={cap.number}
                    className="lg:col-span-7 bg-white border border-[#dfd9cf] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch"
                  >
                    <div className="md:col-span-7 p-6 sm:p-7 flex flex-col justify-between gap-6">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-xs text-[#5d534b]">
                          <span className="font-mono font-semibold text-[#c2410c] tabular-nums">
                            {cap.number}
                          </span>
                          <Icon className="w-4 h-4 text-[#5d534b]" aria-hidden="true" />
                        </div>
                        <h3 className="font-display text-lg sm:text-xl font-bold text-[#140e0b]">
                          {cap.title}
                        </h3>
                        <p className="text-sm text-[#5d534b] leading-relaxed">{cap.summary}</p>
                      </div>
                      <div className="pt-3 border-t border-[#ebe6de] text-xs font-mono text-[#5d534b]">
                        {cap.meta}
                      </div>
                    </div>
                    <div className="md:col-span-5 relative min-h-[200px] md:min-h-full bg-[#140b07]">
                      <Image
                        src={cinemaLensImg}
                        alt="Anamorphic cinema prime lens and matte contact prints"
                        fill
                        referrerPolicy="no-referrer"
                        sizes="(max-width: 768px) 100vw, 320px"
                        className="object-cover"
                      />
                    </div>
                  </article>
                );
              }

              return (
                <article
                  key={cap.number}
                  className={`${
                    cap.wide ? 'lg:col-span-7' : 'lg:col-span-5'
                  } bg-white border border-[#dfd9cf] rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-6`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-[#5d534b]">
                      <span className="font-mono font-semibold text-[#c2410c] tabular-nums">
                        {cap.number}
                      </span>
                      <Icon className="w-4 h-4 text-[#5d534b]" aria-hidden="true" />
                    </div>
                    <h3 className="font-display text-lg sm:text-xl font-bold text-[#140e0b]">
                      {cap.title}
                    </h3>
                    <p className="text-sm text-[#5d534b] leading-relaxed">{cap.summary}</p>
                  </div>
                  <div className="pt-3 border-t border-[#ebe6de] text-xs font-mono text-[#5d534b]">
                    {cap.meta}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Editorial Sample Showcase (Using Built-in Production Samples) */}
      <section className="bg-[#140b07] text-white py-14 sm:py-20 lg:py-24 px-5 sm:px-8 border-t border-white/10">
        <div className="max-w-[1280px] mx-auto space-y-8 sm:space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
            <div className="space-y-2 max-w-xl">
              <p className="text-xs font-medium text-[#fb923c]">Sample Breakdown</p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white text-balance">
                From one reference reel to shot plates and continuity sets
              </h2>
            </div>

            <button
              type="button"
              onClick={onOpenStudio}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-white/25 bg-white/5 hover:bg-white/15 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Clapperboard className="w-4 h-4 text-[#fb923c]" aria-hidden="true" />
              <span>Open Studio Sample</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
            {SAMPLE_SHOWCASE.map((item) => (
              <article
                key={item.src}
                className="group rounded-2xl overflow-hidden bg-[#1e120c] border border-white/10 flex flex-col justify-between"
              >
                <div className="relative aspect-[4/3] bg-[#0e0704] overflow-hidden">
                  <Image
                    src={item.src}
                    alt={item.title}
                    fill
                    referrerPolicy="no-referrer"
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#140b07] via-[#140b07]/25 to-transparent pointer-events-none" />
                </div>

                <div className="p-4 sm:p-5 space-y-2">
                  <div className="text-[11px] font-mono text-[#fed7aa] tabular-nums">
                    {item.kicker}
                  </div>
                  <h3 className="font-display text-base font-bold text-white leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-xs text-white/70 leading-relaxed">{item.detail}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Closing Conversion Band */}
      <section className="bg-[#ebe6de] border-t border-[#dfd9cf] py-14 sm:py-20 px-5 sm:px-8">
        <div className="max-w-[1280px] mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#c2410c]">
              <Film className="w-4 h-4" aria-hidden="true" />
              <span>Ready for your next cut</span>
            </div>
            <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#140e0b] text-balance">
              Launch a production workspace in seconds
            </h2>
            <p className="text-sm text-[#5d534b] max-w-lg leading-relaxed">
              Upload your clip or inspect the built-in espresso reel to edit shots, manage visual
              references, and export clean model-ready packages.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 shrink-0">
            {isAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={onNewProject}
                  className="min-h-[52px] inline-flex items-center justify-between gap-6 pl-6 pr-2 py-2 rounded-full bg-[#140b07] hover:bg-[#2b1409] text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Start a project</span>
                  <span className="w-9 h-9 rounded-full bg-[#ea580c] text-white inline-flex items-center justify-center shrink-0">
                    <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  </span>
                </button>

                <div className="flex items-center gap-5 px-1">
                  <button
                    type="button"
                    onClick={onExploreProjects}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#140e0b] hover:text-[#c2410c] whitespace-nowrap"
                  >
                    <span>Open Workspaces</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCredits}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#5d534b] hover:text-[#140e0b] whitespace-nowrap"
                  >
                    <span>View Plans</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onSignUp}
                  className="min-h-[52px] inline-flex items-center justify-between gap-6 pl-6 pr-2 py-2 rounded-full bg-[#140b07] hover:bg-[#2b1409] text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Sign up free</span>
                  <span className="w-9 h-9 rounded-full bg-[#ea580c] text-white inline-flex items-center justify-center shrink-0">
                    <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  </span>
                </button>

                <div className="flex items-center gap-5 px-1">
                  <button
                    type="button"
                    onClick={onLogIn}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#140e0b] hover:text-[#c2410c] whitespace-nowrap"
                  >
                    <span>Log in</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCredits}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#5d534b] hover:text-[#140e0b] whitespace-nowrap"
                  >
                    <span>View Plans</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
