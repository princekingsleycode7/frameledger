import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  SCAN_FRAME_HEIGHT,
  SCAN_FRAME_WIDTH,
  selectUniqueVisualCandidates,
  type VisualCandidateMoment,
} from '../keyframe-selector';
import { parseDurationToSeconds } from '../media-validation';
import { ensureStorageDir } from './store';

const execFileAsync = promisify(execFile);

export interface MediaInspectionResult {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  codecName: string;
}

function parseFrameRate(rawRate: string | undefined): number | null {
  if (!rawRate || !rawRate.includes('/')) return null;
  const [numStr, denStr] = rawRate.split('/');
  const num = Number(numStr);
  const den = Number(denStr);
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) return null;
  const fps = num / den;
  if (!Number.isFinite(fps) || fps <= 0 || fps > 240) return null;
  return Math.round(fps * 100) / 100;
}

async function probeDurationViaFfmpegDecode(videoFilePath: string): Promise<number> {
  try {
    const res = await execFileAsync('ffmpeg', ['-v', 'info', '-i', videoFilePath, '-f', 'null', '-'], {
      timeout: 25000,
      maxBuffer: 4 * 1024 * 1024,
    }).catch((err: { stderr?: string; stdout?: string }) => ({
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? '',
    }));

    const output = `${res.stderr ?? ''}\n${res.stdout ?? ''}`;
    const timeMatches = [...output.matchAll(/time=(\d{1,2}:\d{2}:\d{2}(?:\.\d+)?)/g)];
    if (timeMatches.length > 0) {
      const last = timeMatches[timeMatches.length - 1][1];
      const parsed = parseDurationToSeconds(last);
      if (parsed > 0) return parsed;
    }

    const durMatch = /Duration:\s*(\d{1,2}:\d{2}:\d{2}(?:\.\d+)?)/.exec(output);
    if (durMatch?.[1]) {
      const parsed = parseDurationToSeconds(durMatch[1]);
      if (parsed > 0) return parsed;
    }
  } catch {
    // Ignore fallback decode errors
  }
  return 0;
}

export async function inspectVideoMedia(videoFilePath: string): Promise<MediaInspectionResult> {
  let stdout = '';
  try {
    const res = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        videoFilePath,
      ],
      { timeout: 20000, maxBuffer: 2 * 1024 * 1024 }
    );
    stdout = res.stdout;
  } catch (err) {
    const stderr = (err as { stderr?: string })?.stderr?.trim();
    throw new Error(
      stderr
        ? `FFprobe could not read this video container: ${stderr.slice(0, 180)}`
        : 'FFprobe could not inspect the uploaded video. Verify the file is a non-corrupted MP4, MOV, WebM, M4V, or MKV.'
    );
  }

  let parsed: {
    format?: { duration?: string };
    streams?: {
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      duration?: string;
      tags?: { DURATION?: string; duration?: string };
    }[];
  };

  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error('FFprobe returned unreadable stream metadata.');
  }

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  if (!videoStream) {
    throw new Error('No readable video stream found in uploaded file (audio-only files are not supported).');
  }

  const audioStream = streams.find((s) => s.codec_type === 'audio');

  let durationSec =
    parseDurationToSeconds(parsed.format?.duration) ||
    parseDurationToSeconds(videoStream.duration) ||
    parseDurationToSeconds(videoStream.tags?.DURATION) ||
    parseDurationToSeconds(videoStream.tags?.duration);

  if (durationSec <= 0) {
    durationSec = await probeDurationViaFfmpegDecode(videoFilePath);
  }
  if (durationSec <= 0) {
    durationSec = 1;
  }

  const fps =
    parseFrameRate(videoStream.avg_frame_rate) ??
    parseFrameRate(videoStream.r_frame_rate) ??
    24;

  return {
    durationSec,
    width: videoStream.width && videoStream.width > 0 ? videoStream.width : 1280,
    height: videoStream.height && videoStream.height > 0 ? videoStream.height : 720,
    fps,
    hasAudio: Boolean(audioStream),
    codecName: videoStream.codec_name ?? 'unknown',
  };
}

export interface ScanCandidateFrame extends VisualCandidateMoment {
  fileKey: string;
  filePath: string;
}

export interface VideoDenseScanResult {
  sampleFps: number;
  totalScannedFrames: number;
  duplicatesFiltered: number;
  candidates: ScanCandidateFrame[];
}

export interface ExtractedFrame {
  index: number;
  timestampSec: number;
  tag: string;
  trigger: string;
  fileKey: string;
  filePath: string;
}

