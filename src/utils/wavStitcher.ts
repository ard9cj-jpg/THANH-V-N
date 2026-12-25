import { SegmentSfx } from "../types";
import {
  BreathPresetId,
  BreathTone,
  generateBreathPauseFloat32,
} from "./breathSound";
import { ensureSfxLoaded, mixSfxIntoSegmentFloat32 } from "./sfxEngine";

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

interface ParsedWav {
  pcm: Uint8Array;
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
}

export function extractWavPcm(wavBuffer: ArrayBuffer): ParsedWav {
  const view = new DataView(wavBuffer);
  const bytes = new Uint8Array(wavBuffer);

  // Default Gemini 3.8 TTS WAV format: 24kHz mono 16-bit PCM
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;

  // Verify RIFF/WAVE signature
  if (
    wavBuffer.byteLength >= 44 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  ) {
    let offset = 12;
    let dataStart = 44;
    let dataSize = wavBuffer.byteLength - 44;

    while (offset + 8 <= wavBuffer.byteLength) {
      const chunkId = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3]
      );
      const chunkSize = view.getUint32(offset + 4, true);
      if (chunkId === "fmt " && offset + 24 <= wavBuffer.byteLength) {
        numChannels = view.getUint16(offset + 10, true) || 1;
        sampleRate = view.getUint32(offset + 12, true) || 24000;
        bitsPerSample = view.getUint16(offset + 22, true) || 16;
      } else if (chunkId === "data") {
        dataStart = offset + 8;
        dataSize = Math.min(chunkSize, wavBuffer.byteLength - dataStart);
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }

    return {
      pcm: bytes.subarray(dataStart, dataStart + dataSize),
      sampleRate,
      numChannels,
      bitsPerSample,
    };
  }

  // Fallback: treat entire buffer as raw PCM if header missing
  return {
    pcm: bytes,
    sampleRate,
    numChannels,
    bitsPerSample,
  };
}

export function getWavDurationSeconds(wavBuffer: ArrayBuffer): number {
  const { pcm, sampleRate, numChannels, bitsPerSample } = extractWavPcm(wavBuffer);
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  if (byteRate <= 0) return 0;
  return pcm.byteLength / byteRate;
}

