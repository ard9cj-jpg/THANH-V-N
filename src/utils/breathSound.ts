export type BreathTone = "deep" | "warm" | "light";

export type BuiltinBreakCueId =
  | "inhale-soft"
  | "inhale-deep"
  | "page-turn"
  | "sip-water";

export type ResolvedBreakCueId = BuiltinBreakCueId | "sigh-real" | "custom";

export type BreathPresetId =
  | "auto-mix"
  | BuiltinBreakCueId
  | "sigh-real"
  | "custom"
  | "off";

export interface AutoMixBreakCues {
  breath: boolean;
  pageTurn: boolean;
  sipWater: boolean;
}

export const DEFAULT_AUTO_MIX_CUES: AutoMixBreakCues = {
  breath: true,
  pageTurn: true,
  sipWater: true,
};

export interface BreathPresetOption {
  id: BuiltinBreakCueId;
  label: string;
  shortLabel: string;
  description: string;
  cadenceHint: string;
  assetUrl: string;
  maxDurationSec: number;
  kind: "breath" | "pageTurn" | "sipWater";
}

export const BREATH_PRESET_OPTIONS: BreathPresetOption[] = [
  {
    id: "inhale-soft",
    label: "Hít hơi nhẹ",
    shortLabel: "lấy hơi",
    description: "Hơi lấy êm, ngắn gọn tự nhiên của người kể chuyện",
    cadenceHint: "~1 phút/lần",
    assetUrl: "/assets/breath/inhale-soft.wav",
    maxDurationSec: 1.3,
    kind: "breath",
  },
  {
    id: "inhale-deep",
    label: "Lấy hơi sâu",
    shortLabel: "lấy hơi sâu",
    description: "Hơi lấy trầm ấm, hợp những đoạn chuyển ý lắng đọng",
    cadenceHint: "Đoạn lắng đọng",
    assetUrl: "/assets/breath/inhale-deep.wav",
    maxDurationSec: 1.3,
    kind: "breath",
  },
  {
    id: "page-turn",
    label: "Lật trang sách",
    shortLabel: "lật trang",
    description: "Tiếng giấy sột soạt giòn nhẹ như đang đọc sách giấy",
    cadenceHint: "Mỗi 6–8 đoạn",
    assetUrl: "/assets/breath/page-turn.wav",
    maxDurationSec: 1.6,
    kind: "pageTurn",
  },
  {
    id: "sip-water",
    label: "Uống nước",
    shortLabel: "uống nước",
    description: "Tiếng nhấp ngụm nước nhẹ giữa tập, tạo cảm giác chân thật",
    cadenceHint: "Tối đa 1 lần/tập",
    assetUrl: "/assets/breath/sip-water.wav",
    maxDurationSec: 1.8,
    kind: "sipWater",
  },
];

export const BREATH_LIBRARY_CHANGED_EVENT = "thanh_van_breath_library_changed";

export interface BuiltinBreakOverrideMeta {
  id: BuiltinBreakCueId;
  fileName: string;
  durationSec: number;
  updatedAt: number;
}

export interface BreathPcmOptions {
  pauseMs: number;
  preset?: BreathPresetId;
  tone?: BreathTone;
  seed?: number;
}

const CUSTOM_BREATH_DB = "thanh_van_breath_custom_v1";
const CUSTOM_BREATH_STORE = "samples";
const CUSTOM_BREATH_KEY = "user_breath_pcm";
const CUSTOM_BREATH_META_KEY = "thanh_van_custom_breath_name_v1";
const BREAK_OVERRIDES_META_KEY = "thanh_van_breath_overrides_meta_v1";

interface CachedBreathSample {
  samples: Float32Array;
  sampleRate: number;
}

const sampleCache = new Map<string, CachedBreathSample>();
const inflightLoads = new Map<string, Promise<CachedBreathSample | null>>();

function notifyBreathLibraryChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(BREATH_LIBRARY_CHANGED_EVENT));
}

export function isBuiltinBreakCueId(id: string): id is BuiltinBreakCueId {
  return (
    id === "inhale-soft" ||
    id === "inhale-deep" ||
    id === "page-turn" ||
    id === "sip-water"
  );
}

export function getBreakCueShortLabel(cueId: ResolvedBreakCueId | null): string {
  if (!cueId) return "";
  if (cueId === "custom") return "âm nghỉ riêng";
  if (cueId === "sigh-real") return "thở nhẹ";
  return (
    BREATH_PRESET_OPTIONS.find((o) => o.id === cueId)?.shortLabel || "lấy hơi"
  );
}

