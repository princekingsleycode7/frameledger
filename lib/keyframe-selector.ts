export interface VisualCandidateMoment {
  index: number;
  frameIndex: number;
  timestampSec: number;
  changeScore: number; // 0..1 visual change relative to previous/last-picked frame
  trigger: 'opening' | 'hard_cut' | 'motion_shift';
}

export const SCAN_FRAME_WIDTH = 64;
export const SCAN_FRAME_HEIGHT = 36;
export const SCAN_FRAME_BYTES = SCAN_FRAME_WIDTH * SCAN_FRAME_HEIGHT;

/**
 * Computes a blended visual difference (0..1) between two 64x36 grayscale luma frames:
 * 60% global Mean Absolute Difference + 40% top-4 localized block MAD (4x3 grid = 12 blocks).
 * Combining global + regional change catches subject/prop entrances while still rejecting
 * identical or static frames cleanly.
 */
export function computeVisualDelta(
  frameA: Uint8Array,
  frameB: Uint8Array,
  width = SCAN_FRAME_WIDTH,
  height = SCAN_FRAME_HEIGHT
): number {
  const len = Math.min(frameA.length, frameB.length);
  if (len === 0) return 0;

  let totalAbsDiff = 0;
  const cols = 4;
  const rows = 3;
  const blockW = Math.max(1, Math.floor(width / cols));
  const blockH = Math.max(1, Math.floor(height / rows));
  const blockSums = new Float64Array(cols * rows);
  const blockCounts = new Int32Array(cols * rows);

  for (let y = 0; y < height; y++) {
    const by = Math.min(rows - 1, Math.floor(y / blockH));
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (idx >= len) break;
      const diff = Math.abs(frameA[idx] - frameB[idx]);
      totalAbsDiff += diff;

      const bx = Math.min(cols - 1, Math.floor(x / blockW));
      const bIdx = by * cols + bx;
      blockSums[bIdx] += diff;
      blockCounts[bIdx] += 1;
    }
  }

  const globalMad = totalAbsDiff / (len * 255);
  const blockMads: number[] = [];
  for (let b = 0; b < blockSums.length; b++) {
    if (blockCounts[b] > 0) {
      blockMads.push(blockSums[b] / (blockCounts[b] * 255));
    }
  }
  blockMads.sort((a, b) => b - a);
  const topCount = Math.min(4, blockMads.length);
  let topAvg = 0;
  for (let k = 0; k < topCount; k++) topAvg += blockMads[k];
  topAvg = topCount > 0 ? topAvg / topCount : globalMad;

  return Math.round((0.6 * globalMad + 0.4 * topAvg) * 10000) / 10000;
}

export function computeMeanLuma(frame: Uint8Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    sum += frame[i];
  }
  return sum / frame.length;
}

export interface SelectCandidatesOptions {
  rawBuffer: Uint8Array;
  sampleFps: number;
  durationSec: number;
  frameWidth?: number;
  frameHeight?: number;
  minUniqueDelta?: number;
  hardCutThreshold?: number;
  motionShiftThreshold?: number;
  maxCandidates?: number;
}

export interface CandidateSelectionSummary {
  totalScannedFrames: number;
  duplicatesFiltered: number;
  candidates: VisualCandidateMoment[];
}

/**
 * Scans densely sampled frames across the full video to detect hard scene cuts and
 * meaningful motion beats while strictly filtering static/duplicate frames.
 */