function writeAscii(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function trimPcm16EdgeSilence(
  pcm: Uint8Array,
  sampleRate: number,
  blockAlign: number
): Uint8Array {
  if (blockAlign !== 2 || pcm.byteLength < sampleRate * 0.2 * 2) return pcm;
  const totalSamples = Math.floor(pcm.byteLength / 2);
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const threshold = 210; // ~ -44 dBFS for 16-bit PCM

  let firstActive = 0;
  while (firstActive < totalSamples) {
    if (Math.abs(view.getInt16(firstActive * 2, true)) > threshold) break;
    firstActive++;
  }
  if (firstActive >= totalSamples) return pcm;

  let lastActive = totalSamples - 1;
  while (lastActive > firstActive) {
    if (Math.abs(view.getInt16(lastActive * 2, true)) > threshold) break;
    lastActive--;
  }

  const leadPad = Math.round(sampleRate * 0.02); // 20ms lead-in
  const tailPad = Math.round(sampleRate * 0.03); // 30ms tail-out
  const start = Math.max(0, firstActive - leadPad);
  const end = Math.min(totalSamples, lastActive + tailPad);
  return pcm.subarray(start * 2, end * 2);
}

export function stitchWavSegments(
  items: Array<{
    wavBuffer: ArrayBuffer;
    pauseAfterMs: number;
    includeBreathSfx?: boolean;
    breathPreset?: BreathPresetId;
    breathTone?: BreathTone;
  }>
): Blob {
  if (items.length === 0) {
    throw new Error("Không có đoạn âm thanh nào để ghép.");
  }

  const parsed = items.map((item) => {
    const extracted = extractWavPcm(item.wavBuffer);
    const blockAlign = extracted.numChannels * (extracted.bitsPerSample / 8);
    const trimmedPcm = trimPcm16EdgeSilence(
      extracted.pcm,
      extracted.sampleRate,
      blockAlign
    );
    return {
      ...extracted,
      pcm: trimmedPcm,
      pauseAfterMs: item.pauseAfterMs,
      includeBreathSfx: Boolean(item.includeBreathSfx),
      breathPreset: item.breathPreset || "inhale-soft",
      breathTone: item.breathTone,
    };
  });

  const sampleRate = parsed[0].sampleRate;
  const numChannels = parsed[0].numChannels;
  const bitsPerSample = parsed[0].bitsPerSample;
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;

  // Compute total PCM length including natural silence / real breath clips between segments
  let totalPcmBytes = 0;
  const pauseMeta: Array<{
    bytes: number;
    frames: number;
    breathFloat: Float32Array | null;
  }> = [];

  parsed.forEach((entry, idx) => {
    totalPcmBytes += entry.pcm.byteLength;
    const isLast = idx === parsed.length - 1;
    const pauseMs = isLast ? 220 : Math.max(0, entry.pauseAfterMs);
    let breathFloat: Float32Array | null = null;
    let frames = Math.round((sampleRate * pauseMs) / 1000);

    if (
      !isLast &&
      entry.includeBreathSfx &&
      entry.breathPreset !== "off" &&
      pauseMs >= 320 &&
      bitsPerSample === 16
    ) {
      breathFloat = generateBreathPauseFloat32(sampleRate, {
        pauseMs,
        preset: entry.breathPreset,
        tone: entry.breathTone || "warm",
        seed: idx + 1,
      });
      frames = Math.max(frames, breathFloat.length);
    }

    const silenceBytes = frames * blockAlign;
    pauseMeta.push({ bytes: silenceBytes, frames, breathFloat });
    totalPcmBytes += silenceBytes;
  });

  const outBuffer = new ArrayBuffer(44 + totalPcmBytes);
  const view = new DataView(outBuffer);
  const outBytes = new Uint8Array(outBuffer);

  // Standard 44-byte RIFF/WAVE header
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + totalPcmBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, totalPcmBytes, true);

  let writeOffset = 44;
  parsed.forEach((entry, idx) => {
    outBytes.set(entry.pcm, writeOffset);
    writeOffset += entry.pcm.byteLength;

    const pm = pauseMeta[idx];
    if (pm.breathFloat && bitsPerSample === 16 && pm.frames > 0) {
      const count = Math.min(pm.frames, pm.breathFloat.length);
      let bOff = writeOffset;
      for (let i = 0; i < count; i++) {
        const clamped = Math.max(-1, Math.min(1, pm.breathFloat[i]));
        const sample16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
        for (let ch = 0; ch < numChannels; ch++) {
          view.setInt16(bOff, sample16, true);
          bOff += 2;
        }
      }
    }
    writeOffset += pm.bytes;
  });

  return new Blob([outBuffer], { type: "audio/wav" });
}

function isWavHeader(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 12) return false;
  const b = new Uint8Array(buffer, 0, 12);
  return (
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x41 &&
    b[10] === 0x56 &&
    b[11] === 0x45
  );
}