function runFfmpegRawGrayStream(
  videoFilePath: string,
  sampleFps: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', [
      '-v',
      'error',
      '-i',
      videoFilePath,
      '-vf',
      `fps=${sampleFps},scale=${SCAN_FRAME_WIDTH}:${SCAN_FRAME_HEIGHT},format=gray`,
      '-f',
      'rawvideo',
      'pipe:1',
    ]);

    const chunks: Buffer[] = [];
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('FFmpeg visual density scan timed out.'));
    }, 35000);

    child.stdout.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 || chunks.length > 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(stderr.trim() || `FFmpeg visual scan exited with code ${code}`));
      }
    });
  });
}

async function extractSingleJpegFrame(
  videoFilePath: string,
  timestampSec: number,
  outPath: string,
  scaleWidth: number,
  quality: string
): Promise<boolean> {
  const roundedTs = Math.max(0.02, Math.round(timestampSec * 100) / 100);
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-ss',
        String(roundedTs),
        '-i',
        videoFilePath,
        '-frames:v',
        '1',
        '-q:v',
        quality,
        '-vf',
        `scale=${scaleWidth}:-2`,
        outPath,
      ],
      { timeout: 15000 }
    );
    const stat = await fs.stat(outPath).catch(() => null);
    if (stat && stat.size > 0) return true;

    // Accurate decode fallback if input-seeking missed a keyframe
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-i',
        videoFilePath,
        '-ss',
        String(roundedTs),
        '-frames:v',
        '1',
        '-q:v',
        quality,
        '-vf',
        `scale=${scaleWidth}:-2`,
        outPath,
      ],
      { timeout: 20000 }
    );
    const fallbackStat = await fs.stat(outPath).catch(() => null);
    return Boolean(fallbackStat && fallbackStat.size > 0);
  } catch {
    return false;
  }
}

/**
 * Pass 1: Scans the ENTIRE video densely (2-4 fps) using FFmpeg, computes frame-by-frame
 * visual deltas, removes static duplicates, and extracts lightweight 320px candidate frames
 * for Gemini's intelligent tagging pass.
 */
export async function scanVideoUniqueCandidates(
  projectId: string,
  videoFilePath: string,
  durationSec: number
): Promise<VideoDenseScanResult> {
  const safeDuration = Math.max(0.5, durationSec);
  const sampleFps = safeDuration <= 45 ? 4 : safeDuration <= 120 ? 3 : 2;

  const rawBuffer = await runFfmpegRawGrayStream(videoFilePath, sampleFps);
  const selection = selectUniqueVisualCandidates({
    rawBuffer,
    sampleFps,
    durationSec: safeDuration,
    maxCandidates: 24,
  });

  const relDir = `projects/${projectId}/frames/scan`;
  const absDir = await ensureStorageDir(relDir);
  const stamp = Date.now();
  const candidates: ScanCandidateFrame[] = [];

  for (const item of selection.candidates) {
    const fileName = `scan_${String(item.index + 1).padStart(3, '0')}_${stamp}.jpg`;
    const absPath = path.join(absDir, fileName);
    const ok = await extractSingleJpegFrame(
      videoFilePath,
      item.timestampSec,
      absPath,
      360,
      '5'
    );
    if (ok) {
      candidates.push({
        ...item,
        index: candidates.length,
        fileKey: `${relDir}/${fileName}`,
        filePath: absPath,
      });
    }
  }

  if (candidates.length === 0) {
    throw new Error('FFmpeg visual scan could not extract any readable candidate frames.');
  }

  return {
    sampleFps,
    totalScannedFrames: selection.totalScannedFrames,
    duplicatesFiltered: selection.duplicatesFiltered,
    candidates,
  };
}

/**
 * Pass 2: Pegs out full-resolution (1024px) keyframes using FFmpeg at the exact
 * timestamps tagged by Gemini's intelligent shot tagger.
 */
export async function pegTaggedKeyframes(
  projectId: string,
  videoFilePath: string,
  taggedMoments: { timestampSec: number; tag: string; trigger: string }[],
  onFramePegged?: (frame: ExtractedFrame, totalPlanned: number) => Promise<void> | void
): Promise<ExtractedFrame[]> {
  const relDir = `projects/${projectId}/frames`;
  const absDir = await ensureStorageDir(relDir);
  const stamp = Date.now();
  const extracted: ExtractedFrame[] = [];

  for (let i = 0; i < taggedMoments.length; i++) {
    const moment = taggedMoments[i];
    const fileName = `pegged_${String(i + 1).padStart(3, '0')}_${stamp}.jpg`;
    const absPath = path.join(absDir, fileName);

    const ok = await extractSingleJpegFrame(
      videoFilePath,
      moment.timestampSec,
      absPath,
      1024,
      '2'
    );
    if (ok) {
      const frame: ExtractedFrame = {
        index: extracted.length,
        timestampSec: Math.round(moment.timestampSec * 100) / 100,
        tag: moment.tag,
        trigger: moment.trigger,
        fileKey: `${relDir}/${fileName}`,
        filePath: absPath,
      };
      extracted.push(frame);
      if (onFramePegged) {
        await onFramePegged(frame, taggedMoments.length);
      }
    }
  }

  if (extracted.length === 0) {
    throw new Error('FFmpeg could not peg high-resolution keyframes at tagged timestamps.');
  }

  return extracted;
}

