import fs from 'node:fs/promises';
import { GoogleGenAI, Type } from '@google/genai';
import { executeWithRetryAndFallback, formatAiErrorMessage } from '../media-validation';
import type { ExtractedFrame, ScanCandidateFrame } from './media';
import type { CharacterProfile, LocationProfile, Project, Shot } from '../types';

const VISION_TEXT_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add a valid key in Settings > Secrets to run AI analysis and generation.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface TaggedShotMoment {
  candidateIndex: number;
  timestampSec: number;
  tag: string;
  trigger: string;
  reason: string;
}

/**
 * Intelligent Pass: Gemini inspects all unique candidate frames produced by FFmpeg's dense
 * visual-difference scan, tags every distinct shot/beat, and drops any remaining redundant
 * or mid-transition frames BEFORE FFmpeg pegs out full-resolution keyframes.
 */
export async function tagVideoMomentsWithGemini(params: {
  projectIntent: string;
  durationSec: number;
  candidates: ScanCandidateFrame[];
  maxMoments?: number;
  onStatusUpdate?: (info: { model: string; attempt: number; reason: string }) => Promise<void> | void;
}): Promise<{ moments: TaggedShotMoment[]; modelUsed: string }> {
  const maxMoments = Math.max(1, Math.min(32, params.maxMoments ?? 16));
  const ai = getAiClient();

  if (params.candidates.length === 1) {
    const only = params.candidates[0];
    return {
      moments: [
        {
          candidateIndex: 0,
          timestampSec: only.timestampSec,
          tag: 'Opening Shot',
          trigger: only.trigger,
          reason: 'Single static scene detected across clip',
        },
      ],
      modelUsed: 'gemini-4-hydrogen',
    };
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    {
      text: [
        `You are a lead video editor and continuity supervisor selecting the exact timestamps where FFmpeg should peg full-resolution keyframes.`,
        `Video duration: ${params.durationSec.toFixed(2)}s. Project intent: ${params.projectIntent || 'Storyboard breakdown'}.`,
        `Below are ${params.candidates.length} chronologically ordered unique visual candidates detected by FFmpeg dense scanning.`,
        `YOUR TASK:`,
        `1. Inspect every candidate image carefully. Identify and TAG each genuinely distinct shot, camera cut, angle change, or meaningful visual beat.`,
        `2. STRICT DEDUPLICATION: NEVER select two candidates that depict the same static shot, identical composition, or redundant moment (e.g., if Candidate #2 and #3 show the exact same scene with no meaningful change, keep only the clearest one).`,
        `3. DO NOT SKIP REAL CUTS: Whenever a real shot cut, new subject entrance, or clear camera framing change happens, keep and tag it.`,
        `4. Return 1 to ${maxMoments} tagged moments ordered chronologically. Keep each tag concise (2-5 words, e.g., "Wide Street Exterior", "Barista Window Cut", "Latte Pour Close-up").`,
      ].join('\n'),
    },
  ];

  for (const c of params.candidates) {
    const imgBuf = await fs.readFile(c.filePath);
    parts.push({
      text: `Candidate #${c.index} | timestamp=${c.timestampSec.toFixed(2)}s | ffmpeg_trigger=${c.trigger} | visual_delta=${Math.round(c.changeScore * 100)}%`,
    });
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: imgBuf.toString('base64'),
      },
    });
  }

  const { result: response, modelUsed } = await executeWithRetryAndFallback({
    models: VISION_TEXT_MODELS,
    attemptsPerModel: 2,
    baseDelayMs: 1200,
    onStatusUpdate: params.onStatusUpdate,
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: { parts },
        config: {
          systemInstruction:
            'Select only genuinely distinct visual shots/beats. Never return duplicate or near-identical adjacent frames.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              peggedMoments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    candidateIndex: { type: Type.INTEGER },
                    tag: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ['candidateIndex', 'tag', 'reason'],
                },
              },
            },
            required: ['peggedMoments'],
          },
        },
      }),
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    peggedMoments?: { candidateIndex: number; tag: string; reason: string }[];
  };

  const seenIndices = new Set<number>();
  const moments: TaggedShotMoment[] = [];

  for (const item of parsed.peggedMoments ?? []) {
    const idx = Math.max(0, Math.min(params.candidates.length - 1, item.candidateIndex));
    if (seenIndices.has(idx)) continue;
    seenIndices.add(idx);
    const cand = params.candidates[idx];
    moments.push({
      candidateIndex: idx,
      timestampSec: cand.timestampSec,
      tag: (item.tag || `Shot ${moments.length + 1}`).trim().slice(0, 48),
      trigger: cand.trigger,
      reason: (item.reason || 'Distinct visual shot').trim(),
    });
  }

  moments.sort((a, b) => a.timestampSec - b.timestampSec);
  const boundedMoments = moments.slice(0, maxMoments);

  if (boundedMoments.length === 0) {
    const first = params.candidates[0];
    boundedMoments.push({
      candidateIndex: 0,
      timestampSec: first.timestampSec,
      tag: 'Opening Shot',
      trigger: first.trigger,
      reason: 'Fallback opening visual moment',
    });
  }

  return { moments: boundedMoments, modelUsed };
}

