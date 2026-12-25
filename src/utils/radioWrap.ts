import { Character, EpisodeRadioWrap, RadioWrapTone, Story } from "../types";
import { OutroPresetId, isBuiltinOutroId } from "./outroMusic";
import { applyPronunciationProcessing } from "./englishProcessor";

export const DEFAULT_RADIO_WRAP: EpisodeRadioWrap = {
  introEnabled: false,
  outroEnabled: false,
  tone: "midnight_warm",
  introText: "",
  outroText: "",
  includeInExport: true,
  updatedAt: 0,
};

export const RADIO_MIX_TIMINGS = {
  introLeadInSec: 2.5,
  introFadeInSec: 0.8,
  introDuckLevel: 0.19,
  introMusicFullLevel: 0.78,
  introTailFadeOutSec: 1.0,
  introToStoryGapSec: 0.6,
  storyToOutroGapSec: 0.6,
  outroMusicFadeInSec: 0.9,
  outroDuckLevel: 0.2,
  outroSwellLevel: 0.82,
  outroSwellTailSec: 2.8,
  outroFadeOutSec: 1.4,
} as const;

export function getEffectiveRadioWrap(
  raw?: EpisodeRadioWrap | null
): EpisodeRadioWrap {
  if (!raw) return { ...DEFAULT_RADIO_WRAP };
  const tone: RadioWrapTone =
    raw.tone === "mystery_hook" || raw.tone === "nostalgic_calm"
      ? raw.tone
      : "midnight_warm";
  return {
    introEnabled: Boolean(raw.introEnabled),
    outroEnabled: Boolean(raw.outroEnabled),
    tone,
    introText: typeof raw.introText === "string" ? raw.introText : "",
    outroText: typeof raw.outroText === "string" ? raw.outroText : "",
    introMusicPreset: raw.introMusicPreset,
    includeInExport: raw.includeInExport !== false,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}

export function resolveIntroMusicPreset(
  wrap: EpisodeRadioWrap | null | undefined,
  fallbackOutroPreset: OutroPresetId
): OutroPresetId {
  const custom = wrap?.introMusicPreset;
  if (custom === "off" || custom === "custom") return custom;
  if (custom && isBuiltinOutroId(custom)) return custom;
  return fallbackOutroPreset === "off" ? "off" : fallbackOutroPreset;
}

export function getProjectNarrator(story: Story): Character {
  const chars = Array.isArray(story.characters) ? story.characters : [];
  return (
    chars.find((c) => c.role === "narrator") ||
    chars[0] || {
      id: "narrator",
      name: "Người kể chuyện",
      role: "narrator",
      voiceName: "Kore",
      toneTag: "Dịu dàng, tự nhiên",
      voicePersona: "Giọng kể chuyện tiếng Việt tự nhiên, ấm áp.",
      inkColor: "#1E3A8A",
    }
  );
}

function hashText(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h) ^ input.charCodeAt(i);
  }
  return (h >>> 0).toString(36);
}

export function getRadioWrapCacheKey(
  kind: "intro" | "outro",
  story: Story,
  narrator: Character,
  rawText: string
): string {
  const mode = story.englishMode || "bilingual";
  const dict = story.pronunciationDict || [];
  const processed = applyPronunciationProcessing(rawText.trim(), mode, dict);
  const modelKey =
    narrator.ttsModel && narrator.ttsModel !== "auto"
      ? narrator.ttsModel
      : narrator.lockedTtsModel || "auto";
  const payload = [
    "radio_wrap_v1",
    kind,
    processed,
    narrator.voiceName,
    narrator.regionalAccent || "bac_hanoi",
    narrator.voicePersona.trim(),
    story.readingPace,
    mode,
    modelKey,
  ].join("||");
  return `rw_${kind}_${hashText(payload)}_${processed.length}`;
}

