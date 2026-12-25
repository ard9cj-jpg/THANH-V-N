import {
  Character,
  EnglishHandlingMode,
  PronunciationEntry,
  ReadingPace,
  VoiceName,
} from "../types";
import {
  applyPronunciationProcessing,
  splitBilingualChunks,
} from "./englishProcessor";

const VOICE_PROFILE_NUANCE: Record<VoiceName, { pitch: number; rateFactor: number }> = {
  Charon: { pitch: 0.84, rateFactor: 0.95 },
  Fenrir: { pitch: 0.9, rateFactor: 1.0 },
  Kore: { pitch: 1.04, rateFactor: 0.99 },
  Puck: { pitch: 1.12, rateFactor: 1.06 },
  Zephyr: { pitch: 1.18, rateFactor: 0.98 },
};

const PACE_RATE_MULTIPLIER: Record<ReadingPace, number> = {
  slow: 0.88,
  natural: 1.0,
  lively: 1.12,
};

const CUE_PAUSE_MS: Record<string, number> = {
  "<breath>": 150,
  "<sigh>": 280,
  "<laugh>": 130,
  "<gasp>": 110,
};

export interface BrowserVoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  isMultilingual?: boolean;
}

export function isBrowserTtsSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  );
}

export function isMultilingualVoice(v: SpeechSynthesisVoice | null | undefined): boolean {
  if (!v) return false;
  return v.name.toLowerCase().includes("multilingual");
}

type VoiceGender = "male" | "female" | "unknown";
type VoiceVendor = "microsoft-natural" | "microsoft" | "google" | "apple" | "other";

function detectVoiceVendor(v: SpeechSynthesisVoice | null | undefined): VoiceVendor {
  if (!v) return "other";
  const n = v.name.toLowerCase();
  if (n.includes("microsoft") && (n.includes("natural") || n.includes("online"))) {
    return "microsoft-natural";
  }
  if (n.includes("microsoft")) return "microsoft";
  if (n.includes("google")) return "google";
  if (
    n.includes("apple") ||
    n.includes("siri") ||
    n.includes("linh") ||
    n.includes("samantha") ||
    n.includes("daniel") ||
    n.includes("karen") ||
    n.includes("moira") ||
    n.includes("tessa") ||
    n.includes("alex")
  ) {
    return "apple";
  }
  return "other";
}

function detectVoiceGender(v: SpeechSynthesisVoice | null | undefined): VoiceGender {
  if (!v) return "unknown";
  const n = v.name.toLowerCase();

  // Explicit gender keywords
  if (/\bfemale\b|\bnữ\b|\bnu\b/.test(n)) return "female";
  if (/\bmale\b|\bnam\b/.test(n) && !n.includes("vietnam")) return "male";

  // Known Vietnamese voices (Google Tiếng Việt is female by default)
  if (
    n.includes("hoaimy") ||
    n.includes("hoai my") ||
    n.includes("linh") ||
    n.includes("an") && n.includes("microsoft") ||
    n.includes("google tiếng việt") ||
    n.includes("google vietnamese")
  ) {
    return "female";
  }
  if (n.includes("namminh") || n.includes("nam minh")) {
    return "male";
  }

  // Known English & Multilingual voices
  if (
    /\b(ava|emma|aria|jenny|samantha|zira|sara|michelle|ana|sonia|libby|natasha|clara|karen|moira|tessa|vivienne|seraphina|fiona|victoria|kate|allison|susan|hazel|linda|catherine)\b/.test(
      n
    ) ||
    n.includes("google us english")
  ) {
    return "female";
  }
  if (
    /\b(andrew|brian|guy|david|daniel|ryan|christopher|eric|roger|steffan|tony|alex|george|mark|richard|james|remy|florian|william|liam|thomas|oliver|arthur)\b/.test(
      n
    )
  ) {
    return "male";
  }

  return "unknown";
}

function scoreVoiceQuality(v: SpeechSynthesisVoice): number {
  const name = v.name.toLowerCase();
  if (name.includes("multilingual") && (name.includes("natural") || name.includes("online"))) {
    return 5;
  }
  if (name.includes("natural") || name.includes("online")) return 4;
  if (name.includes("hoaimy") || name.includes("namminh") || name.includes("linh")) return 3;
  if (name.includes("google") || name.includes("microsoft")) return 2;
  return 1;
}