/**
 * Extracts a lightweight MP3 audio track for transcription if the video has audio.
 */
export async function extractAudioTrack(
  projectId: string,
  videoFilePath: string
): Promise<string | null> {
  const relDir = `projects/${projectId}/frames`;
  const absDir = await ensureStorageDir(relDir);
  const outPath = path.join(absDir, `audio_${Date.now()}.mp3`);
  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', videoFilePath, '-vn', '-acodec', 'libmp3lame', '-b:a', '64k', '-t', '120', outPath],
      { timeout: 20000 }
    );
    const stat = await fs.stat(outPath);
    if (stat.size > 512) {
      return outPath;
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeDrawtextLabel(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9 #._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 34);
}

/**
 * Stitches 1-6 images into a clean, uniform contact sheet JPEG using FFmpeg.
 */
export async function stitchImageSheetWithFfmpeg(
  inputs: { buffer: Buffer; label?: string }[],
  options: {
    cols: number;
    rows: number;
    tileWidth?: number;
    tileHeight?: number;
  }
): Promise<Buffer> {
  if (inputs.length === 0) {
    throw new Error('Cannot stitch an empty contact sheet.');
  }

  const safeInputs = inputs.slice(0, 6);
  const tileW = options.tileWidth ?? 640;
  const tileH = options.tileHeight ?? 360;
  const cols = Math.max(1, Math.min(3, options.cols));
  const rows = Math.max(1, Math.min(2, options.rows));
  const n = safeInputs.length;

  const tmpRelDir = `tmp/stitch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpAbsDir = await ensureStorageDir(tmpRelDir);

  try {
    const inputArgs: string[] = [];
    for (let i = 0; i < n; i++) {
      const tilePath = path.join(tmpAbsDir, `tile_${i}.jpg`);
      await fs.writeFile(tilePath, safeInputs[i].buffer);
      inputArgs.push('-i', tilePath);
    }

    const outPath = path.join(tmpAbsDir, 'sheet.jpg');

    const runStitchPass = async (withLabels: boolean) => {
      const filterParts: string[] = [];
      const concatRefs: string[] = [];
      for (let i = 0; i < n; i++) {
        const cleanLabel = withLabels && safeInputs[i].label
          ? sanitizeDrawtextLabel(safeInputs[i].label!)
          : '';
        const baseChain = `[${i}:v]scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=#0f172a,setsar=1`;
        if (cleanLabel) {
          filterParts.push(
            `${baseChain},drawbox=x=0:y=${tileH - 32}:w=${tileW}:h=32:color=black@0.72:t=fill,drawtext=text='${cleanLabel}':fontcolor=white:fontsize=15:x=12:y=${tileH - 22}[v${i}]`
          );
        } else {
          filterParts.push(`${baseChain}[v${i}]`);
        }
        concatRefs.push(`[v${i}]`);
      }

      const concatPart =
        n > 1
          ? `${concatRefs.join('')}concat=n=${n}:v=1:a=0[stitched];[stitched]tile=${cols}x${rows}:nb_frames=${n}:padding=12:margin=12:color=#020617[out]`
          : `${concatRefs[0]}tile=1x1:nb_frames=1:padding=12:margin=12:color=#020617[out]`;

      const filterComplex = `${filterParts.join(';')};${concatPart}`;

      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-v',
          'error',
          ...inputArgs,
          '-filter_complex',
          filterComplex,
          '-map',
          '[out]',
          '-frames:v',
          '1',
          '-q:v',
          '2',
          outPath,
        ],
        { timeout: 25000 }
      );
    };

    try {
      await runStitchPass(true);
    } catch {
      await runStitchPass(false);
    }

    const sheetBytes = await fs.readFile(outPath);
    if (sheetBytes.length === 0) {
      throw new Error('FFmpeg produced an empty stitched sheet.');
    }
    return sheetBytes;
  } finally {
    await fs.rm(tmpAbsDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