function resampleFloat32Mono(
  input: Float32Array,
  fromRate: number,
  toRate: number,
  speedFactor = 1.0
): Float32Array {
  const effectiveRatio = (fromRate * speedFactor) / toRate;
  if (Math.abs(effectiveRatio - 1.0) < 0.002) return input;
  const outLength = Math.max(1, Math.floor(input.length / effectiveRatio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const srcPos = i * effectiveRatio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[Math.min(idx, input.length - 1)];
    const s1 = input[Math.min(idx + 1, input.length - 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/**
 * Trims excessive leading/trailing silence (eliminating baked-in MP3/TTS padding)
 * and optionally compresses overly long internal dead-air gaps (> 260ms) that
 * occur when concatenating multiple short TTS chunks into a single batch.
 */
function tightenFloat32Silence(
  input: Float32Array,
  sampleRate: number,
  compressInternalGaps: boolean
): Float32Array {
  if (input.length < sampleRate * 0.15) return input;

  const threshold = 0.0065; // ~ -44 dBFS
  const len = input.length;

  let firstActive = 0;
  while (firstActive < len && Math.abs(input[firstActive]) <= threshold) {
    firstActive++;
  }
  if (firstActive >= len) return input;

  let lastActive = len - 1;
  while (lastActive > firstActive && Math.abs(input[lastActive]) <= threshold) {
    lastActive--;
  }

  const leadPad = Math.round(sampleRate * 0.02); // 20ms
  const tailPad = Math.round(sampleRate * 0.03); // 30ms
  const trimStart = Math.max(0, firstActive - leadPad);
  const trimEnd = Math.min(len, lastActive + tailPad);
  const trimmed = input.subarray(trimStart, trimEnd);

  if (!compressInternalGaps) {
    return trimmed;
  }

  // Scan in 10ms frames to tighten internal dead silence runs > 260ms down to 120ms
  const frameSize = Math.max(1, Math.round(sampleRate * 0.01));
  const maxAllowedSilentFrames = 26; // 260ms
  const targetSilentFrames = 12; // 120ms
  const totalFrames = Math.ceil(trimmed.length / frameSize);

  const isSilentFrame = new Uint8Array(totalFrames);
  for (let f = 0; f < totalFrames; f++) {
    const fStart = f * frameSize;
    const fEnd = Math.min(trimmed.length, fStart + frameSize);
    let peak = 0;
    for (let i = fStart; i < fEnd; i++) {
      const a = Math.abs(trimmed[i]);
      if (a > peak) peak = a;
    }
    if (peak <= threshold) {
      isSilentFrame[f] = 1;
    }
  }

  // Collect kept sample ranges
  const ranges: Array<[number, number]> = [];
  let f = 0;
  let totalKeptSamples = 0;

  while (f < totalFrames) {
    if (!isSilentFrame[f]) {
      const runStart = f;
      while (f < totalFrames && !isSilentFrame[f]) f++;
      const s0 = runStart * frameSize;
      const s1 = Math.min(trimmed.length, f * frameSize);
      ranges.push([s0, s1]);
      totalKeptSamples += s1 - s0;
    } else {
      const runStart = f;
      while (f < totalFrames && isSilentFrame[f]) f++;
      const silentLen = f - runStart;
      if (silentLen > maxAllowedSilentFrames) {
        const keepFront = Math.floor(targetSilentFrames / 2);
        const keepBack = targetSilentFrames - keepFront;
        const a0 = runStart * frameSize;
        const a1 = Math.min(trimmed.length, (runStart + keepFront) * frameSize);
        const b0 = Math.max(a1, (f - keepBack) * frameSize);
        const b1 = Math.min(trimmed.length, f * frameSize);
        if (a1 > a0) {
          ranges.push([a0, a1]);
          totalKeptSamples += a1 - a0;
        }
        if (b1 > b0) {
          ranges.push([b0, b1]);
          totalKeptSamples += b1 - b0;
        }
      } else {
        const s0 = runStart * frameSize;
        const s1 = Math.min(trimmed.length, f * frameSize);
        ranges.push([s0, s1]);
        totalKeptSamples += s1 - s0;
      }
    }
  }

  if (totalKeptSamples === trimmed.length) {
    return trimmed;
  }

  const out = new Float32Array(totalKeptSamples);
  let offset = 0;
  for (const [s0, s1] of ranges) {
    out.set(trimmed.subarray(s0, s1), offset);
    offset += s1 - s0;
  }
  return out;
}

/**
 * Decodes and stitches any mix of WAV (Gemini AI) and MP3 (unlimited fallback)
 * audio clips into a single standard 24kHz mono 16-bit PCM .wav Blob with
 * natural inter-segment pauses and trimmed dead-air padding.
 */
export interface StitchAudioOptions {
  introFloat32?: Float32Array | null;
  outroFloat32?: Float32Array | null;
  outroGapMs?: number;
  outroSkipGap?: boolean;
}

export async function stitchMixedAudioToWav(
  items: Array<{
    buffer: ArrayBuffer;
    pauseAfterMs: number;
    speedFactor?: number;
    compressInternalGaps?: boolean;
    includeBreathSfx?: boolean;
    breathPreset?: BreathPresetId;
    breathTone?: BreathTone;
    sfx?: SegmentSfx | null;
  }>,
  options?: StitchAudioOptions
): Promise<Blob> {
  if (items.length === 0) {
    throw new Error("Không có đoạn âm thanh nào để ghép.");
  }

  const hasIntro = Boolean(options?.introFloat32 && options.introFloat32.length > 0);
  const hasOutro = Boolean(options?.outroFloat32 && options.outroFloat32.length > 0);

  // Fast path: if all items are already RIFF/WAVE and no resampling, SFX mixing, intro, or chapter outro requested
  const allNativeWav =
    !hasIntro &&
    !hasOutro &&
    items.every(
      (item) =>
        isWavHeader(item.buffer) &&
        (!item.speedFactor || Math.abs(item.speedFactor - 1.0) < 0.01) &&
        !item.compressInternalGaps &&
        !item.sfx
    );
  if (allNativeWav) {
    return stitchWavSegments(
      items.map((item) => ({
        wavBuffer: item.buffer,
        pauseAfterMs: item.pauseAfterMs,
        includeBreathSfx: item.includeBreathSfx,
        breathPreset: item.breathPreset,
        breathTone: item.breathTone,
      }))
    );
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    // Ultra-safe fallback: concatenate raw bytes as MP3 if Web Audio unavailable
    return new Blob(
      items.map((i) => i.buffer),
      { type: "audio/mpeg" }
    );
  }

  const targetSampleRate = 24000;
  const ctx = new AudioCtx();
  try {
    const decodedChunks: Array<{
      samples: Float32Array;
      pauseAfterMs: number;
      includeBreathSfx: boolean;
      breathPreset: BreathPresetId;
      breathTone?: BreathTone;
    }> = [];

    for (const item of items) {
      const cloned = item.buffer.slice(0);
      const audioBuffer = await ctx.decodeAudioData(cloned);
      const ch0 = audioBuffer.getChannelData(0);
      let mono: Float32Array;
      if (audioBuffer.numberOfChannels > 1) {
        const ch1 = audioBuffer.getChannelData(1);
        mono = new Float32Array(ch0.length);
        for (let i = 0; i < ch0.length; i++) {
          mono[i] = (ch0[i] + ch1[i]) * 0.5;
        }
      } else {
        mono = ch0;
      }

      const resampled = resampleFloat32Mono(
        mono,
        audioBuffer.sampleRate,
        targetSampleRate,
        item.speedFactor || 1.0
      );
      let processed = tightenFloat32Silence(
        resampled,
        targetSampleRate,
        Boolean(item.compressInternalGaps)
      );

      // Mix segment SFX (ambience bed or timed one-shot foley) cleanly into this segment
      if (item.sfx) {
        const sfxFloat = await ensureSfxLoaded(item.sfx.sfxId);
        if (sfxFloat && sfxFloat.length > 0) {
          processed = mixSfxIntoSegmentFloat32(
            processed,
            targetSampleRate,
            item.sfx,
            sfxFloat
          );
        }
      }

      decodedChunks.push({
        samples: processed,
        pauseAfterMs: item.pauseAfterMs,
        includeBreathSfx: Boolean(item.includeBreathSfx),
        breathPreset: item.breathPreset || "inhale-soft",
        breathTone: item.breathTone,
      });
    }

    const introClip = hasIntro ? options!.introFloat32! : null;
    const outroClip = hasOutro ? options!.outroFloat32! : null;
    const outroSkipGap = Boolean(options?.outroSkipGap);
    const outroGapMs = outroSkipGap ? 0 : Math.max(150, options?.outroGapMs ?? 380);
    const outroTailSamples =
      outroClip && !outroSkipGap ? Math.round(targetSampleRate * 0.14) : 0;

    let totalSamples = introClip ? introClip.length : 0;
    const pauseInfos: Array<{
      samples: number;
      breathFloat: Float32Array | null;
    }> = [];
    decodedChunks.forEach((chunk, idx) => {
      totalSamples += chunk.samples.length;
      const isLast = idx === decodedChunks.length - 1;
      const pauseMs = isLast
        ? outroClip
          ? outroGapMs
          : 220
        : Math.max(0, chunk.pauseAfterMs);
      let silenceSamples = Math.round((targetSampleRate * pauseMs) / 1000);
      let breathFloat: Float32Array | null = null;

      if (
        !isLast &&
        chunk.includeBreathSfx &&
        chunk.breathPreset !== "off" &&
        pauseMs >= 320
      ) {
        breathFloat = generateBreathPauseFloat32(targetSampleRate, {
          pauseMs,
          preset: chunk.breathPreset,
          tone: chunk.breathTone || "warm",
          seed: idx + 1,
        });
        silenceSamples = Math.max(silenceSamples, breathFloat.length);
      }

      pauseInfos.push({ samples: silenceSamples, breathFloat });
      totalSamples += silenceSamples;
    });

    if (outroClip) {
      totalSamples += outroClip.length + outroTailSamples;
    }

    const totalPcmBytes = totalSamples * 2;
    const outBuffer = new ArrayBuffer(44 + totalPcmBytes);
    const view = new DataView(outBuffer);

    writeAscii(view, 0, "RIFF");
    view.setUint32(4, 36 + totalPcmBytes, true);
    writeAscii(view, 8, "WAVE");
    writeAscii(view, 12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, targetSampleRate, true);
    view.setUint32(28, targetSampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(view, 36, "data");
    view.setUint32(40, totalPcmBytes, true);

    let byteOffset = 44;
    if (introClip) {
      for (let i = 0; i < introClip.length; i++) {
        const clamped = Math.max(-1, Math.min(1, introClip[i]));
        view.setInt16(
          byteOffset,
          clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
          true
        );
        byteOffset += 2;
      }
    }

    decodedChunks.forEach((chunk, idx) => {
      const s = chunk.samples;
      for (let i = 0; i < s.length; i++) {
        const clamped = Math.max(-1, Math.min(1, s[i]));
        view.setInt16(
          byteOffset,
          clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
          true
        );
        byteOffset += 2;
      }

      const info = pauseInfos[idx];
      if (info.breathFloat && info.samples > 0) {
        const count = Math.min(info.samples, info.breathFloat.length);
        let bOff = byteOffset;
        for (let i = 0; i < count; i++) {
          const clamped = Math.max(-1, Math.min(1, info.breathFloat[i]));
          view.setInt16(
            bOff,
            clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
            true
          );
          bOff += 2;
        }
      }
      byteOffset += info.samples * 2;
    });

    if (outroClip) {
      for (let i = 0; i < outroClip.length; i++) {
        const clamped = Math.max(-1, Math.min(1, outroClip[i]));
        view.setInt16(
          byteOffset,
          clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
          true
        );
        byteOffset += 2;
      }
      byteOffset += outroTailSamples * 2;
    }

    return new Blob([outBuffer], { type: "audio/wav" });
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function decodeAudioBufferToMono24k(
  buffer: ArrayBuffer,
  speedFactor = 1.0
): Promise<Float32Array> {
  const targetSampleRate = 24000;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    return new Float32Array(0);
  }
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(buffer.slice(0));
    const ch0 = decoded.getChannelData(0);
    let mono: Float32Array;
    if (decoded.numberOfChannels > 1) {
      const ch1 = decoded.getChannelData(1);
      mono = new Float32Array(ch0.length);
      for (let i = 0; i < ch0.length; i++) {
        mono[i] = (ch0[i] + ch1[i]) * 0.5;
      }
    } else {
      mono = ch0;
    }
    const resampled = resampleFloat32Mono(
      mono,
      decoded.sampleRate,
      targetSampleRate,
      speedFactor
    );
    return tightenFloat32Silence(resampled, targetSampleRate, false);
  } finally {
    await ctx.close().catch(() => {});
  }
}
