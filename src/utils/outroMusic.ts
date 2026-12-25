export type BuiltinOutroId =
  | "outro_piano_warm"
  | "outro_guzheng_ancient"
  | "outro_strings_epic"
  | "outro_horror_chill"
  | "outro_suspense_cliffhanger"
  | "outro_guitar_nostalgic";

export type OutroPresetId = BuiltinOutroId | "custom" | "off";

export interface OutroMusicOption {
  id: BuiltinOutroId;
  label: string;
  shortLabel: string;
  description: string;
  genreHint: string;
  assetUrl: string;
  durationHint: string;
}

export const OUTRO_MUSIC_OPTIONS: OutroMusicOption[] = [
  {
    id: "outro_piano_warm",
    label: "Piano dịu lắng",
    shortLabel: "Piano dịu lắng",
    description: "Giai điệu piano trầm ấm, khép chương nhẹ nhàng và sâu lắng",
    genreHint: "Tâm lý · Đời thường",
    assetUrl: "/assets/outro/outro_piano_warm.wav",
    durationHint: "5.5s",
  },
  {
    id: "outro_guzheng_ancient",
    label: "Đàn tranh cổ phong",
    shortLabel: "Đàn tranh cổ phong",
    description: "Tiếng đàn tranh ngũ cung ngân vang, đậm chất tiên hiệp – cổ trang",
    genreHint: "Cổ trang · Tiên hiệp",
    assetUrl: "/assets/outro/outro_guzheng_ancient.wav",
    durationHint: "6.0s",
  },
  {
    id: "outro_strings_epic",
    label: "Giao hưởng hào hùng",
    shortLabel: "Giao hưởng hào hùng",
    description: "Dàn dây cùng trống lớn dâng trào, kết chương khí thế",
    genreHint: "Hành động · Sử thi",
    assetUrl: "/assets/outro/outro_strings_epic.wav",
    durationHint: "5.8s",
  },
  {
    id: "outro_horror_chill",
    label: "Dư âm kinh dị",
    shortLabel: "Dư âm kinh dị",
    description: "Hợp âm trầm lạnh pha hộp nhạc ma mị, giữ trọn cảm giác rợn gáy",
    genreHint: "Kinh dị · Linh dị",
    assetUrl: "/assets/outro/outro_horror_chill.wav",
    durationHint: "6.1s",
  },
  {
    id: "outro_suspense_cliffhanger",
    label: "Hồi hộp bỏ ngỏ",
    shortLabel: "Hồi hộp bỏ ngỏ",
    description: "Cú trầm dứt khoát và hòa âm treo kịch tính cho đoạn kết gây tò mò",
    genreHint: "Trinh thám · Huyền bí",
    assetUrl: "/assets/outro/outro_suspense_cliffhanger.wav",
    durationHint: "5.3s",
  },
  {
    id: "outro_guitar_nostalgic",
    label: "Guitar mộc hoài niệm",
    shortLabel: "Guitar hoài niệm",
    description: "Tiếng guitar dây nilon mộc mạc, gợi nhớ và gần gũi",
    genreHint: "Thanh xuân · Lãng mạn",
    assetUrl: "/assets/outro/outro_guitar_nostalgic.wav",
    durationHint: "5.5s",
  },
];

export const OUTRO_LIBRARY_CHANGED_EVENT = "thanh_van_outro_library_changed";

export interface BuiltinOutroOverrideMeta {
  id: BuiltinOutroId;
  fileName: string;
  durationSec: number;
  updatedAt: number;
}

const OUTRO_DB_NAME = "thanh_van_outro_music_v1";
const OUTRO_STORE_NAME = "samples";
const CUSTOM_OUTRO_KEY = "user_custom_outro_pcm";
const CUSTOM_OUTRO_NAME_KEY = "thanh_van_custom_outro_name_v1";
const OUTRO_OVERRIDES_META_KEY = "thanh_van_outro_overrides_meta_v1";
const MAX_OUTRO_DURATION_SEC = 12;

interface CachedOutroSample {
  samples: Float32Array;
  sampleRate: number;
}

const sampleCache = new Map<string, CachedOutroSample>();
const inflightLoads = new Map<string, Promise<CachedOutroSample | null>>();

function notifyOutroLibraryChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OUTRO_LIBRARY_CHANGED_EVENT));
}