export function getMultilingualVoices(): SpeechSynthesisVoice[] {
  if (!isBrowserTtsSupported()) return [];
  const all = window.speechSynthesis.getVoices() || [];
  return all
    .filter((v) => isMultilingualVoice(v))
    .sort((a, b) => scoreVoiceQuality(b) - scoreVoiceQuality(a));
}

export function getVietnameseVoices(): SpeechSynthesisVoice[] {
  if (!isBrowserTtsSupported()) return [];
  const all = window.speechSynthesis.getVoices() || [];
  return all
    .filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith("vi"))
    .sort((a, b) => scoreVoiceQuality(b) - scoreVoiceQuality(a));
}

function getEnglishVoices(): SpeechSynthesisVoice[] {
  if (!isBrowserTtsSupported()) return [];
  const all = window.speechSynthesis.getVoices() || [];
  return all
    .filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith("en"))
    .sort((a, b) => {
      const usBonus = (v: SpeechSynthesisVoice) =>
        v.lang.toLowerCase().includes("us") ? 1 : 0;
      return scoreVoiceQuality(b) + usBonus(b) - (scoreVoiceQuality(a) + usBonus(a));
    });
}

export function listAvailableVietnameseBrowserVoices(): BrowserVoiceOption[] {
  const viList = getVietnameseVoices().map((v) => ({
    voiceURI: v.voiceURI,
    name: v.name,
    lang: v.lang,
    localService: v.localService,
    isMultilingual: isMultilingualVoice(v),
  }));

  const seen = new Set(viList.map((v) => v.voiceURI));
  const multiList = getMultilingualVoices()
    .filter((v) => !seen.has(v.voiceURI))
    .slice(0, 8)
    .map((v) => ({
      voiceURI: v.voiceURI,
      name: `${v.name.replace(/\s*\(Natural\)\s*/i, " ")} — Đa ngôn ngữ Anh–Việt`,
      lang: v.lang,
      localService: v.localService,
      isMultilingual: true,
    }));

  return [...viList, ...multiList];
}

export function subscribeBrowserVoices(
  onUpdate: (voices: BrowserVoiceOption[]) => void
): () => void {
  if (!isBrowserTtsSupported()) {
    onUpdate([]);
    return () => {};
  }
  const emit = () => onUpdate(listAvailableVietnameseBrowserVoices());
  emit();
  window.speechSynthesis.addEventListener?.("voiceschanged", emit);
  // Fallback delayed check for Safari/Chromium cold voice load
  const timer = window.setTimeout(emit, 450);
  return () => {
    window.clearTimeout(timer);
    window.speechSynthesis.removeEventListener?.("voiceschanged", emit);
  };
}