export function getBreakCueLabel(cueId: BreathPresetId): string {
  if (cueId === "auto-mix") return "Luân phiên";
  if (cueId === "off") return "Tắt";
  if (cueId === "custom") return getCustomBreathFileName() || "Tệp riêng";
  if (cueId === "sigh-real") return "Thở nhẹ tự nhiên";
  return (
    BREATH_PRESET_OPTIONS.find((o) => o.id === cueId)?.label || "Hít hơi nhẹ"
  );
}

export function getCustomBreathFileName(): string | null {
  try {
    return window.localStorage.getItem(CUSTOM_BREATH_META_KEY);
  } catch {
    return null;
  }
}

export function listBuiltinBreakOverrides(): Record<
  string,
  BuiltinBreakOverrideMeta
> {
  try {
    const raw = window.localStorage.getItem(BREAK_OVERRIDES_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveBuiltinBreakOverridesMeta(
  map: Record<string, BuiltinBreakOverrideMeta>
): void {
  try {
    window.localStorage.setItem(BREAK_OVERRIDES_META_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function openCustomBreathDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(CUSTOM_BREATH_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CUSTOM_BREATH_STORE)) {
        db.createObjectStore(CUSTOM_BREATH_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadBreathKeyFromDb(
  key: string
): Promise<CachedBreathSample | null> {
  try {
    const db = await openCustomBreathDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(CUSTOM_BREATH_STORE, "readonly");
      const req = tx.objectStore(CUSTOM_BREATH_STORE).get(key);
      req.onsuccess = () => {
        const val = req.result as
          | { pcmBuffer?: ArrayBuffer; sampleRate?: number }
          | undefined;
        if (val?.pcmBuffer && val.sampleRate) {
          resolve({
            samples: new Float32Array(val.pcmBuffer),
            sampleRate: val.sampleRate,
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function saveBreathKeyToDb(
  key: string,
  samples: Float32Array,
  sampleRate: number
): Promise<void> {
  const db = await openCustomBreathDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CUSTOM_BREATH_STORE, "readwrite");
    const copy = new Float32Array(samples.length);
    copy.set(samples);
    tx.objectStore(CUSTOM_BREATH_STORE).put(
      { pcmBuffer: copy.buffer, sampleRate },
      key
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteBreathKeyFromDb(key: string): Promise<void> {
  try {
    const db = await openCustomBreathDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(CUSTOM_BREATH_STORE, "readwrite");
      tx.objectStore(CUSTOM_BREATH_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

function parsePcm16WavBuffer(buffer: ArrayBuffer): CachedBreathSample | null {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46
  ) {
    return null;
  }

  let offset = 12;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataStart = 44;
  let dataSize = buffer.byteLength - 44;

  while (offset + 8 <= buffer.byteLength) {
    const id = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt " && offset + 24 <= buffer.byteLength) {
      numChannels = view.getUint16(offset + 10, true) || 1;
      sampleRate = view.getUint32(offset + 12, true) || 24000;
      bitsPerSample = view.getUint16(offset + 22, true) || 16;
    } else if (id === "data") {
      dataStart = offset + 8;
      dataSize = Math.min(size, buffer.byteLength - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  if (bitsPerSample !== 16) return null;
  const frameBytes = numChannels * 2;
  const frameCount = Math.floor(dataSize / frameBytes);
  const samples = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      sum += view.getInt16(dataStart + i * frameBytes + ch * 2, true) / 32768;
    }
    samples[i] = sum / numChannels;
  }
  return { samples, sampleRate };
}

function resampleFloat32(
  input: Float32Array,
  fromRate: number,
  toRate: number,
  pitchFactor = 1.0
): Float32Array {
  const ratio = (fromRate * pitchFactor) / toRate;
  if (Math.abs(ratio - 1.0) < 0.002) return input;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[Math.min(idx, input.length - 1)];
    const s1 = input[Math.min(idx + 1, input.length - 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

async function decodeAndNormalizeBreakFile(
  file: File,
  maxDurationSec = 1.6
): Promise<{ samples: Float32Array; sampleRate: number; durationSec: number }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Trình duyệt không hỗ trợ giải mã tệp âm thanh tùy chỉnh.");
  }

  const ab = await file.arrayBuffer();
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(ab.slice(0));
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

    const targetRate = 24000;
    const resampled = resampleFloat32(mono, decoded.sampleRate, targetRate, 1.0);

    // Trim leading/trailing silence and cap to maxDurationSec
    const thr = 0.006;
    let first = 0;
    while (first < resampled.length && Math.abs(resampled[first]) <= thr) first++;
    let last = resampled.length - 1;
    while (last > first && Math.abs(resampled[last]) <= thr) last--;
    if (first >= last) {
      throw new Error("Tệp âm thanh quá nhỏ hoặc chỉ chứa khoảng lặng.");
    }

    const pad = Math.round(targetRate * 0.03);
    const start = Math.max(0, first - pad);
    const maxSamples = Math.round(targetRate * maxDurationSec);
    const end = Math.min(resampled.length, last + pad, start + maxSamples);
    const trimmed = new Float32Array(end - start);
    trimmed.set(resampled.subarray(start, end));

    // Smooth 25ms fade-in and 60ms fade-out + gentle RMS leveling (~ -21.5 dBFS)
    const fadeIn = Math.min(Math.round(targetRate * 0.025), trimmed.length >> 2);
    const fadeOut = Math.min(Math.round(targetRate * 0.06), trimmed.length >> 1);
    for (let i = 0; i < fadeIn; i++) {
      trimmed[i] *= i / Math.max(1, fadeIn);
    }
    for (let i = 0; i < fadeOut; i++) {
      trimmed[trimmed.length - 1 - i] *= i / Math.max(1, fadeOut);
    }

    let sumSq = 0;
    for (let i = 0; i < trimmed.length; i++) sumSq += trimmed[i] * trimmed[i];
    const rms = Math.sqrt(sumSq / Math.max(1, trimmed.length));
    if (rms > 1e-6) {
      const scale = 0.084 / rms;
      for (let i = 0; i < trimmed.length; i++) {
        trimmed[i] = 0.44 * Math.tanh((trimmed[i] * scale) / 0.44);
      }
    }

    return {
      samples: trimmed,
      sampleRate: targetRate,
      durationSec: Number((trimmed.length / targetRate).toFixed(2)),
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Preloads all enabled built-in break cues so Auto-Mix live playback and
 * synchronous WAV export never miss a cue.
 */
export async function preloadAutoMixBreakCues(
  cues: AutoMixBreakCues = DEFAULT_AUTO_MIX_CUES
): Promise<void> {
  const toLoad: BuiltinBreakCueId[] = [];
  if (cues.breath) {
    toLoad.push("inhale-soft", "inhale-deep");
  }
  if (cues.pageTurn) {
    toLoad.push("page-turn");
  }
  if (cues.sipWater) {
    toLoad.push("sip-water");
  }
  await Promise.all(toLoad.map((id) => ensureBreathPresetLoaded(id)));
}

/**
 * Loads and caches a narrator break audio sample (checking IndexedDB user override
 * first, then falling back to the built-in studio WAV asset).
 */
export async function ensureBreathPresetLoaded(
  preset: BreathPresetId
): Promise<CachedBreathSample | null> {
  if (preset === "off") return null;
  if (preset === "auto-mix") {
    await preloadAutoMixBreakCues(DEFAULT_AUTO_MIX_CUES);
    return sampleCache.get("inhale-soft") || null;
  }

  const existing = sampleCache.get(preset);
  if (existing) return existing;

  const inflight = inflightLoads.get(preset);
  if (inflight) return inflight;

  const loader = (async (): Promise<CachedBreathSample | null> => {
    try {
      if (preset === "custom") {
        const custom = await loadBreathKeyFromDb(CUSTOM_BREATH_KEY);
        if (custom) {
          sampleCache.set("custom", custom);
          return custom;
        }
        return ensureBreathPresetLoaded("inhale-soft");
      }

      // Check local browser override for built-in break cues first
      if (isBuiltinBreakCueId(preset)) {
        const overrides = listBuiltinBreakOverrides();
        if (overrides[preset]) {
          const overrideSample = await loadBreathKeyFromDb(`override:${preset}`);
          if (overrideSample) {
            sampleCache.set(preset, overrideSample);
            return overrideSample;
          }
        }
      }

      const assetUrl =
        preset === "sigh-real"
          ? "/assets/breath/sigh-real.wav"
          : BREATH_PRESET_OPTIONS.find((o) => o.id === preset)?.assetUrl ||
            "/assets/breath/inhale-soft.wav";

      const resp = await fetch(assetUrl);
      if (!resp.ok) return null;
      const ab = await resp.arrayBuffer();
      const parsed = parsePcm16WavBuffer(ab);
      if (parsed) {
        sampleCache.set(preset, parsed);
        return parsed;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightLoads.delete(preset);
    }
  })();

  inflightLoads.set(preset, loader);
  return loader;
}

/**
 * Replaces a built-in narrator break cue (inhale-soft, inhale-deep, page-turn, sip-water)
 * with a user-uploaded audio clip stored locally in IndexedDB.
 */
export async function replaceBuiltinBreakCueFile(
  id: BuiltinBreakCueId,
  file: File
): Promise<BuiltinBreakOverrideMeta> {
  const opt = BREATH_PRESET_OPTIONS.find((o) => o.id === id);
  const { samples, sampleRate, durationSec } = await decodeAndNormalizeBreakFile(
    file,
    opt?.maxDurationSec ?? 1.6
  );
  await saveBreathKeyToDb(`override:${id}`, samples, sampleRate);
  sampleCache.set(id, { samples, sampleRate });

  const meta: BuiltinBreakOverrideMeta = {
    id,
    fileName: file.name,
    durationSec,
    updatedAt: Date.now(),
  };
  const current = listBuiltinBreakOverrides();
  current[id] = meta;
  saveBuiltinBreakOverridesMeta(current);
  notifyBreathLibraryChanged();
  return meta;
}

/**
 * Restores a single overridden built-in narrator break cue back to its studio WAV original.
 */
export async function restoreBuiltinBreakCue(
  id: BuiltinBreakCueId
): Promise<void> {
  await deleteBreathKeyFromDb(`override:${id}`);
  sampleCache.delete(id);
  const current = listBuiltinBreakOverrides();
  if (current[id]) {
    delete current[id];
    saveBuiltinBreakOverridesMeta(current);
  }
  notifyBreathLibraryChanged();
  void ensureBreathPresetLoaded(id);
}

/**
 * Restores all overridden built-in narrator break cues back to studio originals.
 */
export async function restoreAllBuiltinBreakCues(): Promise<void> {
  const current = listBuiltinBreakOverrides();
  const ids = Object.keys(current).filter(isBuiltinBreakCueId);
  for (const id of ids) {
    await deleteBreathKeyFromDb(`override:${id}`);
    sampleCache.delete(id);
  }
  saveBuiltinBreakOverridesMeta({});
  notifyBreathLibraryChanged();
  void preloadAutoMixBreakCues(DEFAULT_AUTO_MIX_CUES);
}

/**
 * Decodes, trims (max 1.5s), RMS-balances, and stores a standalone user-uploaded
 * custom break clip (.mp3, .wav, .ogg, .m4a) locally in IndexedDB.
 */
export async function importCustomBreathAudioFile(
  file: File
): Promise<{ fileName: string; durationSec: number }> {
  const { samples, sampleRate, durationSec } = await decodeAndNormalizeBreakFile(
    file,
    1.5
  );
  await saveBreathKeyToDb(CUSTOM_BREATH_KEY, samples, sampleRate);
  try {
    window.localStorage.setItem(CUSTOM_BREATH_META_KEY, file.name);
  } catch {
    // Ignore storage quota errors
  }
  sampleCache.set("custom", { samples, sampleRate });
  notifyBreathLibraryChanged();
  return { fileName: file.name, durationSec };
}

export function voiceNameToBreathTone(voiceName?: string): BreathTone {
  if (voiceName === "Charon" || voiceName === "Fenrir") return "deep";
  if (voiceName === "Zephyr" || voiceName === "Puck") return "light";
  return "warm";
}

/**
 * Places the selected narrator break sample naturally inside a pause window
 * (calm silence lead-in -> realistic cue -> brief settle).
 */
export function generateBreathPauseFloat32(
  sampleRate: number,
  options: BreathPcmOptions
): Float32Array {
  const rawPreset = options.preset || "inhale-soft";
  const preset: ResolvedBreakCueId | "off" =
    rawPreset === "auto-mix" ? "inhale-soft" : rawPreset;
  const baseSamples = Math.max(
    0,
    Math.round((sampleRate * options.pauseMs) / 1000)
  );
  if (preset === "off" || baseSamples < Math.round(sampleRate * 0.25)) {
    return new Float32Array(baseSamples);
  }

  const cached =
    sampleCache.get(preset) ||
    sampleCache.get("inhale-soft") ||
    sampleCache.get("inhale-deep") ||
    sampleCache.get("page-turn") ||
    sampleCache.get("sip-water");

  if (!cached) {
    void ensureBreathPresetLoaded(preset);
    return new Float32Array(baseSamples);
  }

  // Keep page-turn and sip-water natural without vocal pitch-shifting;
  // gently adapt breath cues to upcoming speaker timbre.
  let pitchFactor = 1.0;
  if (preset === "page-turn" || preset === "sip-water") {
    const subtleSeed = (((options.seed ?? 1) * 19) % 5 - 2) * 0.008; // +/- 1.6%
    pitchFactor = 1.0 + subtleSeed;
  } else {
    const tonePitch =
      options.tone === "deep" ? 0.94 : options.tone === "light" ? 1.07 : 1.0;
    const seedShift = (((options.seed ?? 1) * 37) % 7 - 3) * 0.012; // +/- 3.6%
    pitchFactor = Math.max(0.88, Math.min(1.14, tonePitch + seedShift));
  }

  const resampledClip = resampleFloat32(
    cached.samples,
    cached.sampleRate,
    sampleRate,
    pitchFactor
  );

  const leadSamples = Math.round(sampleRate * 0.13); // 130ms calm beat before cue
  const settleSamples = Math.round(sampleRate * 0.12); // 120ms settle before next sentence
  const minRequired = leadSamples + resampledClip.length + settleSamples;
  const totalSamples = Math.max(baseSamples, minRequired);

  const out = new Float32Array(totalSamples);
  const startOffset =
    preset === "page-turn" || preset === "sip-water"
      ? Math.max(
          leadSamples,
          Math.floor((totalSamples - resampledClip.length) / 2)
        )
      : Math.max(
          leadSamples,
          totalSamples - resampledClip.length - settleSamples
        );
  const copyLen = Math.min(resampledClip.length, totalSamples - startOffset);
  for (let i = 0; i < copyLen; i++) {
    out[startOffset + i] = resampledClip[i];
  }

  return out;
}

function encodeFloat32MonoToWavBlob(
  samples: Float32Array,
  sampleRate: number
): Blob {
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

  return new Blob([buffer], { type: "audio/wav" });
}

// Tiny 15ms silent WAV data URI used to unlock HTMLAudioElement on user click
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

let sharedBreathCtx: AudioContext | null = null;
let sharedBreathAudio: HTMLAudioElement | null = null;
let activeBreathObjectUrl: string | null = null;
let activeBreathSource: AudioBufferSourceNode | null = null;
let activeBreathCleanup: (() => void) | null = null;
let breathPlayToken = 0;

function getSharedBreathAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedBreathCtx || sharedBreathCtx.state === "closed") {
    sharedBreathCtx = new AudioCtx();
  }
  return sharedBreathCtx;
}

function getSharedBreathAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") return null;
  if (!sharedBreathAudio) {
    sharedBreathAudio = new Audio();
    sharedBreathAudio.preload = "auto";
  }
  return sharedBreathAudio;
}

/**
 * Unlocks BOTH HTMLAudioElement and AudioContext synchronously inside a user
 * click gesture (e.g. Play button) so later break cues inside async callbacks
 * are never blocked or auto-suspended by browser autoplay policies.
 */
export function unlockBreathAudioContext(): void {
  const el = getSharedBreathAudioElement();
  if (el && el.paused) {
    try {
      el.muted = true;
      el.src = SILENT_WAV_DATA_URI;
      const p = el.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (el.src === SILENT_WAV_DATA_URI) {
            el.pause();
            el.muted = false;
          }
        }).catch(() => {
          el.muted = false;
        });
      } else {
        el.muted = false;
      }
    } catch {
      el.muted = false;
    }
  }

  const ctx = getSharedBreathAudioContext();
  if (ctx) {
    try {
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 24000);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore
    }
  }
}

export function stopLiveBreathCue(): void {
  breathPlayToken += 1;
  if (activeBreathCleanup) {
    const fn = activeBreathCleanup;
    activeBreathCleanup = null;
    fn();
  }
  if (activeBreathSource) {
    try {
      activeBreathSource.stop();
      activeBreathSource.disconnect();
    } catch {
      // Already stopped
    }
    activeBreathSource = null;
  }
  if (sharedBreathAudio) {
    try {
      sharedBreathAudio.onended = null;
      sharedBreathAudio.onerror = null;
      sharedBreathAudio.pause();
      sharedBreathAudio.currentTime = 0;
    } catch {
      // Ignore
    }
  }
  if (activeBreathObjectUrl) {
    URL.revokeObjectURL(activeBreathObjectUrl);
    activeBreathObjectUrl = null;
  }
}

/**
 * Loads (if needed) and plays the selected narrator break recording via the
 * unlocked HTMLAudioElement (falling back to Web Audio if needed), resolving its
 * Promise cleanly only after the cue finishes.
 */
export function playLiveBreathCueAsync(options: BreathPcmOptions): {
  promise: Promise<void>;
  cancel: () => void;
} {
  stopLiveBreathCue();
  unlockBreathAudioContext();
  const myToken = breathPlayToken;
  const preset = options.preset || "inhale-soft";

  let resolved = false;
  let resolvePromise: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });

  let safetyTimer: number | null = null;
  const finish = () => {
    if (resolved) return;
    resolved = true;
    if (safetyTimer !== null) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (activeBreathCleanup === finish) {
      activeBreathCleanup = null;
    }
    resolvePromise();
  };

  activeBreathCleanup = finish;

  if (preset === "off") {
    safetyTimer = window.setTimeout(
      finish,
      Math.max(200, Math.round(options.pauseMs))
    );
    return {
      promise,
      cancel: () => {
        if (breathPlayToken === myToken) stopLiveBreathCue();
        finish();
      },
    };
  }

  const effectivePreset: ResolvedBreakCueId =
    preset === "auto-mix" ? "inhale-soft" : preset;

  void ensureBreathPresetLoaded(effectivePreset).then(() => {
    if (breathPlayToken !== myToken || resolved) return;

    const sampleRate = 24000;
    const pcm = generateBreathPauseFloat32(sampleRate, {
      ...options,
      preset: effectivePreset,
    });
    const clipDurationMs = Math.max(
      250,
      Math.round((pcm.length / sampleRate) * 1000)
    );
    safetyTimer = window.setTimeout(finish, clipDurationMs + 350);

    const playViaHtmlAudioFallback = () => {
      if (breathPlayToken !== myToken || resolved) return;
      const audioEl = getSharedBreathAudioElement();
      if (!audioEl || pcm.length === 0) {
        window.setTimeout(finish, clipDurationMs);
        return;
      }
      try {
        const wavBlob = encodeFloat32MonoToWavBlob(pcm, sampleRate);
        const url = URL.createObjectURL(wavBlob);
        activeBreathObjectUrl = url;
        audioEl.muted = false;
        audioEl.volume = 1.0;
        audioEl.src = url;
        audioEl.onended = () => finish();
        audioEl.onerror = () => finish();
        const playPromise = audioEl.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => finish());
        }
      } catch {
        window.setTimeout(finish, clipDurationMs);
      }
    };

    const ctx = getSharedBreathAudioContext();
    if (ctx && pcm.length > 0) {
      const startSrc = () => {
        if (breathPlayToken !== myToken || resolved) return;
        try {
          const buffer = ctx.createBuffer(1, pcm.length, sampleRate);
          buffer.getChannelData(0).set(pcm);
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(ctx.destination);
          activeBreathSource = src;
          src.onended = () => {
            if (activeBreathSource === src) activeBreathSource = null;
            finish();
          };
          src.start(0);
        } catch {
          playViaHtmlAudioFallback();
        }
      };
      if (ctx.state === "suspended") {
        ctx
          .resume()
          .then(startSrc)
          .catch(() => playViaHtmlAudioFallback());
      } else {
        startSrc();
      }
    } else {
      playViaHtmlAudioFallback();
    }
  });

  return {
    promise,
    cancel: () => {
      if (breathPlayToken === myToken) {
        stopLiveBreathCue();
      }
      finish();
    },
  };
}

/**
 * Convenience fire-and-forget preview helper (used for manual preview clicks).
 */
export function playLiveBreathCue(options: BreathPcmOptions): () => void {
  return playLiveBreathCueAsync(options).cancel;
}