export interface VideoBreakdownAiResult {
  scenes: {
    title: string;
    startSec: number;
    endSec: number;
    summary: string;
  }[];
  shots: {
    title: string;
    sceneIndex: number;
    frameIndex: number;
    startSec: number;
    endSec: number;
    description: string;
    subjectsAndAction: string;
    framing: string;
    cameraMovement: string;
    cameraProvenance: 'observed' | 'inferred';
    lightingStyle: string;
    dialogueAudio: string;
    productionPrompt: string;
    confidenceNotes: string;
    characterNames: string[];
    locationName: string;
    propNames: string[];
  }[];
  characters: {
    name: string;
    role: string;
    appearance: string;
    wardrobe: string;
    keyTraits: string[];
    continuityConstraints: string;
    provenance: 'observed' | 'inferred';
  }[];
  locations: {
    name: string;
    environmentType: string;
    lightingAndAtmosphere: string;
    architecturalDetails: string;
    continuityConstraints: string;
    provenance: 'observed' | 'inferred';
  }[];
  props: {
    name: string;
    description: string;
  }[];
  audioTranscript: {
    timestampSec: number;
    speaker: string;
    text: string;
    provenance: 'observed' | 'inferred';
  }[];
  modelUsed: string;
}

export async function analyzeVideoFramesWithGemini(params: {
  projectIntent: string;
  targetFormat: string;
  durationSec: number;
  frames: ExtractedFrame[];
  audioFilePath?: string | null;
  includeAudioTranscription: boolean;
  onStatusUpdate?: (info: { model: string; attempt: number; reason: string }) => Promise<void> | void;
}): Promise<VideoBreakdownAiResult> {
  const ai = getAiClient();

  let audioNotes = '';
  if (params.includeAudioTranscription && params.audioFilePath) {
    try {
      const audioBytes = await fs.readFile(params.audioFilePath);
      if (audioBytes.byteLength <= 8 * 1024 * 1024) {
        const audioOut = await executeWithRetryAndFallback({
          models: ['gemini-3.5-transcribe', 'gemini-3.1-flash-lite'],
          attemptsPerModel: 2,
          baseDelayMs: 900,
          invoke: (model) =>
            ai.models.generateContent({
              model,
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'audio/mp3',
                      data: audioBytes.toString('base64'),
                    },
                  },
                  {
                    text: 'Transcribe any spoken dialogue or notable sound events with approximate timestamps in seconds. If only ambient tone/music is present, state that concisely.',
                  },
                ],
              },
            }),
        });
        audioNotes = (audioOut.result.text ?? '').trim();
      }
    } catch {
      // Audio transcription is optional; continue visual breakdown if audio track has no speech
    }
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  parts.push({
    text: [
      `You are an experienced cinematographer and script supervisor reverse-engineering a reference video into a structured production storyboard.`,
      `Project intent: ${params.projectIntent || 'General shot breakdown and prompt creation'}`,
      `Target format: ${params.targetFormat || 'Commercial / Film'}`,
      `Total video duration: ${params.durationSec.toFixed(2)} seconds.`,
      audioNotes ? `Audio observations: ${audioNotes}` : 'No spoken dialogue transcript provided.',
      `Below are ${params.frames.length} tagged, deduplicated full-resolution keyframes pegged by FFmpeg at exact shot boundaries.`,
      `RULES:`,
      `1. Only report what is visibly present in the keyframes. If camera movement, off-screen geometry, or unseen sides are inferred between frames, set cameraProvenance to "inferred" and explain what is inferred in confidenceNotes.`,
      `2. Do NOT invent exact camera models or focal lengths (e.g. do not claim "shot on ARRI Alexa 35mm" unless visibly verified); describe framing practically (Wide, Medium, Close-up, Angle).`,
      `3. Assign each shot a frameIndex matching the most representative pegged keyframe (0 to ${params.frames.length - 1}) and ensure timestamps span cleanly within 0 to ${params.durationSec.toFixed(2)} without gaps or duplicates.`,
      `4. Write practical, actionable production prompts including subject, action, framing, camera behavior, lighting, and visual style.`,
    ].join('\n'),
  });

  for (const frame of params.frames) {
    const imgBuf = await fs.readFile(frame.filePath);
    parts.push({
      text: `Pegged Keyframe #${frame.index} at ${frame.timestampSec.toFixed(2)}s [Tag: ${frame.tag} | Trigger: ${frame.trigger}]:`,
    });
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: imgBuf.toString('base64'),
      },
    });
  }

  const { result: response, modelUsed } = await executeWithRetryAndFallback({
    models: VISION_TEXT_MODELS,
    attemptsPerModel: 2,
    baseDelayMs: 1400,
    onStatusUpdate: params.onStatusUpdate,
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: { parts },
        config: {
          systemInstruction:
            'Return strictly valid structured JSON matching the responseSchema. Distinguish observed facts from inferred details honestly.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    startSec: { type: Type.NUMBER },
                    endSec: { type: Type.NUMBER },
                    summary: { type: Type.STRING },
                  },
                  required: ['title', 'startSec', 'endSec', 'summary'],
                },
              },
              shots: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    sceneIndex: { type: Type.INTEGER },
                    frameIndex: { type: Type.INTEGER },
                    startSec: { type: Type.NUMBER },
                    endSec: { type: Type.NUMBER },
                    description: { type: Type.STRING },
                    subjectsAndAction: { type: Type.STRING },
                    framing: { type: Type.STRING },
                    cameraMovement: { type: Type.STRING },
                    cameraProvenance: { type: Type.STRING },
                    lightingStyle: { type: Type.STRING },
                    dialogueAudio: { type: Type.STRING },
                    productionPrompt: { type: Type.STRING },
                    confidenceNotes: { type: Type.STRING },
                    characterNames: { type: Type.ARRAY, items: { type: Type.STRING } },
                    locationName: { type: Type.STRING },
                    propNames: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    'title',
                    'sceneIndex',
                    'frameIndex',
                    'startSec',
                    'endSec',
                    'description',
                    'subjectsAndAction',
                    'framing',
                    'cameraMovement',
                    'cameraProvenance',
                    'lightingStyle',
                    'dialogueAudio',
                    'productionPrompt',
                    'confidenceNotes',
                    'characterNames',
                    'locationName',
                    'propNames',
                  ],
                },
              },
              characters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    role: { type: Type.STRING },
                    appearance: { type: Type.STRING },
                    wardrobe: { type: Type.STRING },
                    keyTraits: { type: Type.ARRAY, items: { type: Type.STRING } },
                    continuityConstraints: { type: Type.STRING },
                    provenance: { type: Type.STRING },
                  },
                  required: [
                    'name',
                    'role',
                    'appearance',
                    'wardrobe',
                    'keyTraits',
                    'continuityConstraints',
                    'provenance',
                  ],
                },
              },
              locations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    environmentType: { type: Type.STRING },
                    lightingAndAtmosphere: { type: Type.STRING },
                    architecturalDetails: { type: Type.STRING },
                    continuityConstraints: { type: Type.STRING },
                    provenance: { type: Type.STRING },
                  },
                  required: [
                    'name',
                    'environmentType',
                    'lightingAndAtmosphere',
                    'architecturalDetails',
                    'continuityConstraints',
                    'provenance',
                  ],
                },
              },
              props: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                  required: ['name', 'description'],
                },
              },
              audioTranscript: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    timestampSec: { type: Type.NUMBER },
                    speaker: { type: Type.STRING },
                    text: { type: Type.STRING },
                    provenance: { type: Type.STRING },
                  },
                  required: ['timestampSec', 'speaker', 'text', 'provenance'],
                },
              },
            },
            required: ['scenes', 'shots', 'characters', 'locations', 'props', 'audioTranscript'],
          },
        },
      }),
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Gemini returned an empty response during video breakdown.');
  }
  const parsed = JSON.parse(text) as Omit<VideoBreakdownAiResult, 'modelUsed'>;
  return {
    ...parsed,
    modelUsed,
  };
}