export function sanitizeTextForBrowserTts(text: string): string {
  return text
    .replace(/<(?:breath|sigh|laugh|gasp)>/gi, ", ")
    .replace(/\s+([,.!?…])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function estimateSpeechDurationSeconds(
  cleanText: string,
  effectiveRate: number
): number {
  const words = cleanText ? cleanText.split(/\s+/).filter(Boolean).length : 0;
  return Math.max(1.2, words / (2.55 * Math.max(0.5, effectiveRate)));
}

function pickVietnameseVoiceForCharacter(
  character: Character,
  viVoices: SpeechSynthesisVoice[],
  multiVoices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  // Respect explicit per-character browser voice choice (including Multilingual voices)
  if (character.browserVoiceURI) {
    const explicit =
      viVoices.find((v) => v.voiceURI === character.browserVoiceURI) ||
      multiVoices.find((v) => v.voiceURI === character.browserVoiceURI);
    if (explicit) return explicit;
  }

  if (viVoices.length === 0) {
    return multiVoices[0] || null;
  }
  if (viVoices.length === 1) return viVoices[0];

  const wantsMale =
    character.voiceName === "Charon" || character.voiceName === "Fenrir";
  const wantsFemale =
    character.voiceName === "Kore" || character.voiceName === "Zephyr";

  const matched = viVoices.find((v) => {
    const g = detectVoiceGender(v);
    if (wantsMale) return g === "male";
    if (wantsFemale) return g === "female";
    return false;
  });

  if (matched) return matched;

  const order: VoiceName[] = ["Charon", "Kore", "Fenrir", "Puck", "Zephyr"];
  const idx = Math.max(0, order.indexOf(character.voiceName));
  return viVoices[idx % viVoices.length];
}

/**
 * Picks the English voice whose ACTUAL gender and speech engine best match
 * the chosen Vietnamese voice — eliminating jarring female-to-male or
 * neural-to-robotic tone jumps on embedded English words.
 */
function pickToneMatchedEnglishVoice(
  character: Character,
  chosenViVoice: SpeechSynthesisVoice | null,
  enVoices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  if (enVoices.length === 0) return null;

  // Always match the ACTUAL gender of the Vietnamese voice that is speaking!
  const actualViGender = detectVoiceGender(chosenViVoice);
  const targetGender: VoiceGender =
    actualViGender !== "unknown"
      ? actualViGender
      : character.voiceName === "Charon" || character.voiceName === "Fenrir"
        ? "male"
        : "female";

  const viVendor = detectVoiceVendor(chosenViVoice);

  let bestVoice = enVoices[0];
  let bestScore = -999;

  for (const v of enVoices) {
    let score = scoreVoiceQuality(v);
    const g = detectVoiceGender(v);
    const vendor = detectVoiceVendor(v);

    // Highest priority: same gender as the actual Vietnamese voice
    if (g === targetGender) {
      score += 12;
    } else if (g !== "unknown" && g !== targetGender) {
      score -= 10;
    }

    // Second priority: same synthesis engine/timbre family (Google↔Google, Microsoft Natural↔Microsoft Natural)
    if (viVendor !== "other" && vendor === viVendor) {
      score += 7;
    } else if (
      viVendor === "microsoft-natural" &&
      vendor === "microsoft"
    ) {
      score += 2;
    }

    if (v.lang.toLowerCase().includes("us")) {
      score += 1.5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestVoice = v;
    }
  }

  return bestVoice;
}

/**
 * Returns tone-matching diagnostics for UI display in the English Handling drawer.
 */
export function getBrowserBilingualStatus(character: Character): {
  viVoiceName: string | null;
  enVoiceName: string | null;
  isSingleMultilingual: boolean;
  availableMultilingualCount: number;
} {
  if (!isBrowserTtsSupported()) {
    return {
      viVoiceName: null,
      enVoiceName: null,
      isSingleMultilingual: false,
      availableMultilingualCount: 0,
    };
  }
  const viVoices = getVietnameseVoices();
  const multiVoices = getMultilingualVoices();
  const enVoices = getEnglishVoices();
  const chosenVi = pickVietnameseVoiceForCharacter(character, viVoices, multiVoices);
  const singleMulti = isMultilingualVoice(chosenVi);
  const chosenEn = singleMulti
    ? chosenVi
    : pickToneMatchedEnglishVoice(character, chosenVi, enVoices);

  return {
    viVoiceName: chosenVi?.name || null,
    enVoiceName: chosenEn?.name || null,
    isSingleMultilingual: singleMulti,
    availableMultilingualCount: multiVoices.length,
  };
}

/**
 * Picks the best matching Multilingual voice URI for a character (male/female)
 * so one single neural voice reads both Vietnamese and English seamlessly.
 */
export function pickBestMultilingualVoiceURI(character: Character): string | null {
  const multiVoices = getMultilingualVoices();
  if (multiVoices.length === 0) return null;
  const wantsMale =
    character.voiceName === "Charon" || character.voiceName === "Fenrir";
  const targetGender: VoiceGender = wantsMale ? "male" : "female";

  const matched = multiVoices.find((v) => detectVoiceGender(v) === targetGender);
  return (matched || multiVoices[0]).voiceURI;
}

/**
 * Translates AI-generated Vietnamese emotion directives (from script analysis)
 * into real pitch, rate, and volume nuances for browser speech synthesis.
 */
function deriveEmotionProsody(emotion?: string): {
  pitchDelta: number;
  rateMult: number;
  volume: number;
} {
  if (!emotion) return { pitchDelta: 0, rateMult: 1.0, volume: 1.0 };
  const e = emotion.toLowerCase();

  let pitchDelta = 0;
  let rateMult = 1.0;
  let volume = 1.0;

  if (e.includes("thì thầm") || e.includes("nhỏ nhẹ") || e.includes("khẽ")) {
    pitchDelta -= 0.05;
    rateMult *= 0.9;
    volume = 0.82;
  } else if (
    e.includes("buồn") ||
    e.includes("trầm") ||
    e.includes("lắng") ||
    e.includes("hoài niệm") ||
    e.includes("nuối tiếc") ||
    e.includes("chậm")
  ) {
    pitchDelta -= 0.05;
    rateMult *= 0.92;
  } else if (
    e.includes("vui") ||
    e.includes("tươi") ||
    e.includes("hào hứng") ||
    e.includes("phấn khích") ||
    e.includes("hóm hỉnh")
  ) {
    pitchDelta += 0.06;
    rateMult *= 1.06;
  } else if (
    e.includes("ngạc nhiên") ||
    e.includes("bất ngờ") ||
    e.includes("giật mình") ||
    e.includes("hốt hoảng")
  ) {
    pitchDelta += 0.09;
    rateMult *= 1.08;
  } else if (
    e.includes("giận") ||
    e.includes("dứt khoát") ||
    e.includes("gắt") ||
    e.includes("mạnh mẽ")
  ) {
    pitchDelta -= 0.04;
    rateMult *= 1.05;
  }

  return { pitchDelta, rateMult, volume };
}

interface SpeechStep {
  text: string;
  lang: "vi" | "en";
  pauseAfterMs: number;
}

/**
 * Splits a segment into timed steps preserving real breath pauses (<breath>, <sigh>, etc.)
 * and applying the chosen English handling mode (bilingual vs phonetic vs original).
 */
function buildSpeechSteps(
  rawText: string,
  englishMode: EnglishHandlingMode,
  pronunciationDict: PronunciationEntry[],
  singleVoiceMultilingual = false
): SpeechStep[] {
  const prepared = applyPronunciationProcessing(rawText, englishMode, pronunciationDict);
  const cueParts = prepared.split(/(<(?:breath|sigh|laugh|gasp)>)/gi);

  const steps: SpeechStep[] = [];

  for (const part of cueParts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const cueKey = trimmed.toLowerCase();
    if (cueKey in CUE_PAUSE_MS) {
      if (steps.length > 0) {
        steps[steps.length - 1].pauseAfterMs = Math.max(
          steps[steps.length - 1].pauseAfterMs,
          CUE_PAUSE_MS[cueKey]
        );
      }
      continue;
    }

    if (englishMode === "bilingual" && !singleVoiceMultilingual) {
      const bilingualChunks = splitBilingualChunks(trimmed);
      for (const chunk of bilingualChunks) {
        steps.push({
          text: chunk.text,
          lang: chunk.lang,
          pauseAfterMs: 0,
        });
      }
    } else {
      steps.push({
        text: trimmed,
        lang: "vi",
        pauseAfterMs: 0,
      });
    }
  }

  return steps;
}

export function cancelBrowserSpeech(): void {
  if (!isBrowserTtsSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech cancel edge cases
  }
}

export function pauseBrowserSpeech(): void {
  if (!isBrowserTtsSupported()) return;
  try {
    window.speechSynthesis.pause();
  } catch {
    // Ignore
  }
}

export function resumeBrowserSpeech(): void {
  if (!isBrowserTtsSupported()) return;
  try {
    window.speechSynthesis.resume();
  } catch {
    // Ignore
  }
}

export interface BrowserSpeakOptions {
  text: string;
  character: Character;
  emotion?: string;
  readingPace: ReadingPace;
  playbackRate: number;
  englishMode?: EnglishHandlingMode;
  pronunciationDict?: PronunciationEntry[];
  onStart?: (estimatedDurationSec: number) => void;
  onProgress?: (elapsedSec: number, estimatedDurationSec: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export function speakWithBrowserTts(options: BrowserSpeakOptions): () => void {
  if (!isBrowserTtsSupported()) {
    options.onError?.(
      "Trình duyệt này không hỗ trợ giọng đọc nội bộ (Web Speech API)."
    );
    return () => {};
  }

  const viVoices = getVietnameseVoices();
  const multiVoices = getMultilingualVoices();
  const enVoices = getEnglishVoices();
  const chosenViVoice = pickVietnameseVoiceForCharacter(
    options.character,
    viVoices,
    multiVoices
  );
  const useSingleMultilingual = isMultilingualVoice(chosenViVoice);
  const chosenEnVoice = useSingleMultilingual
    ? chosenViVoice
    : pickToneMatchedEnglishVoice(options.character, chosenViVoice, enVoices);

  const englishMode = options.englishMode || "bilingual";
  const steps = buildSpeechSteps(
    options.text,
    englishMode,
    options.pronunciationDict || [],
    useSingleMultilingual
  );

  if (steps.length === 0) {
    options.onEnd?.();
    return () => {};
  }

  cancelBrowserSpeech();

  const defaultNuance =
    VOICE_PROFILE_NUANCE[options.character.voiceName] || VOICE_PROFILE_NUANCE.Kore;
  const basePitch =
    typeof options.character.browserPitch === "number"
      ? options.character.browserPitch
      : defaultNuance.pitch;
  const baseCharRate =
    typeof options.character.browserRate === "number"
      ? options.character.browserRate
      : defaultNuance.rateFactor;

  const emotionProsody = deriveEmotionProsody(options.emotion);
  const paceMult = PACE_RATE_MULTIPLIER[options.readingPace] || 1.0;

  const effectiveRate = Math.min(
    1.8,
    Math.max(0.65, options.playbackRate * paceMult * baseCharRate * emotionProsody.rateMult)
  );
  const effectivePitch = Math.min(
    1.55,
    Math.max(0.6, basePitch + emotionProsody.pitchDelta)
  );

  const combinedClean = steps.map((s) => s.text).join(" ");
  const extraPauseSec =
    steps.reduce((sum, s) => sum + s.pauseAfterMs, 0) / 1000;
  const estimatedDuration =
    estimateSpeechDurationSeconds(combinedClean, effectiveRate) + extraPauseSec;

  let finished = false;
  let started = false;
  let startedAt = Date.now();
  let progressTimer: number | null = null;
  let pauseTimer: number | null = null;

  const clearTimers = () => {
    if (progressTimer !== null) {
      window.clearInterval(progressTimer);
      progressTimer = null;
    }
    if (pauseTimer !== null) {
      window.clearTimeout(pauseTimer);
      pauseTimer = null;
    }
  };

  const speakStep = (stepIndex: number) => {
    if (finished) return;
    if (stepIndex >= steps.length) {
      finished = true;
      clearTimers();
      options.onProgress?.(estimatedDuration, estimatedDuration);
      options.onEnd?.();
      return;
    }

    const step = steps[stepIndex];
    const utterance = new SpeechSynthesisUtterance(step.text);
    utterance.rate = effectiveRate;
    utterance.pitch = effectivePitch;
    utterance.volume = emotionProsody.volume;

    if (useSingleMultilingual && chosenViVoice) {
      // Single Multilingual neural voice speaks both Vietnamese & English natively without tone shift
      utterance.voice = chosenViVoice;
      utterance.lang = "vi-VN";
    } else if (step.lang === "en" && chosenEnVoice) {
      utterance.voice = chosenEnVoice;
      utterance.lang = chosenEnVoice.lang || "en-US";
      // Subtle pitch, rate, and volume calibration so embedded English blends seamlessly with Vietnamese
      utterance.rate = Math.max(0.7, effectiveRate * 0.96);
      utterance.pitch = Math.min(1.5, Math.max(0.62, effectivePitch * 0.985));
      utterance.volume = Math.max(0.5, emotionProsody.volume * 0.93);
    } else {
      utterance.lang = chosenViVoice?.lang || "vi-VN";
      if (chosenViVoice) {
        utterance.voice = chosenViVoice;
      }
    }

    utterance.onstart = () => {
      if (finished) return;
      if (!started) {
        started = true;
        startedAt = Date.now();
        options.onStart?.(estimatedDuration);
        progressTimer = window.setInterval(() => {
          if (finished) {
            clearTimers();
            return;
          }
          if (window.speechSynthesis.paused) return;
          const elapsed = Math.min(
            estimatedDuration * 0.96,
            (Date.now() - startedAt) / 1000
          );
          options.onProgress?.(elapsed, estimatedDuration);
        }, 200);
      }
    };

    utterance.onend = () => {
      if (finished) return;
      if (step.pauseAfterMs > 0 && stepIndex + 1 < steps.length) {
        const scaledPause = Math.max(
          80,
          Math.round(step.pauseAfterMs / Math.max(0.6, options.playbackRate))
        );
        pauseTimer = window.setTimeout(() => {
          if (!finished) speakStep(stepIndex + 1);
        }, scaledPause);
      } else {
        speakStep(stepIndex + 1);
      }
    };

    utterance.onerror = (event) => {
      if (finished) return;
      if (event.error === "canceled" || event.error === "interrupted") {
        return;
      }
      finished = true;
      clearTimers();
      options.onError?.(
        "Không thể phát giọng đọc trình duyệt lúc này. Hãy thử chuyển lại hoặc tải lại trang."
      );
    };

    window.speechSynthesis.speak(utterance);
  };

  speakStep(0);

  return () => {
    finished = true;
    clearTimers();
    cancelBrowserSpeech();
  };
}