export function selectUniqueVisualCandidates(
  opts: SelectCandidatesOptions
): CandidateSelectionSummary {
  const width = opts.frameWidth ?? SCAN_FRAME_WIDTH;
  const height = opts.frameHeight ?? SCAN_FRAME_HEIGHT;
  const frameSize = width * height;
  const minUniqueDelta = opts.minUniqueDelta ?? 0.055;
  const hardCutThreshold = opts.hardCutThreshold ?? 0.16;
  const motionShiftThreshold = opts.motionShiftThreshold ?? 0.105;
  const maxCandidates = opts.maxCandidates ?? 24;

  const totalFrames = Math.floor(opts.rawBuffer.byteLength / frameSize);
  if (totalFrames <= 0) {
    return {
      totalScannedFrames: 0,
      duplicatesFiltered: 0,
      candidates: [
        {
          index: 0,
          frameIndex: 0,
          timestampSec: Math.min(0.25, Math.max(0.05, opts.durationSec * 0.2)),
          changeScore: 1,
          trigger: 'opening',
        },
      ],
    };
  }

  const getFrame = (idx: number): Uint8Array =>
    opts.rawBuffer.subarray(idx * frameSize, (idx + 1) * frameSize);

  const toTimestamp = (frameIdx: number): number => {
    const raw = frameIdx / Math.max(0.5, opts.sampleFps);
    const bounded = Math.min(Math.max(0.05, raw), Math.max(0.08, opts.durationSec - 0.1));
    return Math.round(bounded * 100) / 100;
  };

  // Pick opening frame: avoid solid-black fade-in frame if a brighter frame exists in first 1.0s
  let startIdx = 0;
  if (computeMeanLuma(getFrame(0)) < 8) {
    const searchLimit = Math.min(totalFrames - 1, Math.ceil(opts.sampleFps * 1.0));
    for (let j = 1; j <= searchLimit; j++) {
      if (computeMeanLuma(getFrame(j)) >= 12) {
        startIdx = j;
        break;
      }
    }
  }

  const picked: { frameIndex: number; score: number; trigger: VisualCandidateMoment['trigger'] }[] = [
    { frameIndex: startIdx, score: 1, trigger: 'opening' },
  ];
  let lastPickedIdx = startIdx;
  let lastPickedFrame = getFrame(startIdx);

  for (let i = startIdx + 1; i < totalFrames; i++) {
    const prevFrame = getFrame(i - 1);
    const currFrame = getFrame(i);
    const adjDelta = computeVisualDelta(prevFrame, currFrame, width, height);
    const deltaFromPicked = computeVisualDelta(lastPickedFrame, currFrame, width, height);

    if (adjDelta >= hardCutThreshold) {
      // Settle 1 sample past the cut if the next frame isn't itself another cut (avoids mid-dissolve)
      let settledIdx = i;
      if (i + 1 < totalFrames) {
        const nextFrame = getFrame(i + 1);
        const nextAdj = computeVisualDelta(currFrame, nextFrame, width, height);
        if (nextAdj < hardCutThreshold * 0.65) {
          settledIdx = i + 1;
        }
      }
      const settledFrame = getFrame(settledIdx);
      const settledDelta = computeVisualDelta(lastPickedFrame, settledFrame, width, height);
      if (settledDelta >= minUniqueDelta) {
        picked.push({
          frameIndex: settledIdx,
          score: Math.max(adjDelta, settledDelta),
          trigger: 'hard_cut',
        });
        lastPickedIdx = settledIdx;
        lastPickedFrame = settledFrame;
        i = settledIdx; // advance past settled cut
        continue;
      }
    }

    const elapsedSec = (i - lastPickedIdx) / Math.max(0.5, opts.sampleFps);
    if (elapsedSec >= 0.5 && deltaFromPicked >= motionShiftThreshold) {
      picked.push({
        frameIndex: i,
        score: deltaFromPicked,
        trigger: 'motion_shift',
      });
      lastPickedIdx = i;
      lastPickedFrame = currFrame;
    }
  }

  // Prune to maxCandidates if video is very long, keeping opening + highest-change moments in order
  let finalPicked = picked;
  if (picked.length > maxCandidates) {
    const opening = picked[0];
    const rest = picked
      .slice(1)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxCandidates - 1)
      .sort((a, b) => a.frameIndex - b.frameIndex);
    finalPicked = [opening, ...rest];
  }

  // Deduplicate identical timestamps if short clip caused rounding collision
  const dedupedByTs: typeof finalPicked = [];
  let prevTs = -1;
  for (const item of finalPicked) {
    const ts = toTimestamp(item.frameIndex);
    if (dedupedByTs.length === 0 || Math.abs(ts - prevTs) >= 0.15) {
      dedupedByTs.push(item);
      prevTs = ts;
    }
  }

  const candidates: VisualCandidateMoment[] = dedupedByTs.map((item, idx) => ({
    index: idx,
    frameIndex: item.frameIndex,
    timestampSec: toTimestamp(item.frameIndex),
    changeScore: Math.round(item.score * 100) / 100,
    trigger: item.trigger,
  }));

  return {
    totalScannedFrames: totalFrames,
    duplicatesFiltered: Math.max(0, totalFrames - candidates.length),
    candidates,
  };
}