export async function regenerateShotPromptWithGemini(params: {
  shot: Shot;
  characters: CharacterProfile[];
  locations: LocationProfile[];
  directionNote: string;
}): Promise<{
  canonicalPrompt: string;
  veo: string;
  kling: string;
  image: string;
  modelUsed: string;
}> {
  const ai = getAiClient();
  const charContext = params.characters
    .map((c) => `${c.name}: ${c.appearance}. Wardrobe: ${c.wardrobe}. Constraints: ${c.continuityConstraints}`)
    .join('\n');
  const locContext = params.locations
    .map((l) => `${l.name}: ${l.environmentType}. Lighting: ${l.lightingAndAtmosphere}. Details: ${l.architecturalDetails}`)
    .join('\n');

  const promptText = [
    `Refine the production prompt for this single shot ONLY, keeping continuity context accurate.`,
    `Shot Title: ${params.shot.title}`,
    `Shot Description: ${params.shot.description}`,
    `Framing: ${params.shot.framing}`,
    `Camera Movement: ${params.shot.cameraMovement}`,
    `Lighting: ${params.shot.lightingStyle}`,
    `Current Prompt: ${params.shot.productionPrompt}`,
    `Creator Direction Note: ${params.directionNote || 'Improve clarity, action specificity, and continuity fidelity.'}`,
    charContext ? `Linked Characters:\n${charContext}` : '',
    locContext ? `Linked Locations:\n${locContext}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const { result: response, modelUsed } = await executeWithRetryAndFallback({
    models: VISION_TEXT_MODELS,
    attemptsPerModel: 2,
    baseDelayMs: 1100,
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: promptText,
        config: {
          systemInstruction:
            'Return practical production prompts (no decorative fluff, no invented lens serials). Format cleanly for canonical, Veo, Kling, and keyframe image generation.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              canonicalPrompt: { type: Type.STRING },
              veo: { type: Type.STRING },
              kling: { type: Type.STRING },
              image: { type: Type.STRING },
            },
            required: ['canonicalPrompt', 'veo', 'kling', 'image'],
          },
        },
      }),
  });

  const parsed = JSON.parse((response.text ?? '').trim()) as {
    canonicalPrompt: string;
    veo: string;
    kling: string;
    image: string;
  };
  return { ...parsed, modelUsed };
}

export async function generateImageWithGemini(params: {
  prompt: string;
  model: 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-2.1';
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
  sourceImageBytes?: Buffer;
  sourceMimeType?: string;
}): Promise<{ imageBuffer: Buffer; mimeType: string; notes?: string }> {
  const ai = getAiClient();

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.sourceImageBytes) {
    parts.push({
      inlineData: {
        mimeType: params.sourceMimeType ?? 'image/jpeg',
        data: params.sourceImageBytes.toString('base64'),
      },
    });
  }
  parts.push({ text: params.prompt });

  const config: Record<string, unknown> = {
    imageConfig: {
      aspectRatio: params.aspectRatio,
      ...(params.model === 'gemini-nano-banana-2.1' ? { imageSize: '1K' } : {}),
    },
  };

  let response;
  try {
    const out = await executeWithRetryAndFallback({
      models: [params.model],
      attemptsPerModel: 2,
      baseDelayMs: 1200,
      invoke: (model) =>
        ai.models.generateContent({
          model,
          contents: { parts },
          config,
        }),
    });
    response = out.result;
  } catch (err) {
    throw new Error(formatAiErrorMessage(err));
  }

  const responseParts = response.candidates?.[0]?.content?.parts ?? [];
  let imageBuffer: Buffer | null = null;
  let mimeType = 'image/jpeg';
  let notes = '';

  for (const part of responseParts) {
    if (part.inlineData?.data) {
      imageBuffer = Buffer.from(part.inlineData.data, 'base64');
      mimeType = part.inlineData.mimeType ?? 'image/png';
    } else if (part.text) {
      notes += part.text;
    }
  }

  if (!imageBuffer) {
    throw new Error(
      notes || 'Image model did not return an image output. Verify your API key tier and prompt.'
    );
  }

  return { imageBuffer, mimeType, notes: notes.trim() || undefined };
}

export async function runProjectAssistantChat(params: {
  project: Project;
  userMessage: string;
  selectedShotId?: string;
}): Promise<{
  reply: string;
  proposedAction?: {
    type: 'update_shot_prompt' | 'none';
    shotId?: string;
    shotTitle?: string;
    proposedPrompt?: string;
    rationale?: string;
  };
}> {
  const ai = getAiClient();
  const selectedShot = params.project.shots.find((s) => s.id === params.selectedShotId);

  const projectDigest = {
    name: params.project.name,
    status: params.project.status,
    intent: params.project.intent,
    sceneCount: params.project.scenes.length,
    shots: params.project.shots.map((s) => ({
      id: s.id,
      seq: s.sequence,
      title: s.title,
      time: `${s.startSec}s-${s.endSec}s`,
      provenance: s.provenance,
      prompt: s.productionPrompt,
    })),
    characters: params.project.characters.map((c) => ({ name: c.name, traits: c.keyTraits })),
    locations: params.project.locations.map((l) => ({ name: l.name, env: l.environmentType })),
    selectedShot: selectedShot
      ? {
          id: selectedShot.id,
          title: selectedShot.title,
          description: selectedShot.description,
          framing: selectedShot.framing,
          cameraMovement: selectedShot.cameraMovement,
          productionPrompt: selectedShot.productionPrompt,
        }
      : null,
  };

  const { result: response } = await executeWithRetryAndFallback({
    models: VISION_TEXT_MODELS,
    attemptsPerModel: 2,
    baseDelayMs: 900,
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: [
          `You are the Project Guide & Continuity Assistant inside FrameLedger (AI Creative Toolkit).`,
          `Never claim a job is done or pretend you spent credits. You only advise and optionally propose a single targeted shot prompt revision for human approval.`,
          `Project State:\n${JSON.stringify(projectDigest, null, 2)}`,
          `Creator Question: ${params.userMessage}`,
        ].join('\n\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING },
              proposedAction: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING },
                  shotId: { type: Type.STRING },
                  shotTitle: { type: Type.STRING },
                  proposedPrompt: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
                required: ['type'],
              },
            },
            required: ['reply', 'proposedAction'],
          },
        },
      }),
  });

  const parsed = JSON.parse((response.text ?? '').trim()) as {
    reply: string;
    proposedAction?: {
      type: 'update_shot_prompt' | 'none';
      shotId?: string;
      shotTitle?: string;
      proposedPrompt?: string;
      rationale?: string;
    };
  };

  return parsed;
}