export function isBuiltinOutroId(id: string): id is BuiltinOutroId {
  return OUTRO_MUSIC_OPTIONS.some((o) => o.id === id);
}

export function getOutroPresetLabel(preset: OutroPresetId): string {
  if (preset === "off") return "Tắt";
  if (preset === "custom") {
    const name = getCustomOutroFileName();
    return name ? name.replace(/\.[^.]+$/, "").slice(0, 18) : "Nhạc riêng";
  }
  return (
    OUTRO_MUSIC_OPTIONS.find((o) => o.id === preset)?.shortLabel ||
    "Piano dịu lắng"
  );
}

export function getCustomOutroFileName(): string | null {
  try {
    return window.localStorage.getItem(CUSTOM_OUTRO_NAME_KEY);
  } catch {
    return null;
  }
}

export function listBuiltinOutroOverrides(): Record<
  string,
  BuiltinOutroOverrideMeta
> {
  try {
    const raw = window.localStorage.getItem(OUTRO_OVERRIDES_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveBuiltinOutroOverridesMeta(
  map: Record<string, BuiltinOutroOverrideMeta>
): void {
  try {
    window.localStorage.setItem(OUTRO_OVERRIDES_META_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function openOutroDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OUTRO_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OUTRO_STORE_NAME)) {
        db.createObjectStore(OUTRO_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadOutroKeyFromDb(
  key: string
): Promise<CachedOutroSample | null> {
  try {
    const db = await openOutroDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(OUTRO_STORE_NAME, "readonly");
      const req = tx.objectStore(OUTRO_STORE_NAME).get(key);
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

async function saveOutroKeyToDb(
  key: string,
  samples: Float32Array,
  sampleRate: number
): Promise<void> {
  const db = await openOutroDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OUTRO_STORE_NAME, "readwrite");
    const copy = new Float32Array(samples.length);
    copy.set(samples);
    tx.objectStore(OUTRO_STORE_NAME).put(
      { pcmBuffer: copy.buffer, sampleRate },
      key
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteOutroKeyFromDb(key: string): Promise<void> {
  try {
    const db = await openOutroDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(OUTRO_STORE_NAME, "readwrite");
      tx.objectStore(OUTRO_STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

function parsePcm16WavBuffer(buffer: ArrayBuffer): CachedOutroSample | null {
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
  toRate: number
): Float32Array {
  const ratio = fromRate / toRate;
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

async function decodeAndNormalizeOutroFile(
  file: File
): Promise<{ samples: Float32Array; sampleRate: number; durationSec: number }> {
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("Tệp nhạc kết vượt quá 12 MB. Vui lòng chọn tệp ngắn gọn hơn.");
  }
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
    const resampled = resampleFloat32(mono, decoded.sampleRate, targetRate);

    // Trim leading silence and cap to MAX_OUTRO_DURATION_SEC
    const thr = 0.004;
    let first = 0;
    while (first < resampled.length && Math.abs(resampled[first]) <= thr) first++;
    let last = resampled.length - 1;
    while (last > first && Math.abs(resampled[last]) <= thr) last--;
    if (first >= last) {
      throw new Error("Tệp nhạc kết quá nhỏ hoặc chỉ chứa khoảng lặng.");
    }

    const pad = Math.round(targetRate * 0.04);
    const start = Math.max(0, first - pad);
    const maxSamples = Math.round(targetRate * MAX_OUTRO_DURATION_SEC);
    const end = Math.min(resampled.length, last + pad, start + maxSamples);
    const trimmed = new Float32Array(end - start);
    trimmed.set(resampled.subarray(start, end));

    // Smooth 30ms fade-in and 260ms musical fade-out
    const fadeIn = Math.min(Math.round(targetRate * 0.03), trimmed.length >> 2);
    const fadeOut = Math.min(Math.round(targetRate * 0.26), trimmed.length >> 1);
    for (let i = 0; i < fadeIn; i++) {
      trimmed[i] *= i / Math.max(1, fadeIn);
    }
    for (let i = 0; i < fadeOut; i++) {
      trimmed[trimmed.length - 1 - i] *= i / Math.max(1, fadeOut);
    }

    // Gentle RMS leveling (~ -19 dBFS) with warm soft-limiter so it blends with voice
    let sumSq = 0;
    for (let i = 0; i < trimmed.length; i++) sumSq += trimmed[i] * trimmed[i];
    const rms = Math.sqrt(sumSq / Math.max(1, trimmed.length));
    if (rms > 1e-6) {
      const scale = 0.112 / rms;
      for (let i = 0; i < trimmed.length; i++) {
        trimmed[i] = 0.78 * Math.tanh((trimmed[i] * scale) / 0.78);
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

export async function ensureOutroLoaded(
  preset: OutroPresetId
): Promise<CachedOutroSample | null> {
  if (preset === "off") return null;

  const existing = sampleCache.get(preset);
  if (existing) return existing;

  const inflight = inflightLoads.get(preset);
  if (inflight) return inflight;

  const loader = (async (): Promise<CachedOutroSample | null> => {
    try {
      if (preset === "custom") {
        const custom = await loadOutroKeyFromDb(CUSTOM_OUTRO_KEY);
        if (custom) {
          sampleCache.set("custom", custom);
          return custom;
        }
        return ensureOutroLoaded("outro_piano_warm");
      }

      if (isBuiltinOutroId(preset)) {
        const overrides = listBuiltinOutroOverrides();
        if (overrides[preset]) {
          const overrideSample = await loadOutroKeyFromDb(`override:${preset}`);
          if (overrideSample) {
            sampleCache.set(preset, overrideSample);
            return overrideSample;
          }
        }
      }

      const opt = OUTRO_MUSIC_OPTIONS.find((o) => o.id === preset);
      const assetUrl = opt?.assetUrl || "/assets/outro/outro_piano_warm.wav";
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

export function getOutroFloat32(
  preset: OutroPresetId,
  targetSampleRate = 24000
): Float32Array | null {
  if (preset === "off") return null;
  const cached = sampleCache.get(preset);
  if (!cached || cached.samples.length === 0) return null;
  if (cached.sampleRate === targetSampleRate) {
    return cached.samples;
  }
  return resampleFloat32(cached.samples, cached.sampleRate, targetSampleRate);
}

export async function replaceBuiltinOutroFile(
  id: BuiltinOutroId,
  file: File
): Promise<BuiltinOutroOverrideMeta> {
  const { samples, sampleRate, durationSec } =
    await decodeAndNormalizeOutroFile(file);
  await saveOutroKeyToDb(`override:${id}`, samples, sampleRate);
  sampleCache.set(id, { samples, sampleRate });

  const meta: BuiltinOutroOverrideMeta = {
    id,
    fileName: file.name,
    durationSec,
    updatedAt: Date.now(),
  };
  const current = listBuiltinOutroOverrides();
  current[id] = meta;
  saveBuiltinOutroOverridesMeta(current);
  notifyOutroLibraryChanged();
  return meta;
}

export async function restoreBuiltinOutro(id: BuiltinOutroId): Promise<void> {
  await deleteOutroKeyFromDb(`override:${id}`);
  sampleCache.delete(id);
  const current = listBuiltinOutroOverrides();
  if (current[id]) {
    delete current[id];
    saveBuiltinOutroOverridesMeta(current);
  }
  notifyOutroLibraryChanged();
  void ensureOutroLoaded(id);
}

export async function restoreAllBuiltinOutros(): Promise<void> {
  const current = listBuiltinOutroOverrides();
  const ids = Object.keys(current).filter(isBuiltinOutroId);
  for (const id of ids) {
    await deleteOutroKeyFromDb(`override:${id}`);
    sampleCache.delete(id);
  }
  saveBuiltinOutroOverridesMeta({});
  notifyOutroLibraryChanged();
}

export async function importCustomOutroFile(
  file: File
): Promise<{ fileName: string; durationSec: number }> {
  const { samples, sampleRate, durationSec } =
    await decodeAndNormalizeOutroFile(file);
  await saveOutroKeyToDb(CUSTOM_OUTRO_KEY, samples, sampleRate);
  try {
    window.localStorage.setItem(CUSTOM_OUTRO_NAME_KEY, file.name);
  } catch {
    // Ignore storage quota errors
  }
  sampleCache.set("custom", { samples, sampleRate });
  notifyOutroLibraryChanged();
  return { fileName: file.name, durationSec };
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

const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

let sharedOutroCtx: AudioContext | null = null;
let sharedOutroAudio: HTMLAudioElement | null = null;
let activeOutroObjectUrl: string | null = null;
let activeOutroSource: AudioBufferSourceNode | null = null;
let activeOutroCleanup: (() => void) | null = null;
let outroPlayToken = 0;

function getSharedOutroAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedOutroCtx || sharedOutroCtx.state === "closed") {
    sharedOutroCtx = new AudioCtx();
  }
  return sharedOutroCtx;
}

function getSharedOutroAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") return null;
  if (!sharedOutroAudio) {
    sharedOutroAudio = new Audio();
    sharedOutroAudio.preload = "auto";
  }
  return sharedOutroAudio;
}

export function unlockOutroAudioContext(): void {
  const el = getSharedOutroAudioElement();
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

  const ctx = getSharedOutroAudioContext();
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
}

export function stopLiveOutro(): void {
  outroPlayToken += 1;
  if (activeOutroCleanup) {
    const fn = activeOutroCleanup;
    activeOutroCleanup = null;
    fn();
  }
  if (activeOutroSource) {
    try {
      activeOutroSource.stop();
      activeOutroSource.disconnect();
    } catch {
      // Already stopped
    }
    activeOutroSource = null;
  }
  if (sharedOutroAudio) {
    try {
      sharedOutroAudio.onended = null;
      sharedOutroAudio.onerror = null;
      sharedOutroAudio.pause();
      sharedOutroAudio.currentTime = 0;
    } catch {
      // Ignore
    }
  }
  if (activeOutroObjectUrl) {
    URL.revokeObjectURL(activeOutroObjectUrl);
    activeOutroObjectUrl = null;
  }
}

export function playLiveOutroAsync(preset: OutroPresetId): {
  promise: Promise<void>;
  cancel: () => void;
} {
  stopLiveOutro();
  unlockOutroAudioContext();
  const myToken = outroPlayToken;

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
    if (activeOutroCleanup === finish) {
      activeOutroCleanup = null;
    }
    resolvePromise();
  };

  activeOutroCleanup = finish;

  if (preset === "off") {
    finish();
    return { promise, cancel: () => {} };
  }

  void ensureOutroLoaded(preset).then((loaded) => {
    if (outroPlayToken !== myToken || resolved) return;
    if (!loaded || loaded.samples.length === 0) {
      finish();
      return;
    }

    const { samples, sampleRate } = loaded;
    const clipDurationMs = Math.max(
      400,
      Math.round((samples.length / sampleRate) * 1000)
    );
    safetyTimer = window.setTimeout(finish, clipDurationMs + 500);

    const playViaHtmlAudioFallback = () => {
      if (outroPlayToken !== myToken || resolved) return;
      const audioEl = getSharedOutroAudioElement();
      if (!audioEl) {
        finish();
        return;
      }
      try {
        const wavBlob = encodeFloat32MonoToWavBlob(samples, sampleRate);
        const url = URL.createObjectURL(wavBlob);
        activeOutroObjectUrl = url;
        audioEl.muted = false;
        audioEl.volume = 0.92;
        audioEl.src = url;
        audioEl.onended = () => finish();
        audioEl.onerror = () => finish();
        const playPromise = audioEl.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => finish());
        }
      } catch {
        finish();
      }
    };

    const ctx = getSharedOutroAudioContext();
    if (ctx) {
      const startSrc = () => {
        if (outroPlayToken !== myToken || resolved) return;
        try {
          const buffer = ctx.createBuffer(1, samples.length, sampleRate);
          buffer.getChannelData(0).set(samples);
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          gain.gain.value = 0.92;
          src.buffer = buffer;
          src.connect(gain);
          gain.connect(ctx.destination);
          activeOutroSource = src;
          src.onended = () => {
            if (activeOutroSource === src) activeOutroSource = null;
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
      if (outroPlayToken === myToken) {
        stopLiveOutro();
      }
      finish();
    },
  };
}

export function playLiveOutroPreview(
  preset: OutroPresetId,
  options?: { onEnded?: () => void }
): () => void {
  const { promise, cancel } = playLiveOutroAsync(preset);
  if (options?.onEnded) {
    void promise.then(() => {
      options.onEnded?.();
    });
  }
  return cancel;
}
