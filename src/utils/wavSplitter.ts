import { extractWavPcm } from "./wavStitcher";

export interface SplitWavResult {
  slices: ArrayBuffer[];
  /** Fraction (0..1) of cut boundaries that landed inside a clear silence valley */
  valleyMatchRatio: number;
  /** True if every slice contains plausible speech audio */
  isReliable: boolean;
}

interface SilenceCandidate {
  cutFrame: number;
  startFrame: number;
  endFrame: number;
  durationMs: number;
  /** Higher is cleaner/quieter */
  quietness: number;
  /** Bonus score for looking like an intentional inter-line pause (~400-1300ms) */
  valleyBonus: number;
  isTrueValley: boolean;
}

function writeAscii(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodePcm16ToWavBuffer(
  samples: Int16Array,
  sampleRate: number,
  numChannels = 1
): ArrayBuffer {
  const bitsPerSample = 16;
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  const out = new Int16Array(buffer, 44, samples.length);
  out.set(samples);
  return buffer;
}

/**
 * Estimates relative spoken duration weight for a Vietnamese/bilingual line
 * so acoustic silence-valley alignment matches actual speaking cadence.
 */
function estimateSpokenLineWeight(text: string): number {
  const stripped = text
    .replace(/<(?:breath|sigh|laugh|gasp)>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return 2;

  const words = stripped.split(/\s+/).filter(Boolean);
  // Count syllables/words plus slight weight for longer multi-syllable foreign words
  let wordWeight = 0;
  for (const w of words) {
    const letters = w.replace(/[^a-zA-ZÀ-ỹ0-9]/g, "");
    if (letters.length === 0) continue;
    wordWeight += letters.length > 7 ? 1.55 : 1.0;
  }

  // Internal punctuation pauses inside a multi-sentence line
  const commas = (stripped.match(/[,;:]/g) || []).length;
  const internalStops = Math.max(
    0,
    (stripped.match(/[.!?…]+/g) || []).length - 1
  );
  const cueCount = (text.match(/<(?:breath|sigh|laugh|gasp)>/gi) || []).length;

  return Math.max(
    2.2,
    wordWeight + commas * 0.45 + internalStops * 1.15 + cueCount * 0.9
  );
}

/**
 * Extracts Int16 mono samples from a parsed WAV buffer.
 */
function pcmBytesToInt16(pcm: Uint8Array): Int16Array {
  const count = Math.floor(pcm.byteLength / 2);
  const out = new Int16Array(count);
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  for (let i = 0; i < count; i++) {
    out[i] = view.getInt16(i * 2, true);
  }
  return out;
}

/**
 * Trims excess silence on both edges of a single split segment while keeping
 * a natural ~25ms breath lead-in, ~40ms tail, and click-free micro fade-in/out.
 */
function polishSegmentSamples(
  slice: Int16Array,
  sampleRate: number,
  silenceThreshold: number
): Int16Array {
  if (slice.length < Math.round(sampleRate * 0.08)) return slice;

  let firstActive = 0;
  while (firstActive < slice.length && Math.abs(slice[firstActive]) <= silenceThreshold) {
    firstActive++;
  }
  if (firstActive >= slice.length) {
    return slice;
  }

  let lastActive = slice.length - 1;
  while (lastActive > firstActive && Math.abs(slice[lastActive]) <= silenceThreshold) {
    lastActive--;
  }

  const leadPad = Math.round(sampleRate * 0.025);
  const tailPad = Math.round(sampleRate * 0.045);
  const start = Math.max(0, firstActive - leadPad);
  const end = Math.min(slice.length, lastActive + tailPad);

  const trimmed = new Int16Array(end - start);
  trimmed.set(slice.subarray(start, end));

  // Click-free 6ms fade-in & 8ms fade-out
  const fadeIn = Math.min(Math.round(sampleRate * 0.006), Math.floor(trimmed.length / 4));
  const fadeOut = Math.min(Math.round(sampleRate * 0.008), Math.floor(trimmed.length / 4));
  for (let i = 0; i < fadeIn; i++) {
    trimmed[i] = Math.round(trimmed[i] * (i / fadeIn));
  }
  for (let i = 0; i < fadeOut; i++) {
    const idx = trimmed.length - 1 - i;
    trimmed[idx] = Math.round(trimmed[idx] * (i / fadeOut));
  }

  return trimmed;
}

/**
 * Splits a single continuous multi-line character WAV recording into N individual
 * segment WAV buffers by aligning acoustic silence valleys (10ms RMS envelope)
 * with each line's expected speaking weight via global Dynamic Programming.
 */
export function splitCharacterBatchWav(
  wavBuffer: ArrayBuffer,
  lineTexts: string[]
): SplitWavResult {
  const n = lineTexts.length;
  if (n <= 1) {
    return {
      slices: [wavBuffer],
      valleyMatchRatio: 1,
      isReliable: wavBuffer.byteLength > 200,
    };
  }

  const parsed = extractWavPcm(wavBuffer);
  const sampleRate = parsed.sampleRate || 24000;
  const numChannels = parsed.numChannels || 1;

  // Currently Gemini TTS always returns 24kHz mono 16-bit PCM. If unusual format, fallback cleanly.
  if (parsed.bitsPerSample !== 16 || numChannels !== 1) {
    return {
      slices: Array.from({ length: n }, () => wavBuffer),
      valleyMatchRatio: 0,
      isReliable: false,
    };
  }

  const allSamples = pcmBytesToInt16(parsed.pcm);
  if (allSamples.length < sampleRate * 0.25) {
    return {
      slices: Array.from({ length: n }, () => wavBuffer),
      valleyMatchRatio: 0,
      isReliable: false,
    };
  }

  // 1. Compute 10ms RMS energy envelope
  const frameMs = 10;
  const frameSize = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
  const totalFrames = Math.floor(allSamples.length / frameSize);
  const frameRms = new Float32Array(totalFrames);

  for (let f = 0; f < totalFrames; f++) {
    const base = f * frameSize;
    let sumSq = 0;
    for (let j = 0; j < frameSize; j++) {
      const s = allSamples[base + j];
      sumSq += s * s;
    }
    frameRms[f] = Math.sqrt(sumSq / frameSize);
  }

  // Adaptive noise floor & speech loudness
  const sortedRms = Array.from(frameRms).sort((a, b) => a - b);
  const noiseFloor = sortedRms[Math.floor(sortedRms.length * 0.12)] || 20;
  const speechLevel = sortedRms[Math.floor(sortedRms.length * 0.85)] || 1800;
  const silenceThreshold = Math.max(
    140,
    Math.min(noiseFloor * 2.6 + 85, speechLevel * 0.13)
  );
  const trimSampleThreshold = Math.max(160, Math.round(silenceThreshold * 1.15));

  // Find active outer speech bounds (skip leading/trailing batch silence)
  let firstSpeechFrame = 0;
  while (firstSpeechFrame < totalFrames && frameRms[firstSpeechFrame] <= silenceThreshold) {
    firstSpeechFrame++;
  }
  let lastSpeechFrame = totalFrames - 1;
  while (lastSpeechFrame > firstSpeechFrame && frameRms[lastSpeechFrame] <= silenceThreshold) {
    lastSpeechFrame--;
  }

  if (lastSpeechFrame - firstSpeechFrame < n * 12) {
    // Recording is far too short for N lines — mark unreliable
    return {
      slices: Array.from({ length: n }, () => wavBuffer),
      valleyMatchRatio: 0,
      isReliable: false,
    };
  }

  const activeStart = Math.max(0, firstSpeechFrame - 3);
  const activeEnd = Math.min(totalFrames, lastSpeechFrame + 4);
  const activeFrames = activeEnd - activeStart;

  // 2. Detect all interior silence valleys (down to 70ms so brisk dialogue pauses still register)
  const valleys: SilenceCandidate[] = [];
  let runStart = -1;
  for (let f = activeStart + 4; f < activeEnd - 4; f++) {
    if (frameRms[f] <= silenceThreshold) {
      if (runStart === -1) runStart = f;
    } else if (runStart !== -1) {
      const runLen = f - runStart;
      if (runLen >= 7) {
        const durMs = runLen * frameMs;
        // Pick the quietest point inside the inner 60% of the valley
        const innerStart = runStart + Math.floor(runLen * 0.2);
        const innerEnd = Math.max(innerStart + 1, f - Math.floor(runLen * 0.2));
        let bestFrame = Math.floor((runStart + f) / 2);
        let minRms = Infinity;
        let avgRms = 0;
        for (let k = innerStart; k < innerEnd; k++) {
          avgRms += frameRms[k];
          if (frameRms[k] < minRms) {
            minRms = frameRms[k];
            bestFrame = k;
          }
        }
        avgRms /= Math.max(1, innerEnd - innerStart);
        const quietness = Math.max(0, 1 - avgRms / Math.max(1, silenceThreshold));
        // Strongly reward ~400-1400ms pauses (inter-line silence) over brief pauses
        const durationScore =
          durMs >= 650
            ? 2.4
            : durMs >= 420
              ? 1.85
              : durMs >= 220
                ? 1.15
                : durMs >= 120
                  ? 0.6
                  : 0.25;
        valleys.push({
          cutFrame: bestFrame,
          startFrame: runStart,
          endFrame: f,
          durationMs: durMs,
          quietness,
          valleyBonus: durationScore + quietness * 0.5,
          isTrueValley: durMs >= 130,
        });
      }
      runStart = -1;
    }
  }

  // 3. Expected cumulative cut positions from line speaking weights
  const lineWordCounts = lineTexts.map((t) => {
    const clean = t.replace(/<(?:breath|sigh|laugh|gasp)>/gi, " ").trim();
    return clean ? clean.split(/\s+/).filter(Boolean).length : 1;
  });
  const lineMinFrames = lineWordCounts.map((wc) =>
    wc <= 1 ? 6 : wc <= 3 ? 9 : 13
  );
  const weights = lineTexts.map(estimateSpokenLineWeight);
  const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;
  const expectedLineFrames = weights.map((w) => (w / totalWeight) * activeFrames);

  const numCuts = n - 1;
  const expectedCutFrames: number[] = [];
  let accW = 0;
  for (let k = 0; k < numCuts; k++) {
    accW += weights[k];
    expectedCutFrames.push(activeStart + (accW / totalWeight) * activeFrames);
  }

  // 4. Build candidate pool: all detected silence valleys + local energy minima around each expected cut
  const candidates: SilenceCandidate[] = [...valleys];
  for (let k = 0; k < numCuts; k++) {
    const target = Math.round(expectedCutFrames[k]);
    const searchRadius = Math.max(
      14,
      Math.round(Math.min(expectedLineFrames[k], expectedLineFrames[k + 1]) * 0.45)
    );
    const lo = Math.max(activeStart + 6, target - searchRadius);
    const hi = Math.min(activeEnd - 6, target + searchRadius);

    let bestF = target;
    let bestEnergy = Infinity;
    for (let f = lo; f <= hi; f++) {
      // 3-frame smoothed energy
      const e =
        (frameRms[Math.max(0, f - 1)] +
          frameRms[f] +
          frameRms[Math.min(totalFrames - 1, f + 1)]) /
        3;
      if (e < bestEnergy) {
        bestEnergy = e;
        bestF = f;
      }
    }

    const alreadyCovered = candidates.some((c) => Math.abs(c.cutFrame - bestF) <= 6);
    if (!alreadyCovered) {
      candidates.push({
        cutFrame: bestF,
        startFrame: Math.max(activeStart, bestF - 2),
        endFrame: Math.min(activeEnd, bestF + 2),
        durationMs: 40,
        quietness: Math.max(0, 1 - bestEnergy / Math.max(1, speechLevel)),
        valleyBonus: -0.5, // Penalize fallback cuts so real silence valleys strongly win
        isTrueValley: false,
      });
    }
  }

  candidates.sort((a, b) => a.cutFrame - b.cutFrame);
  const M = candidates.length;

  // 5. Global Dynamic Programming to pick K strictly increasing cuts minimizing total cost
  const INF = 1e12;
  const dp: number[][] = Array.from({ length: numCuts }, () =>
    new Array<number>(M).fill(INF)
  );
  const parent: number[][] = Array.from({ length: numCuts }, () =>
    new Array<number>(M).fill(-1)
  );

  const lineDurationCost = (
    actualFrames: number,
    expectedFrames: number,
    minFrames: number
  ): number => {
    if (actualFrames < minFrames) return 50;
    const ratio = actualFrames / Math.max(12, expectedFrames);
    // Log-ratio is symmetric: 2x too long costs same as 2x too short
    const logErr = Math.log(Math.max(0.05, ratio));
    return logErr * logErr * 3.8;
  };

  const posTolerance = Math.max(40, activeFrames * 0.16);

  // Base case: cut 0 (end of line 0)
  for (let j = 0; j < M; j++) {
    const cand = candidates[j];
    const seg0Len = cand.cutFrame - activeStart;
    if (seg0Len < lineMinFrames[0]) continue;

    const posErr = Math.abs(cand.cutFrame - expectedCutFrames[0]) / posTolerance;
    const durErr = lineDurationCost(seg0Len, expectedLineFrames[0], lineMinFrames[0]);
    dp[0][j] = posErr * posErr * 1.4 + durErr - cand.valleyBonus;
  }

  // Transitions: cut k from cut k-1
  for (let k = 1; k < numCuts; k++) {
    const minFramesK = lineMinFrames[k];
    for (let j = k; j < M; j++) {
      const cand = candidates[j];
      const posErr = Math.abs(cand.cutFrame - expectedCutFrames[k]) / posTolerance;
      const baseCost = posErr * posErr * 1.4 - cand.valleyBonus;

      let bestPrevCost = INF;
      let bestPrevIdx = -1;
      for (let p = k - 1; p < j; p++) {
        if (dp[k - 1][p] >= INF / 2) continue;
        const segLen = cand.cutFrame - candidates[p].cutFrame;
        if (segLen < minFramesK) continue;

        const durErr = lineDurationCost(segLen, expectedLineFrames[k], minFramesK);
        const total = dp[k - 1][p] + durErr + baseCost;
        if (total < bestPrevCost) {
          bestPrevCost = total;
          bestPrevIdx = p;
        }
      }
      dp[k][j] = bestPrevCost;
      parent[k][j] = bestPrevIdx;
    }
  }

  // Final cost includes last segment (line N-1) duration consistency
  let bestLastIdx = -1;
  let bestFinalCost = INF;
  const minFramesLast = lineMinFrames[n - 1];
  for (let j = numCuts - 1; j < M; j++) {
    if (dp[numCuts - 1][j] >= INF / 2) continue;
    const lastSegLen = activeEnd - candidates[j].cutFrame;
    if (lastSegLen < minFramesLast) continue;
    const total =
      dp[numCuts - 1][j] +
      lineDurationCost(lastSegLen, expectedLineFrames[n - 1], minFramesLast);
    if (total < bestFinalCost) {
      bestFinalCost = total;
      bestLastIdx = j;
    }
  }

  // Extract chosen cuts (or proportional fallback if DP couldn't satisfy constraints)
  const chosenCuts: SilenceCandidate[] = [];
  if (bestLastIdx !== -1) {
    let cur = bestLastIdx;
    for (let k = numCuts - 1; k >= 0; k--) {
      chosenCuts.unshift(candidates[cur]);
      cur = parent[k][cur];
    }
  } else {
    for (let k = 0; k < numCuts; k++) {
      const f = Math.round(expectedCutFrames[k]);
      chosenCuts.push({
        cutFrame: f,
        startFrame: f,
        endFrame: f,
        durationMs: 0,
        quietness: 0,
        valleyBonus: 0,
        isTrueValley: false,
      });
    }
  }

  // 6. Slice, trim, fade, and encode each of the N individual WAV buffers
  const boundaries: number[] = [
    activeStart * frameSize,
    ...chosenCuts.map((c) => c.cutFrame * frameSize),
    Math.min(allSamples.length, activeEnd * frameSize),
  ];

  const slices: ArrayBuffer[] = [];
  let validSliceCount = 0;

  for (let i = 0; i < n; i++) {
    const sStart = Math.max(0, Math.min(allSamples.length, boundaries[i]));
    const sEnd = Math.max(sStart, Math.min(allSamples.length, boundaries[i + 1]));
    const rawSlice = allSamples.subarray(sStart, sEnd);
    const polished = polishSegmentSamples(rawSlice, sampleRate, trimSampleThreshold);
    const minValidSec = lineWordCounts[i] <= 2 ? 0.055 : 0.09;
    if (polished.length >= Math.round(sampleRate * minValidSec)) {
      validSliceCount += 1;
    }
    slices.push(encodePcm16ToWavBuffer(polished, sampleRate, 1));
  }

  const trueValleyHits = chosenCuts.filter((c) => c.isTrueValley).length;
  const valleyMatchRatio = numCuts > 0 ? trueValleyHits / numCuts : 1;
  const isReliable = validSliceCount === n && bestLastIdx !== -1;

  return {
    slices,
    valleyMatchRatio,
    isReliable,
  };
}