export function countRadioWords(text: string): number {
  const clean = text.replace(/<(?:breath|sigh|laugh|gasp)>/gi, " ").trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

export function estimateRadioSpeechSeconds(text: string): number {
  const words = countRadioWords(text);
  if (words === 0) return 0;
  // Calm late-night radio cadence (~2.5 words/sec)
  return Math.max(2, Math.round(words / 2.5));
}

/**
 * Repeats a mono music buffer seamlessly up to `targetSamples` using a gentle
 * crossfade overlap so intro/outro beds never end abruptly mid-sentence.
 */
export function loopMusicWithCrossfade(
  source: Float32Array,
  targetSamples: number,
  sampleRate: number
): Float32Array {
  if (source.length === 0 || targetSamples <= 0) {
    return new Float32Array(Math.max(0, targetSamples));
  }
  const out = new Float32Array(targetSamples);
  if (source.length >= targetSamples) {
    out.set(source.subarray(0, targetSamples));
    return out;
  }

  const crossfade = Math.min(
    Math.round(sampleRate * 0.45),
    Math.floor(source.length * 0.25)
  );
  const step = Math.max(1, source.length - crossfade);
  let writePos = 0;
  let iteration = 0;

  while (writePos < targetSamples) {
    const remaining = targetSamples - writePos;
    const copyLen = Math.min(source.length, remaining);
    for (let i = 0; i < copyLen; i++) {
      let sample = source[i];
      if (iteration > 0 && i < crossfade) {
        const t = i / Math.max(1, crossfade);
        out[writePos + i] = out[writePos + i] * (1 - t) + sample * t;
      } else {
        out[writePos + i] = sample;
      }
    }
    writePos += step;
    iteration += 1;
  }
  return out;
}

function softLimit(v: number): number {
  if (Math.abs(v) <= 0.85) return v;
  return 0.96 * Math.tanh(v / 0.96);
}

/**
 * Mixes intro music bed + ducked narrator intro speech + calm tail into one
 * mono Float32Array ready to prepend before episode story segment 01.
 */
export function mixIntroFloat32(
  speechSamples: Float32Array | null,
  musicSamples: Float32Array | null,
  sampleRate: number
): Float32Array {
  const hasSpeech = Boolean(speechSamples && speechSamples.length > 0);
  const hasMusic = Boolean(musicSamples && musicSamples.length > 0);
  if (!hasSpeech && !hasMusic) return new Float32Array(0);

  const T = RADIO_MIX_TIMINGS;
  const leadInSamples = hasMusic ? Math.round(sampleRate * T.introLeadInSec) : 0;
  const speechLen = hasSpeech ? speechSamples!.length : 0;
  const musicTailSamples = hasMusic
    ? Math.round(sampleRate * T.introTailFadeOutSec)
    : 0;
  const gapSamples = Math.round(sampleRate * T.introToStoryGapSec);

  const activeEnd = hasSpeech
    ? leadInSamples + speechLen + musicTailSamples
    : Math.min(
        musicSamples!.length,
        Math.round(sampleRate * 4.5)
      );
  const totalSamples = activeEnd + gapSamples;
  const out = new Float32Array(totalSamples);

  if (hasMusic) {
    const bed = loopMusicWithCrossfade(musicSamples!, activeEnd, sampleRate);
    const fadeInLen = Math.round(sampleRate * T.introFadeInSec);
    const duckRampLen = Math.round(sampleRate * 0.65);
    const duckStart = Math.max(0, leadInSamples - Math.round(sampleRate * 0.35));
    const speechEnd = leadInSamples + speechLen;

    for (let i = 0; i < activeEnd; i++) {
      let gain: number = T.introMusicFullLevel;
      if (i < fadeInLen) {
        gain *= i / Math.max(1, fadeInLen);
      }
      if (hasSpeech) {
        if (i >= duckStart && i < duckStart + duckRampLen) {
          const t = (i - duckStart) / Math.max(1, duckRampLen);
          gain =
            gain * (1 - t) +
            T.introDuckLevel * t;
        } else if (i >= duckStart + duckRampLen && i < speechEnd) {
          gain = T.introDuckLevel;
        } else if (i >= speechEnd) {
          const rem = activeEnd - i;
          const fadeRatio = Math.max(0, rem / Math.max(1, musicTailSamples));
          gain = T.introDuckLevel * fadeRatio;
        }
      } else {
        const tailLen = Math.round(sampleRate * 1.1);
        if (i >= activeEnd - tailLen) {
          gain *= Math.max(0, (activeEnd - i) / Math.max(1, tailLen));
        }
      }
      out[i] += bed[i] * gain;
    }
  }

  if (hasSpeech) {
    for (let i = 0; i < speechLen; i++) {
      const idx = leadInSamples + i;
      if (idx < totalSamples) {
        out[idx] = softLimit(out[idx] + speechSamples![i]);
      }
    }
  }

  return out;
}

/**
 * Mixes calm post-story gap + narrator outro speech over soft music bed +
 * gentle musical swell & smooth fade-out.
 */
export function mixOutroFloat32(
  speechSamples: Float32Array | null,
  musicSamples: Float32Array | null,
  sampleRate: number
): Float32Array {
  const hasSpeech = Boolean(speechSamples && speechSamples.length > 0);
  const hasMusic = Boolean(musicSamples && musicSamples.length > 0);
  if (!hasSpeech && !hasMusic) return new Float32Array(0);

  const T = RADIO_MIX_TIMINGS;
  const gapSamples = Math.round(sampleRate * T.storyToOutroGapSec);
  const speechLen = hasSpeech ? speechSamples!.length : 0;
  const speechStart = gapSamples + (hasMusic && hasSpeech ? Math.round(sampleRate * 0.45) : 0);
  const speechEnd = speechStart + speechLen;
  const swellTailSamples = hasMusic
    ? Math.round(sampleRate * T.outroSwellTailSec)
    : Math.round(sampleRate * 0.35);
  const totalSamples = hasSpeech
    ? speechEnd + swellTailSamples
    : gapSamples + musicSamples!.length + Math.round(sampleRate * 0.14);

  const out = new Float32Array(totalSamples);

  if (hasMusic) {
    const musicLen = Math.max(1, totalSamples - gapSamples);
    const bed = loopMusicWithCrossfade(musicSamples!, musicLen, sampleRate);
    const fadeInLen = Math.round(sampleRate * T.outroMusicFadeInSec);
    const swellRampLen = Math.round(sampleRate * 0.85);
    const fadeOutLen = Math.round(sampleRate * T.outroFadeOutSec);

    for (let i = 0; i < musicLen; i++) {
      const globalIdx = gapSamples + i;
      let gain: number = hasSpeech ? T.outroDuckLevel : T.outroSwellLevel;

      if (i < fadeInLen) {
        gain *= i / Math.max(1, fadeInLen);
      } else if (hasSpeech && globalIdx >= speechEnd) {
        const afterSpeech = globalIdx - speechEnd;
        if (afterSpeech < swellRampLen) {
          const t = afterSpeech / Math.max(1, swellRampLen);
          gain = T.outroDuckLevel * (1 - t) + T.outroSwellLevel * t;
        } else {
          gain = T.outroSwellLevel;
        }
      }

      const fromEnd = musicLen - 1 - i;
      if (fromEnd < fadeOutLen) {
        gain *= Math.max(0, fromEnd / Math.max(1, fadeOutLen));
      }

      out[globalIdx] += bed[i] * gain;
    }
  }

  if (hasSpeech) {
    for (let i = 0; i < speechLen; i++) {
      const idx = speechStart + i;
      if (idx < totalSamples) {
        out[idx] = softLimit(out[idx] + speechSamples![i]);
      }
    }
  }

  return out;
}

/**
 * Encodes a mono Float32Array into a standard 16-bit PCM RIFF/WAVE ArrayBuffer.
 */
export function encodeFloat32ToWavArrayBuffer(
  samples: Float32Array,
  sampleRate = 24000
): ArrayBuffer {
  const pcmBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + pcmBytes);
  const view = new DataView(buffer);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(off + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcmBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, pcmBytes, true);

  let off = 44;
  for (let i = 0; i < samples.length; i++) {
    const c = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(off, c < 0 ? c * 0x8000 : c * 0x7fff, true);
    off += 2;
  }

  return buffer;
}
