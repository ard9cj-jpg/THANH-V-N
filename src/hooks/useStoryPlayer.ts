import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Character,
  Episode,
  ScriptSegment,
  SegmentSfx,
  Story,
  TtsCharacterTier,
  TtsModelId,
  VoiceEngineMode,
  getTtsModelOption,
  resolveCharacterTtsTier,
  resolveEffectiveTtsModel,
} from "../types";
import {
  AccountSuspendedError,
  AuthRequiredError,
  InsufficientCreditsError,
  previewVoiceApi,
  QuotaExceededError,
  synthesizeCharacterBatchApi,
  synthesizeFreeAudioApi,
  synthesizeMultiSpeakerBatchApi,
  synthesizeSegmentApi,
} from "../utils/api";
import {
  cancelBrowserSpeech,
  isBrowserTtsSupported,
  pauseBrowserSpeech,
  resumeBrowserSpeech,
  speakWithBrowserTts,
} from "../utils/browserTts";
import {
  deleteCachedAudioKeys,
  getCachedAudio,
  getCachedKeysSet,
  setCachedAudio,
} from "../utils/storage";
import {
  CharacterTtsTake,
  findUnifiedTakeContainingSegment,
  getLegacySegmentCacheKey,
  getLockedSegmentCacheKey,
  getVoicePreviewCacheKey,
  planCharacterTakesForEpisode,
  planUnifiedTtsTakesForEpisode,
} from "../utils/ttsBatching";
import { splitCharacterBatchWav } from "../utils/wavSplitter";
import {
  applyPronunciationProcessing,
  splitBilingualChunks,
} from "../utils/englishProcessor";
import {
  base64ToArrayBuffer,
  decodeAudioBufferToMono24k,
  getWavDurationSeconds,
  stitchMixedAudioToWav,
} from "../utils/wavStitcher";
import {
  encodeFloat32ToWavArrayBuffer,
  getEffectiveRadioWrap,
  getProjectNarrator,
  getRadioWrapCacheKey,
  mixIntroFloat32,
  mixOutroFloat32,
  resolveIntroMusicPreset,
} from "../utils/radioWrap";
import { computeNaturalPauseSchedule } from "../utils/pacing";
import {
  AutoMixBreakCues,
  BREATH_LIBRARY_CHANGED_EVENT,
  BreathPresetId,
  BreathTone,
  DEFAULT_AUTO_MIX_CUES,
  ensureBreathPresetLoaded,
  getCustomBreathFileName,
  importCustomBreathAudioFile,
  playLiveBreathCue,
  playLiveBreathCueAsync,
  preloadAutoMixBreakCues,
  stopLiveBreathCue,
  unlockBreathAudioContext,
  voiceNameToBreathTone,
} from "../utils/breathSound";
import {
  ensureSfxLoaded,
  playEndSegmentSfxAsync,
  startLiveSegmentSfx,
  stopActiveSegmentSfx,
  unlockSfxAudioContext,
} from "../utils/sfxEngine";
import {
  OUTRO_LIBRARY_CHANGED_EVENT,
  OutroPresetId,
  ensureOutroLoaded,
  getCustomOutroFileName,
  getOutroFloat32,
  importCustomOutroFile,
  isBuiltinOutroId,
  playLiveOutroAsync,
  playLiveOutroPreview,
  stopLiveOutro,
  unlockOutroAudioContext,
} from "../utils/outroMusic";

export type PlaybackPhase = "idle" | "intro" | "story" | "outro";

export interface ExportProgress {
  active: boolean;
  current: number;
  total: number;
  percent: number;
  elapsedSeconds: number;
  remainingSeconds: number | null;
  stageLabel: string;
}

export interface BatchGenProgress {
  active: boolean;
  currentTake: number;
  totalTakes: number;
  completedSegments: number;
  totalSegments: number;
  currentCharacterName: string;
  currentTakeSegmentCount: number;
  percent: number;
}

export interface ReadyAudioDownload {
  url: string;
  filename: string;
  sizeLabel: string;
  usedFallback: boolean;
}

const INITIAL_EXPORT_PROGRESS: ExportProgress = {
  active: false,
  current: 0,
  total: 0,
  percent: 0,
  elapsedSeconds: 0,
  remainingSeconds: null,
  stageLabel: "",
};

const INITIAL_BATCH_GEN_PROGRESS: BatchGenProgress = {
  active: false,
  currentTake: 0,
  totalTakes: 0,
  completedSegments: 0,
  totalSegments: 0,
  currentCharacterName: "",
  currentTakeSegmentCount: 0,
  percent: 0,
};

const VOICE_MODE_STORAGE_KEY = "thanh_van_voice_mode_v1";
const BREATH_SFX_STORAGE_KEY = "thanh_van_breath_sfx_v1";
const BREATH_PRESET_STORAGE_KEY = "thanh_van_breath_preset_v2";
const LEGACY_BREATH_PRESET_KEY = "thanh_van_breath_preset_v1";
const AUTO_MIX_CUES_STORAGE_KEY = "thanh_van_auto_mix_cues_v1";
const SFX_ENABLED_STORAGE_KEY = "thanh_van_sfx_enabled_v1";
const OUTRO_PRESET_STORAGE_KEY = "thanh_van_outro_preset_v1";

function loadInitialOutroPreset(): OutroPresetId {
  try {
    const saved = window.localStorage.getItem(OUTRO_PRESET_STORAGE_KEY);
    if (saved === "off" || saved === "custom" || (saved && isBuiltinOutroId(saved))) {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return "outro_piano_warm";
}

function loadInitialVoiceMode(): VoiceEngineMode {
  try {
    const saved = window.localStorage.getItem(VOICE_MODE_STORAGE_KEY);
    if (saved === "browser" || saved === "ai") return saved;
  } catch {
    // Ignore storage access errors
  }
  return "ai";
}

function loadInitialBreathPreset(): BreathPresetId {
  try {
    const savedV2 = window.localStorage.getItem(BREATH_PRESET_STORAGE_KEY);
    if (
      savedV2 === "auto-mix" ||
      savedV2 === "inhale-soft" ||
      savedV2 === "inhale-deep" ||
      savedV2 === "page-turn" ||
      savedV2 === "sip-water" ||
      savedV2 === "custom" ||
      savedV2 === "off"
    ) {
      return savedV2;
    }
    const legacyV1 = window.localStorage.getItem(LEGACY_BREATH_PRESET_KEY);
    if (legacyV1 === "off") return "off";
    if (legacyV1 === "custom") return "custom";
    const legacy = window.localStorage.getItem(BREATH_SFX_STORAGE_KEY);
    if (legacy === "0") return "off";
  } catch {
    // Ignore
  }
  return "auto-mix";
}

function loadInitialAutoMixCues(): AutoMixBreakCues {
  try {
    const raw = window.localStorage.getItem(AUTO_MIX_CUES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          breath: parsed.breath !== false,
          pageTurn: parsed.pageTurn !== false,
          sipWater: parsed.sipWater !== false,
        };
      }
    }
  } catch {
    // Ignore
  }
  return { ...DEFAULT_AUTO_MIX_CUES };
}

function loadInitialSfxEnabled(): boolean {
  try {
    const saved = window.localStorage.getItem(SFX_ENABLED_STORAGE_KEY);
    if (saved === "0") return false;
  } catch {
    // Ignore
  }
  return true;
}

export function useStoryPlayer(
  story: Story | null,
  activeEpisode: Episode | null,
  onPinCharacterModel?: (characterId: string, modelId: TtsModelId) => void
) {
  const [voiceMode, setVoiceModeState] = useState<VoiceEngineMode>(loadInitialVoiceMode);
  const [breathPreset, setBreathPresetState] = useState<BreathPresetId>(
    loadInitialBreathPreset
  );
  const [autoMixCues, setAutoMixCuesState] = useState<AutoMixBreakCues>(
    loadInitialAutoMixCues
  );
  const [sfxEnabled, setSfxEnabledState] = useState<boolean>(loadInitialSfxEnabled);
  const [outroPreset, setOutroPresetState] = useState<OutroPresetId>(
    loadInitialOutroPreset
  );
  const [customBreathName, setCustomBreathName] = useState<string | null>(() =>
    getCustomBreathFileName()
  );
  const [customOutroName, setCustomOutroName] = useState<string | null>(() =>
    getCustomOutroFileName()
  );
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackPhase, setPlaybackPhase] = useState<PlaybackPhase>("idle");
  const [loadingSegmentId, setLoadingSegmentId] = useState<string | null>(null);
  const [loadingNote, setLoadingNote] = useState<string | null>(null);
  const [cachedSegmentIds, setCachedSegmentIds] = useState<Set<string>>(new Set());
  const [uncachedBatchCount, setUncachedBatchCount] = useState<number>(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<ExportProgress>(
    INITIAL_EXPORT_PROGRESS
  );
  const [batchGenProgress, setBatchGenProgress] = useState<BatchGenProgress>(
    INITIAL_BATCH_GEN_PROGRESS
  );
  const [readyDownload, setReadyDownload] = useState<ReadyAudioDownload | null>(null);
  const [previewingCharId, setPreviewingCharId] = useState<string | null>(null);
  const [syncingCharId, setSyncingCharId] = useState<string | null>(null);
  const onPinCharacterModelRef = useRef(onPinCharacterModel);
  onPinCharacterModelRef.current = onPinCharacterModel;
  const readyDownloadUrlRef = useRef<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const analyserCtxRef = useRef<AudioContext | null>(null);
  const analyserNodeRef = useRef<AnalyserNode | null>(null);
  const connectedAudioElRef = useRef<HTMLAudioElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const browserCancelRef = useRef<(() => void) | null>(null);
  const previewBrowserCancelRef = useRef<(() => void) | null>(null);
  const isBrowserPausedRef = useRef<boolean>(false);
  const currentObjectUrlRef = useRef<string | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);
  const sessionRef = useRef<number>(0);
  const pauseTimeoutRef = useRef<number | null>(null);
  const inFlightTakesRef = useRef<Map<string, Promise<Map<string, ArrayBuffer>>>>(
    new Map()
  );
  const exportAbortRef = useRef<boolean>(false);
  const batchGenAbortRef = useRef<AbortController | null>(null);
  const exportMetaRef = useRef<{
    startedAt: number;
    estimatedEndAt: number;
  } | null>(null);

  const storyRef = useRef<Story | null>(story);
  const episodeRef = useRef<Episode | null>(activeEpisode);
  const playbackRateRef = useRef<number>(playbackRate);
  const voiceModeRef = useRef<VoiceEngineMode>(voiceMode);
  const breathPresetRef = useRef<BreathPresetId>(breathPreset);
  const autoMixCuesRef = useRef<AutoMixBreakCues>(autoMixCues);
  const sfxEnabledRef = useRef<boolean>(sfxEnabled);
  const outroPresetRef = useRef<OutroPresetId>(outroPreset);

  storyRef.current = story;
  episodeRef.current = activeEpisode;
  playbackRateRef.current = playbackRate;
  voiceModeRef.current = voiceMode;
  breathPresetRef.current = breathPreset;
  autoMixCuesRef.current = autoMixCues;
  sfxEnabledRef.current = sfxEnabled;
  outroPresetRef.current = outroPreset;

  // Preload active narrator break samples so playback & WAV export are always ready
  useEffect(() => {
    if (breathPreset === "auto-mix") {
      void preloadAutoMixBreakCues(autoMixCues);
    } else if (breathPreset !== "off") {
      void ensureBreathPresetLoaded(breathPreset);
    }
  }, [breathPreset, autoMixCues]);

  // Preload active chapter-ending outro music so chapter end triggers smoothly
  useEffect(() => {
    if (outroPreset !== "off") {
      void ensureOutroLoaded(outroPreset);
    }
  }, [outroPreset]);

  useEffect(() => {
    const onBreathChanged = () => {
      setCustomBreathName(getCustomBreathFileName());
    };
    const onOutroChanged = () => {
      setCustomOutroName(getCustomOutroFileName());
    };
    window.addEventListener(BREATH_LIBRARY_CHANGED_EVENT, onBreathChanged);
    window.addEventListener(OUTRO_LIBRARY_CHANGED_EVENT, onOutroChanged);
    return () => {
      window.removeEventListener(BREATH_LIBRARY_CHANGED_EVENT, onBreathChanged);
      window.removeEventListener(OUTRO_LIBRARY_CHANGED_EVENT, onOutroChanged);
    };
  }, []);

  // Preload all SFX clips used in the active episode so live playback triggers crisply
  useEffect(() => {
    if (!sfxEnabled || !activeEpisode?.segments) return;
    const uniqueSfxIds = new Set<string>();
    for (const seg of activeEpisode.segments) {
      if (seg.sfx?.sfxId) uniqueSfxIds.add(seg.sfx.sfxId);
    }
    uniqueSfxIds.forEach((id) => {
      void ensureSfxLoaded(id as SegmentSfx["sfxId"]);
    });
  }, [sfxEnabled, activeEpisode?.segments]);

  // Planned unified takes across the whole episode (same-character + compatible 2-speaker pairs)
  const episodeCharacterTakes = useMemo(() => {
    const segments = Array.isArray(activeEpisode?.segments)
      ? activeEpisode.segments
      : [];
    if (!story) return [];
    return planUnifiedTtsTakesForEpisode(story, segments);
  }, [story, activeEpisode?.segments]);

  const getCharacterById = useCallback(
    (targetStory: Story, characterId: string): Character => {
      const chars = Array.isArray(targetStory.characters) ? targetStory.characters : [];
      return (
        chars.find((c) => c.id === characterId) ||
        chars[0] || {
          id: "narrator",
          name: "Người kể chuyện",
          role: "narrator",
          voiceName: "Kore",
          toneTag: "Tự nhiên",
          voicePersona: "Giọng kể chuyện tiếng Việt tự nhiên, ấm áp.",
          inkColor: "#1E3A8A",
        }
      );
    },
    []
  );

  // Refresh which segments are already cached in IndexedDB & how many character takes remain
  const refreshCacheStats = useCallback(
    async (targetStory: Story | null, targetEpisode: Episode | null) => {
      const segments = Array.isArray(targetEpisode?.segments)
        ? targetEpisode.segments
        : [];
      if (!targetStory || !targetEpisode || segments.length === 0) {
        setCachedSegmentIds(new Set());
        setUncachedBatchCount(0);
        return;
      }

      const keyEntries = segments.map((seg) => {
        const char = getCharacterById(targetStory, seg.characterId);
        return {
          id: seg.id,
          key: getLockedSegmentCacheKey(targetStory, seg, char),
        };
      });

      const existingKeys = await getCachedKeysSet(keyEntries.map((k) => k.key));
      const readyIds = new Set<string>();
      const uncachedIds = new Set<string>();

      keyEntries.forEach((entry) => {
        if (existingKeys.has(entry.key)) {
          readyIds.add(entry.id);
        } else {
          uncachedIds.add(entry.id);
        }
      });

      const remainingTakes = planUnifiedTtsTakesForEpisode(targetStory, segments, {
        onlySegmentIds: uncachedIds,
      });

      setCachedSegmentIds(readyIds);
      setUncachedBatchCount(remainingTakes.length);
    },
    [getCharacterById]
  );

  useEffect(() => {
    let cancelled = false;
    const segments = Array.isArray(activeEpisode?.segments)
      ? activeEpisode.segments
      : [];
    if (!story || !activeEpisode || segments.length === 0) {
      setCachedSegmentIds(new Set());
      setUncachedBatchCount(0);
      return;
    }

    const keyEntries = segments.map((seg) => {
      const char = getCharacterById(story, seg.characterId);
      return {
        id: seg.id,
        key: getLockedSegmentCacheKey(story, seg, char),
      };
    });

    getCachedKeysSet(keyEntries.map((k) => k.key)).then((existingKeys) => {
      if (cancelled) return;
      const readyIds = new Set<string>();
      const uncachedIds = new Set<string>();

      keyEntries.forEach((entry) => {
        if (existingKeys.has(entry.key)) {
          readyIds.add(entry.id);
        } else {
          uncachedIds.add(entry.id);
        }
      });

      const remainingTakes = planUnifiedTtsTakesForEpisode(story, segments, {
        onlySegmentIds: uncachedIds,
      });

      setCachedSegmentIds(readyIds);
      setUncachedBatchCount(remainingTakes.length);
    });

    return () => {
      cancelled = true;
    };
  }, [story, activeEpisode, getCharacterById]);

  // Smooth countdown ticker while WAV export is active
  useEffect(() => {
    if (!exportProgress.active) return;
    const interval = window.setInterval(() => {
      const meta = exportMetaRef.current;
      if (!meta) return;
      const now = Date.now();
      const elapsedSeconds = Math.max(0, Math.floor((now - meta.startedAt) / 1000));
      const remainingSeconds = Math.max(
        0,
        Math.ceil((meta.estimatedEndAt - now) / 1000)
      );
      setExportProgress((prev) =>
        prev.active ? { ...prev, elapsedSeconds, remainingSeconds } : prev
      );
    }, 500);

    return () => window.clearInterval(interval);
  }, [exportProgress.active]);

  const stopAudioInternal = useCallback(() => {
    sessionRef.current += 1;
    if (pauseTimeoutRef.current !== null) {
      window.clearTimeout(pauseTimeoutRef.current);
      pauseTimeoutRef.current = null;
    }
    stopLiveBreathCue();
    stopLiveOutro();
    stopActiveSegmentSfx();
    if (browserCancelRef.current) {
      browserCancelRef.current();
      browserCancelRef.current = null;
    }
    cancelBrowserSpeech();
    isBrowserPausedRef.current = false;

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.ontimeupdate = null;
      audioRef.current.onloadedmetadata = null;
      audioRef.current.src = "";
    }
    if (currentObjectUrlRef.current) {
      URL.revokeObjectURL(currentObjectUrlRef.current);
      currentObjectUrlRef.current = null;
    }
    setIsPlaying(false);
    setPlaybackPhase("idle");
    setLoadingSegmentId(null);
    setLoadingNote(null);
  }, []);

  // Safely attaches a Web Audio AnalyserNode to the shared HTMLAudioElement once
  // so the dark minimalist waveform theater mode visualizes real audio energy.
  const ensureAudioAnalyserConnected = useCallback((el: HTMLAudioElement) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!analyserCtxRef.current || analyserCtxRef.current.state === "closed") {
        analyserCtxRef.current = new AudioCtx();
        analyserNodeRef.current = null;
        connectedAudioElRef.current = null;
      }
      const ctx = analyserCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      if (connectedAudioElRef.current === el && analyserNodeRef.current) {
        return;
      }
      const src = ctx.createMediaElementSource(el);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      src.connect(analyser);
      analyser.connect(ctx.destination);
      connectedAudioElRef.current = el;
      analyserNodeRef.current = analyser;
    } catch {
      // Fallback gracefully if MediaElementAudioSourceNode is already attached
    }
  }, []);

  const readAudioEnergy = useCallback((): number => {
    const analyser = analyserNodeRef.current;
    if (!analyser || !audioRef.current || audioRef.current.paused) {
      return 0;
    }
    const buf = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(buf);
    let sum = 0;
    // Focus on human speech & piano warmth bins (lower-mid spectrum)
    const count = Math.min(buf.length, 48);
    for (let i = 1; i < count; i++) {
      sum += buf[i];
    }
    return Math.min(1, sum / Math.max(1, (count - 1) * 145));
  }, []);

  // Fetches or synthesizes a narrator speech clip for intro/outro and caches it in IndexedDB
  const synthesizeOrGetRadioWrapSpeech = useCallback(
    async (
      kind: "intro" | "outro",
      targetStory: Story,
      rawText: string,
      signal?: AbortSignal
    ): Promise<ArrayBuffer> => {
      const cleaned = rawText.trim();
      const narrator = getProjectNarrator(targetStory);
      const cacheKey = getRadioWrapCacheKey(kind, targetStory, narrator, cleaned);
      const cached = await getCachedAudio(cacheKey);
      if (cached && cached.byteLength > 60) {
        return cached;
      }

      const mode = targetStory.englishMode || "bilingual";
      const dict = targetStory.pronunciationDict || [];
      const prepared = applyPronunciationProcessing(cleaned, mode, dict);
      const totalCharSegments = (targetStory.episodes || []).reduce(
        (sum, ep) =>
          sum + (ep.segments || []).filter((s) => s.characterId === narrator.id).length,
        0
      );
      const characterTier = resolveCharacterTtsTier(narrator, totalCharSegments);
      const effectiveModel = resolveEffectiveTtsModel(narrator, totalCharSegments);
      const hasLock = Boolean(
        (narrator.ttsModel && narrator.ttsModel !== "auto") ||
          narrator.lockedTtsModel
      );
      const emotion =
        kind === "intro"
          ? "Ấm áp, thủ thỉ như người dẫn radio đêm khuya"
          : "Dịu lắng, chân thành, chúc ngủ ngon";

      const res = await synthesizeSegmentApi(
        {
          text: prepared,
          voiceName: narrator.voiceName,
          regionalAccent: narrator.regionalAccent,
          characterName: narrator.name,
          characterRole: "narrator",
          voicePersona: narrator.voicePersona,
          emotion,
          readingPace: "slow",
          englishMode: mode,
          ttsModel: effectiveModel,
          characterTier,
          strictModelLock: hasLock,
        },
        signal
      );

      if (
        res.modelUsed &&
        (!narrator.ttsModel || narrator.ttsModel === "auto") &&
        narrator.lockedTtsModel !== res.modelUsed
      ) {
        onPinCharacterModelRef.current?.(narrator.id, res.modelUsed as TtsModelId);
      }

      const wavBuf = base64ToArrayBuffer(res.audioBase64);
      await setCachedAudio(cacheKey, wavBuf);
      return wavBuf;
    },
    []
  );

  const setVoiceMode = useCallback(
    (nextMode: VoiceEngineMode) => {
      if (nextMode === voiceModeRef.current) return;
      stopAudioInternal();
      setVoiceModeState(nextMode);
      voiceModeRef.current = nextMode;
      setErrorMessage(null);
      if (nextMode === "ai") {
        setInfoNotice(null);
      }
      try {
        window.localStorage.setItem(VOICE_MODE_STORAGE_KEY, nextMode);
      } catch {
        // Ignore storage errors
      }
    },
    [stopAudioInternal]
  );

  const setBreathPreset = useCallback(
    (nextPreset: BreathPresetId, preview = true) => {
      setBreathPresetState(nextPreset);
      breathPresetRef.current = nextPreset;
      try {
        window.localStorage.setItem(BREATH_PRESET_STORAGE_KEY, nextPreset);
      } catch {
        // Ignore storage errors
      }
      if (nextPreset === "off") {
        stopLiveBreathCue();
      } else if (nextPreset === "auto-mix") {
        void preloadAutoMixBreakCues(autoMixCuesRef.current);
      } else {
        void ensureBreathPresetLoaded(nextPreset);
        if (preview) {
          playLiveBreathCue({
            pauseMs: nextPreset === "sip-water" ? 900 : 700,
            preset: nextPreset,
            tone: "warm",
            seed: Date.now(),
          });
        }
      }
    },
    []
  );

  const toggleAutoMixCue = useCallback((key: keyof AutoMixBreakCues) => {
    setAutoMixCuesState((prev) => {
      const next: AutoMixBreakCues = { ...prev, [key]: !prev[key] };
      autoMixCuesRef.current = next;
      try {
        window.localStorage.setItem(
          AUTO_MIX_CUES_STORAGE_KEY,
          JSON.stringify(next)
        );
      } catch {
        // Ignore storage errors
      }
      if (next[key]) {
        // Ensure auto-mix is active when turning a cue on
        if (breathPresetRef.current !== "auto-mix") {
          setBreathPresetState("auto-mix");
          breathPresetRef.current = "auto-mix";
          try {
            window.localStorage.setItem(BREATH_PRESET_STORAGE_KEY, "auto-mix");
          } catch {
            // Ignore
          }
        }
        void preloadAutoMixBreakCues(next);
      }
      return next;
    });
  }, []);

  const setSfxEnabled = useCallback((enabled: boolean) => {
    setSfxEnabledState(enabled);
    sfxEnabledRef.current = enabled;
    try {
      window.localStorage.setItem(SFX_ENABLED_STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // Ignore
    }
    if (!enabled) {
      stopActiveSegmentSfx();
    }
  }, []);

  const uploadCustomBreathFile = useCallback(async (file: File) => {
    try {
      const { fileName } = await importCustomBreathAudioFile(file);
      setCustomBreathName(fileName);
      setBreathPresetState("custom");
      breathPresetRef.current = "custom";
      try {
        window.localStorage.setItem(BREATH_PRESET_STORAGE_KEY, "custom");
      } catch {
        // Ignore
      }
      playLiveBreathCue({
        pauseMs: 750,
        preset: "custom",
        tone: "warm",
        seed: Date.now(),
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Không thể đọc tệp âm thanh lấy hơi này. Vui lòng thử tệp .mp3 hoặc .wav ngắn."
      );
    }
  }, []);

  const setOutroPreset = useCallback(
    (nextPreset: OutroPresetId, preview = true) => {
      setOutroPresetState(nextPreset);
      outroPresetRef.current = nextPreset;
      try {
        window.localStorage.setItem(OUTRO_PRESET_STORAGE_KEY, nextPreset);
      } catch {
        // Ignore storage errors
      }
      if (nextPreset === "off") {
        stopLiveOutro();
      } else {
        void ensureOutroLoaded(nextPreset);
        if (preview) {
          playLiveOutroPreview(nextPreset);
        }
      }
    },
    []
  );

  const uploadCustomOutroFile = useCallback(async (file: File) => {
    try {
      const { fileName } = await importCustomOutroFile(file);
      setCustomOutroName(fileName);
      setOutroPresetState("custom");
      outroPresetRef.current = "custom";
      try {
        window.localStorage.setItem(OUTRO_PRESET_STORAGE_KEY, "custom");
      } catch {
        // Ignore storage errors
      }
      playLiveOutroPreview("custom");
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Không thể đọc tệp nhạc kết này. Vui lòng thử tệp .mp3 hoặc .wav."
      );
    }
  }, []);

  const clearReadyDownload = useCallback(() => {
    if (readyDownloadUrlRef.current) {
      URL.revokeObjectURL(readyDownloadUrlRef.current);
      readyDownloadUrlRef.current = null;
    }
    setReadyDownload(null);
  }, []);

  const cancelBatchGeneration = useCallback(() => {
    batchGenAbortRef.current?.abort();
    batchGenAbortRef.current = null;
    setBatchGenProgress(INITIAL_BATCH_GEN_PROGRESS);
  }, []);

  // Stop playback when switching story OR switching episode
  const lastScopeKeyRef = useRef<string>(
    `${story?.id ?? ""}::${activeEpisode?.id ?? ""}`
  );
  useEffect(() => {
    const nextScope = `${story?.id ?? ""}::${activeEpisode?.id ?? ""}`;
    if (lastScopeKeyRef.current !== nextScope) {
      lastScopeKeyRef.current = nextScope;
      stopAudioInternal();
      cancelBatchGeneration();
      clearReadyDownload();
      setActiveIndex(0);
      setCurrentTime(0);
      setDuration(0);
      setErrorMessage(null);
    }
  }, [
    story?.id,
    activeEpisode?.id,
    stopAudioInternal,
    cancelBatchGeneration,
    clearReadyDownload,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopAudioInternal();
      batchGenAbortRef.current?.abort();
      if (readyDownloadUrlRef.current) {
        URL.revokeObjectURL(readyDownloadUrlRef.current);
        readyDownloadUrlRef.current = null;
      }
      if (previewBrowserCancelRef.current) {
        previewBrowserCancelRef.current();
      }
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      }
    };
  }, [stopAudioInternal]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  /**
   * Synthesizes a unified take (either multi-line same character OR paired 2-speaker batch
   * in ONE Gemini TTS call), splits the returned WAV along acoustic silence valleys back into
   * individual polished segment WAVs, and caches every segment in IndexedDB.
   */
  const synthesizeCharacterTake = useCallback(
    async (
      targetStory: Story,
      take: CharacterTtsTake,
      signal?: AbortSignal
    ): Promise<Map<string, ArrayBuffer>> => {
      const existingInFlight = inFlightTakesRef.current.get(take.takeId);
      if (existingInFlight) {
        return existingInFlight;
      }

      const mode = targetStory.englishMode || "bilingual";
      const dict = targetStory.pronunciationDict || [];

      const countCharSegmentsInStory = (charId: string) =>
        (targetStory.episodes || []).reduce(
          (sum, ep) =>
            sum + (ep.segments || []).filter((s) => s.characterId === charId).length,
          0
        );

      const maybePinModelForChar = (charObj: Character, modelUsed?: string): Character => {
        if (!modelUsed) return charObj;
        const resolved = modelUsed as TtsModelId;
        const shouldPin =
          (!charObj.ttsModel || charObj.ttsModel === "auto") &&
          charObj.lockedTtsModel !== resolved;
        if (shouldPin) {
          onPinCharacterModelRef.current?.(charObj.id, resolved);
          return { ...charObj, lockedTtsModel: resolved };
        }
        return charObj;
      };

      const synthesizeSingleCharTake = async (
        subTake: CharacterTtsTake
      ): Promise<Map<string, ArrayBuffer>> => {
        const resultMap = new Map<string, ArrayBuffer>();
        const character = getCharacterById(targetStory, subTake.characterId);
        const totalCharSegments = countCharSegmentsInStory(character.id);
        const characterTier: TtsCharacterTier = resolveCharacterTtsTier(
          character,
          totalCharSegments
        );
        const effectiveModel: TtsModelId = resolveEffectiveTtsModel(
          character,
          totalCharSegments
        );
        const hasExplicitOrPinnedModel = Boolean(
          (character.ttsModel && character.ttsModel !== "auto") ||
            character.lockedTtsModel
        );

        // 1. Single-segment take -> direct locked-voice synthesis
        if (subTake.segments.length === 1) {
          const seg = subTake.segments[0];
          const segKey = getLockedSegmentCacheKey(targetStory, seg, character);
          const cached = await getCachedAudio(segKey);
          if (cached) {
            resultMap.set(seg.id, cached);
            return resultMap;
          }

          const processedText = applyPronunciationProcessing(seg.text, mode, dict);
          const res = await synthesizeSegmentApi(
            {
              text: processedText,
              voiceName: character.voiceName,
              regionalAccent: character.regionalAccent,
              characterName: character.name,
              characterRole: character.role,
              voicePersona: character.voicePersona,
              emotion: seg.emotion,
              readingPace: targetStory.readingPace,
              englishMode: mode,
              ttsModel: effectiveModel,
              characterTier,
              strictModelLock: hasExplicitOrPinnedModel,
            },
            signal
          );
          const effectiveChar = maybePinModelForChar(character, res.modelUsed);
          const finalKey = getLockedSegmentCacheKey(targetStory, seg, effectiveChar);
          const buffer = base64ToArrayBuffer(res.audioBase64);
          await setCachedAudio(finalKey, buffer);
          if (finalKey !== segKey) {
            await setCachedAudio(segKey, buffer);
          }
          resultMap.set(seg.id, buffer);
          setCachedSegmentIds((prev) => {
            const next = new Set(prev);
            next.add(seg.id);
            return next;
          });
          return resultMap;
        }

        // 2. Multi-segment same-character take -> ONE unified API call + acoustic silence-valley split
        const processedLines = subTake.segments.map((seg) =>
          applyPronunciationProcessing(seg.text, mode, dict)
        );

        let batchModelUsed: string | undefined;
        try {
          const batchRes = await synthesizeCharacterBatchApi(
            {
              lines: processedLines,
              voiceName: character.voiceName,
              regionalAccent: character.regionalAccent,
              characterName: character.name,
              characterRole: character.role,
              voicePersona: character.voicePersona,
              emotions: subTake.segments.map((s) => s.emotion),
              readingPace: targetStory.readingPace,
              englishMode: mode,
              ttsModel: effectiveModel,
              characterTier,
              strictModelLock: hasExplicitOrPinnedModel,
            },
            signal
          );
          batchModelUsed = batchRes.modelUsed;

          const effectiveChar = maybePinModelForChar(character, batchRes.modelUsed);
          const batchWav = base64ToArrayBuffer(batchRes.audioBase64);
          const splitResult = splitCharacterBatchWav(batchWav, processedLines);

          if (
            splitResult.isReliable &&
            splitResult.slices.length === subTake.segments.length
          ) {
            const newlyReadyIds: string[] = [];
            for (let i = 0; i < subTake.segments.length; i++) {
              const seg = subTake.segments[i];
              const sliceBuf = splitResult.slices[i];
              const segKey = getLockedSegmentCacheKey(targetStory, seg, effectiveChar);
              await setCachedAudio(segKey, sliceBuf);
              resultMap.set(seg.id, sliceBuf);
              newlyReadyIds.push(seg.id);
            }

            setCachedSegmentIds((prev) => {
              const next = new Set(prev);
              newlyReadyIds.forEach((id) => next.add(id));
              return next;
            });
            return resultMap;
          }
        } catch (batchErr) {
          if (
            signal?.aborted ||
            (batchErr instanceof DOMException && batchErr.name === "AbortError") ||
            batchErr instanceof QuotaExceededError ||
            batchErr instanceof InsufficientCreditsError ||
            batchErr instanceof AccountSuspendedError ||
            batchErr instanceof AuthRequiredError
          ) {
            throw batchErr;
          }
        }

        // 3. Safety fallback: if acoustic split was unreliable or batch hit a transient 500/timeout
        const fallbackModel = (batchModelUsed as TtsModelId | undefined) || effectiveModel;
        let currentChar = character;
        let lockPerLine = hasExplicitOrPinnedModel || Boolean(batchModelUsed);
        for (let i = 0; i < subTake.segments.length; i++) {
          if (signal?.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }
          const seg = subTake.segments[i];
          const res = await synthesizeSegmentApi(
            {
              text: processedLines[i],
              voiceName: currentChar.voiceName,
              regionalAccent: currentChar.regionalAccent,
              characterName: currentChar.name,
              characterRole: currentChar.role,
              voicePersona: currentChar.voicePersona,
              emotion: seg.emotion,
              readingPace: targetStory.readingPace,
              englishMode: mode,
              ttsModel: (currentChar.lockedTtsModel as TtsModelId | undefined) || fallbackModel,
              characterTier,
              strictModelLock: lockPerLine,
            },
            signal
          );
          currentChar = maybePinModelForChar(currentChar, res.modelUsed);
          if (res.modelUsed) {
            lockPerLine = true;
          }
          const segKey = getLockedSegmentCacheKey(targetStory, seg, currentChar);
          const buffer = base64ToArrayBuffer(res.audioBase64);
          await setCachedAudio(segKey, buffer);
          resultMap.set(seg.id, buffer);
          setCachedSegmentIds((prev) => {
            const next = new Set(prev);
            next.add(seg.id);
            return next;
          });
        }
        return resultMap;
      };

      const runPromise = (async (): Promise<Map<string, ArrayBuffer>> => {
        // Multi-speaker paired take (2 characters synthesized in ONE API call)
        if (take.kind === "multi_speaker" && take.characterIds.length >= 2) {
          const char1 = getCharacterById(targetStory, take.characterIds[0]);
          const char2 = getCharacterById(targetStory, take.characterIds[1]);
          const processedLines = take.segments.map((seg) =>
            applyPronunciationProcessing(seg.text, mode, dict)
          );

          try {
            const multiRes = await synthesizeMultiSpeakerBatchApi(
              {
                items: take.segments.map((seg, idx) => ({
                  text: processedLines[idx],
                  speakerKey: seg.characterId === char2.id ? "S2" : "S1",
                  emotion: seg.emotion,
                })),
                speakers: [
                  {
                    speakerKey: "S1",
                    voiceName: char1.voiceName,
                    characterName: char1.name,
                    characterRole: char1.role,
                    voicePersona: char1.voicePersona,
                    regionalAccent: char1.regionalAccent,
                  },
                  {
                    speakerKey: "S2",
                    voiceName: char2.voiceName,
                    characterName: char2.name,
                    characterRole: char2.role,
                    voicePersona: char2.voicePersona,
                    regionalAccent: char2.regionalAccent,
                  },
                ],
                readingPace: targetStory.readingPace,
                englishMode: mode,
                ttsModel: take.multiSpeakerModel || "gemini-3.1-flash-tts-preview",
                strictModelLock: Boolean(take.multiSpeakerStrictLock),
              },
              signal
            );

            const effChar1 = maybePinModelForChar(char1, multiRes.modelUsed);
            const effChar2 = maybePinModelForChar(char2, multiRes.modelUsed);
            const batchWav = base64ToArrayBuffer(multiRes.audioBase64);
            const splitResult = splitCharacterBatchWav(batchWav, processedLines);

            if (
              splitResult.isReliable &&
              splitResult.slices.length === take.segments.length
            ) {
              const resultMap = new Map<string, ArrayBuffer>();
              const newlyReadyIds: string[] = [];
              for (let i = 0; i < take.segments.length; i++) {
                const seg = take.segments[i];
                const segChar = seg.characterId === effChar2.id ? effChar2 : effChar1;
                const sliceBuf = splitResult.slices[i];
                const segKey = getLockedSegmentCacheKey(targetStory, seg, segChar);
                await setCachedAudio(segKey, sliceBuf);
                resultMap.set(seg.id, sliceBuf);
                newlyReadyIds.push(seg.id);
              }
              setCachedSegmentIds((prev) => {
                const next = new Set(prev);
                newlyReadyIds.forEach((id) => next.add(id));
                return next;
              });
              return resultMap;
            }
          } catch (multiErr) {
            if (
              signal?.aborted ||
              (multiErr instanceof DOMException && multiErr.name === "AbortError") ||
              multiErr instanceof QuotaExceededError ||
              multiErr instanceof InsufficientCreditsError ||
              multiErr instanceof AccountSuspendedError ||
              multiErr instanceof AuthRequiredError
            ) {
              throw multiErr;
            }
            // Fall back cleanly per character below if multi-speaker batch failed
          }

          // Fallback: split into per-character takes and synthesize each
          const perCharTakes = planCharacterTakesForEpisode(take.segments);
          const merged = new Map<string, ArrayBuffer>();
          for (const sub of perCharTakes) {
            const subMap = await synthesizeSingleCharTake(sub);
            subMap.forEach((buf, id) => merged.set(id, buf));
          }
          return merged;
        }

        return synthesizeSingleCharTake(take);
      })();

      inFlightTakesRef.current.set(take.takeId, runPromise);
      try {
        const res = await runPromise;
        void refreshCacheStats(storyRef.current, episodeRef.current);
        return res;
      } finally {
        inFlightTakesRef.current.delete(take.takeId);
      }
    },
    [getCharacterById, refreshCacheStats]
  );

  /**
   * Explicit pre-render: synthesizes ALL uncached segments of the active episode
   * grouped by character (1 call per character / ~340-word chunk).
   */
  const preSynthesizeEpisodeByCharacter = useCallback(async () => {
    const currentStory = storyRef.current;
    const currentEpisode = episodeRef.current;
    const segments = Array.isArray(currentEpisode?.segments)
      ? currentEpisode.segments
      : [];
    if (!currentStory || !currentEpisode || segments.length === 0) return;

    if (batchGenAbortRef.current) {
      return;
    }

    setErrorMessage(null);
    setInfoNotice(null);

    // Ensure AI mode is active when explicitly pre-generating AI voices
    if (voiceModeRef.current !== "ai") {
      setVoiceModeState("ai");
      voiceModeRef.current = "ai";
      try {
        window.localStorage.setItem(VOICE_MODE_STORAGE_KEY, "ai");
      } catch {
        // Ignore
      }
    }

    // Determine which segments still need synthesis
    const keyEntries = segments.map((seg) => ({
      id: seg.id,
      key: getLockedSegmentCacheKey(
        currentStory,
        seg,
        getCharacterById(currentStory, seg.characterId)
      ),
    }));
    const existingKeys = await getCachedKeysSet(keyEntries.map((k) => k.key));
    const uncachedIds = new Set<string>();
    keyEntries.forEach((entry) => {
      if (!existingKeys.has(entry.key)) uncachedIds.add(entry.id);
    });

    const takes = planUnifiedTtsTakesForEpisode(currentStory, segments, {
      onlySegmentIds: uncachedIds,
    });

    if (takes.length === 0) {
      setInfoNotice(
        `Toàn bộ ${segments.length} đoạn trong tập này đã có sẵn giọng AI đồng nhất.`
      );
      return;
    }

    const controller = new AbortController();
    batchGenAbortRef.current = controller;

    const formatTakeLabel = (t: CharacterTtsTake) =>
      t.characterIds
        .map((id) => getCharacterById(currentStory, id).name)
        .join(" + ");

    const totalSegmentsToGen = takes.reduce((s, t) => s + t.segments.length, 0);
    let completedSegs = 0;

    setBatchGenProgress({
      active: true,
      currentTake: 1,
      totalTakes: takes.length,
      completedSegments: 0,
      totalSegments: totalSegmentsToGen,
      currentCharacterName: formatTakeLabel(takes[0]),
      currentTakeSegmentCount: takes[0].segments.length,
      percent: 4,
    });

    try {
      for (let i = 0; i < takes.length; i++) {
        if (controller.signal.aborted) return;
        const take = takes[i];

        setBatchGenProgress({
          active: true,
          currentTake: i + 1,
          totalTakes: takes.length,
          completedSegments: completedSegs,
          totalSegments: totalSegmentsToGen,
          currentCharacterName: formatTakeLabel(take),
          currentTakeSegmentCount: take.segments.length,
          percent: Math.min(
            95,
            Math.max(4, Math.round((completedSegs / Math.max(1, totalSegmentsToGen)) * 100))
          ),
        });

        await synthesizeCharacterTake(currentStory, take, controller.signal);
        completedSegs += take.segments.length;
      }

      if (!controller.signal.aborted) {
        setInfoNotice(
          `Đã tạo đồng loạt xong ${completedSegs} đoạn qua ${takes.length} lượt theo nhân vật. Bạn có thể bấm Nghe hoặc Tải .wav ngay.`
        );
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        if (completedSegs > 0) {
          setInfoNotice(
            `Đã dừng tạo trước — ${completedSegs} đoạn vừa tạo vẫn được lưu sẵn.`
          );
        }
        return;
      }
      if (
        err instanceof QuotaExceededError ||
        err instanceof InsufficientCreditsError ||
        err instanceof AccountSuspendedError
      ) {
        setInfoNotice(
          completedSegs > 0
            ? `${err.message} (${completedSegs} đoạn vừa tạo đã được lưu sẵn — các đoạn còn lại vẫn nghe được bằng Giọng trình duyệt miễn phí.)`
            : err.message
        );
        return;
      }
      if (err instanceof AuthRequiredError) {
        setInfoNotice(err.message);
        return;
      }
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Không thể hoàn tất tạo giọng đồng loạt lúc này. Vui lòng thử lại."
      );
    } finally {
      batchGenAbortRef.current = null;
      setBatchGenProgress(INITIAL_BATCH_GEN_PROGRESS);
      void refreshCacheStats(storyRef.current, episodeRef.current);
    }
  }, [getCharacterById, refreshCacheStats, synthesizeCharacterTake]);

  // Play a single segment via unlimited browser SpeechSynthesis
  const playSegmentWithBrowser = useCallback(
    (
      index: number,
      continueAfter: boolean,
      mySession: number,
      currentStory: Story,
      segments: ScriptSegment[]
    ) => {
      const segment = segments[index];
      if (!segment || sessionRef.current !== mySession) {
        stopAudioInternal();
        return;
      }

      const character = getCharacterById(currentStory, segment.characterId);
      setActiveIndex(index);
      setLoadingSegmentId(null);
      setLoadingNote(null);
      setIsPlaying(true);
      isBrowserPausedRef.current = false;

      const cancelFn = speakWithBrowserTts({
        text: segment.text,
        character,
        emotion: segment.emotion,
        readingPace: currentStory.readingPace,
        playbackRate: playbackRateRef.current,
        englishMode: currentStory.englishMode || "bilingual",
        pronunciationDict: currentStory.pronunciationDict || [],
        onStart: (estSec) => {
          if (sessionRef.current !== mySession) return;
          setDuration(estSec);
          setCurrentTime(0);
          if (sfxEnabledRef.current && segment.sfx) {
            startLiveSegmentSfx(segment.sfx, estSec);
          }
        },
        onProgress: (elapsed, estSec) => {
          if (sessionRef.current !== mySession) return;
          setCurrentTime(elapsed);
          setDuration(estSec);
        },
        onEnd: () => {
          stopActiveSegmentSfx({ keepOneshotTail: true });
          if (sessionRef.current !== mySession) return;

          const proceedAfterSegment = () => {
            if (sessionRef.current !== mySession) return;
            const latestSegments = episodeRef.current?.segments || [];
            const latestStory = storyRef.current;
            if (continueAfter && latestStory && index + 1 < latestSegments.length) {
              const segSchedule = computeNaturalPauseSchedule(
                latestSegments,
                latestStory.readingPace,
                {
                  engineTailOffsetMs: 45,
                  respectManualExtremes: true,
                  sfxEnabled: sfxEnabledRef.current,
                  breathPreset: breathPresetRef.current,
                  autoMixCues: autoMixCuesRef.current,
                }
              );
              const scheduledEntry = segSchedule[index];
              const scheduledCue = scheduledEntry?.breakCue ?? null;
              const isLongBreath = Boolean(scheduledEntry?.isLongBreath);
              const rawScheduled = scheduledEntry?.pauseAfterMs ?? 90;
              const pauseMs = isLongBreath
                ? Math.max(
                    scheduledCue === "sip-water" ? 880 : 660,
                    Math.round(rawScheduled / playbackRateRef.current)
                  )
                : Math.max(45, Math.round(rawScheduled / playbackRateRef.current));

              const advanceToNext = () => {
                if (sessionRef.current !== mySession) return;
                if (voiceModeRef.current === "browser") {
                  playSegmentWithBrowser(
                    index + 1,
                    true,
                    mySession,
                    latestStory,
                    latestSegments
                  );
                } else {
                  playSegmentAtRef.current(index + 1, true);
                }
              };

              if (scheduledCue && breathPresetRef.current !== "off") {
                const nextChar = getCharacterById(
                  latestStory,
                  latestSegments[index + 1].characterId
                );
                const cue = playLiveBreathCueAsync({
                  pauseMs,
                  preset: scheduledCue,
                  tone: voiceNameToBreathTone(nextChar.voiceName),
                  seed: index + 1,
                });
                cue.promise.then(advanceToNext);
              } else {
                pauseTimeoutRef.current = window.setTimeout(advanceToNext, pauseMs);
              }
            } else if (
              continueAfter &&
              index === latestSegments.length - 1
            ) {
              const wrap = getEffectiveRadioWrap(episodeRef.current?.radioWrap);
              const hasSpokenOutro =
                wrap.outroEnabled && wrap.outroText.trim().length > 0;
              if (hasSpokenOutro) {
                playRadioWrapRef.current("outro", { continueToStory: false });
              } else if (outroPresetRef.current !== "off") {
                const activeOutro = outroPresetRef.current;
                setPlaybackPhase("outro");
                pauseTimeoutRef.current = window.setTimeout(() => {
                  if (sessionRef.current !== mySession) return;
                  playLiveOutroAsync(activeOutro).promise.then(() => {
                    if (sessionRef.current === mySession) {
                      setIsPlaying(false);
                      setPlaybackPhase("idle");
                    }
                  });
                }, 320);
              } else {
                setIsPlaying(false);
                setPlaybackPhase("idle");
              }
            } else {
              setIsPlaying(false);
              setPlaybackPhase("idle");
            }
          };

          if (
            sfxEnabledRef.current &&
            segment.sfx &&
            segment.sfx.mode === "oneshot" &&
            segment.sfx.timing === "end"
          ) {
            playEndSegmentSfxAsync(segment.sfx).promise.then(proceedAfterSegment);
          } else {
            proceedAfterSegment();
          }
        },
        onError: (msg) => {
          stopActiveSegmentSfx();
          if (sessionRef.current !== mySession) return;
          setIsPlaying(false);
          setLoadingSegmentId(null);
          setLoadingNote(null);
          setErrorMessage(msg);
        },
      });

      browserCancelRef.current = cancelFn;
    },
    [getCharacterById, stopAudioInternal]
  );

  const playSegmentAtRef = useRef<(index: number, continueAfter?: boolean) => Promise<void>>(
    async () => {}
  );
  const playRadioWrapRef = useRef<
    (
      kind: "intro" | "outro",
      options?: { continueToStory?: boolean }
    ) => Promise<void>
  >(async () => {});

  const playRadioWrapClip = useCallback(
    async (
      kind: "intro" | "outro",
      options?: { continueToStory?: boolean }
    ) => {
      const currentStory = storyRef.current;
      const currentEpisode = episodeRef.current;
      if (!currentStory || !currentEpisode) return;

      const wrap = getEffectiveRadioWrap(currentEpisode.radioWrap);
      const rawText =
        kind === "intro" ? wrap.introText.trim() : wrap.outroText.trim();
      const continueToStory = Boolean(options?.continueToStory && kind === "intro");

      if (!rawText) {
        if (continueToStory) {
          void playSegmentAtRef.current(0, true);
        }
        return;
      }

      stopAudioInternal();
      unlockSfxAudioContext();
      unlockBreathAudioContext();
      unlockOutroAudioContext();
      const mySession = sessionRef.current;

      setErrorMessage(null);
      setCurrentTime(0);
      setDuration(0);
      setIsPlaying(true);
      setPlaybackPhase(kind);
      setLoadingSegmentId(`__radio_${kind}__`);
      setLoadingNote(
        kind === "intro"
          ? "Đang chuẩn bị lời mở đầu & nhạc radio..."
          : "Đang chuẩn bị lời kết tập & nhạc nền..."
      );

      const finishWrap = () => {
        if (sessionRef.current !== mySession) return;
        if (continueToStory) {
          void playSegmentAtRef.current(0, true);
        } else {
          setIsPlaying(false);
          setPlaybackPhase("idle");
        }
      };

      const runBrowserFallbackWrap = () => {
        if (sessionRef.current !== mySession) return;
        setLoadingSegmentId(null);
        setLoadingNote(null);
        const narrator = getProjectNarrator(currentStory);
        const cancelFn = speakWithBrowserTts({
          text: rawText,
          character: narrator,
          emotion:
            kind === "intro"
              ? "Ấm áp, thủ thỉ"
              : "Dịu lắng, chúc ngủ ngon",
          readingPace: "slow",
          playbackRate: playbackRateRef.current,
          englishMode: currentStory.englishMode || "bilingual",
          pronunciationDict: currentStory.pronunciationDict || [],
          onStart: (estSec) => {
            if (sessionRef.current !== mySession) return;
            setDuration(estSec);
            setCurrentTime(0);
          },
          onProgress: (elapsed, estSec) => {
            if (sessionRef.current !== mySession) return;
            setCurrentTime(elapsed);
            setDuration(estSec);
          },
          onEnd: () => {
            if (sessionRef.current !== mySession) return;
            if (kind === "outro" && outroPresetRef.current !== "off") {
              playLiveOutroAsync(outroPresetRef.current).promise.then(finishWrap);
            } else {
              finishWrap();
            }
          },
          onError: (msg) => {
            if (sessionRef.current !== mySession) return;
            setErrorMessage(msg);
            setIsPlaying(false);
            setPlaybackPhase("idle");
          },
        });
        browserCancelRef.current = cancelFn;
      };

      if (voiceModeRef.current === "browser") {
        runBrowserFallbackWrap();
        return;
      }

      try {
        const musicPreset: OutroPresetId =
          kind === "intro"
            ? resolveIntroMusicPreset(wrap, outroPresetRef.current)
            : outroPresetRef.current;

        const [speechWav] = await Promise.all([
          synthesizeOrGetRadioWrapSpeech(kind, currentStory, rawText),
          musicPreset !== "off" ? ensureOutroLoaded(musicPreset) : Promise.resolve(null),
        ]);

        if (sessionRef.current !== mySession) return;

        const speechFloat = await decodeAudioBufferToMono24k(speechWav, 1.0);
        const musicFloat =
          musicPreset !== "off" ? getOutroFloat32(musicPreset, 24000) : null;
        const mixedFloat =
          kind === "intro"
            ? mixIntroFloat32(speechFloat, musicFloat, 24000)
            : mixOutroFloat32(speechFloat, musicFloat, 24000);

        const mixedWav = encodeFloat32ToWavArrayBuffer(mixedFloat, 24000);
        const blob = new Blob([mixedWav], { type: "audio/wav" });
        const objectUrl = URL.createObjectURL(blob);
        if (currentObjectUrlRef.current) {
          URL.revokeObjectURL(currentObjectUrlRef.current);
        }
        currentObjectUrlRef.current = objectUrl;

        const audio = audioRef.current || new Audio();
        audioRef.current = audio;
        ensureAudioAnalyserConnected(audio);
        audio.src = objectUrl;
        audio.playbackRate = playbackRateRef.current;

        audio.onloadedmetadata = () => {
          if (sessionRef.current !== mySession || !Number.isFinite(audio.duration)) return;
          setDuration(audio.duration);
        };
        audio.ontimeupdate = () => {
          if (sessionRef.current !== mySession) return;
          setCurrentTime(audio.currentTime);
        };
        audio.onended = () => {
          if (sessionRef.current !== mySession) return;
          finishWrap();
        };
        audio.onerror = () => {
          if (sessionRef.current !== mySession) return;
          setLoadingSegmentId(null);
          setLoadingNote(null);
          setIsPlaying(false);
          setPlaybackPhase("idle");
          setErrorMessage("Không thể phát bản trộn mở đầu/kết tập lúc này.");
        };

        setLoadingSegmentId(null);
        setLoadingNote(null);
        await audio.play();
      } catch (err) {
        if (sessionRef.current !== mySession) return;
        if (
          (err instanceof QuotaExceededError ||
            err instanceof InsufficientCreditsError ||
            err instanceof AccountSuspendedError) &&
          isBrowserTtsSupported()
        ) {
          setInfoNotice(
            "Hạn mức giọng AI tạm hết — đang đọc lời dẫn bằng giọng trình duyệt miễn phí."
          );
          runBrowserFallbackWrap();
          return;
        }
        setLoadingSegmentId(null);
        setLoadingNote(null);
        if (err instanceof AuthRequiredError) {
          setInfoNotice(err.message);
          setIsPlaying(false);
          setPlaybackPhase("idle");
          return;
        }
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Không thể tạo giọng đọc cho lời dẫn lúc này."
        );
        if (continueToStory) {
          void playSegmentAtRef.current(0, true);
        } else {
          setIsPlaying(false);
          setPlaybackPhase("idle");
        }
      }
    },
    [
      ensureAudioAnalyserConnected,
      stopAudioInternal,
      synthesizeOrGetRadioWrapSpeech,
    ]
  );

  playRadioWrapRef.current = playRadioWrapClip;

  const playSegmentAt = useCallback(
    async (index: number, continueAfter = true) => {
      const currentStory = storyRef.current;
      const currentEpisode = episodeRef.current;
      const segments = Array.isArray(currentEpisode?.segments)
        ? currentEpisode.segments
        : [];
      if (!currentStory || !currentEpisode || index < 0 || index >= segments.length) {
        stopAudioInternal();
        return;
      }

      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        setPreviewingCharId(null);
      }
      if (previewBrowserCancelRef.current) {
        previewBrowserCancelRef.current();
        previewBrowserCancelRef.current = null;
        setPreviewingCharId(null);
      }

      stopAudioInternal();
      // Unlock Web Audio synchronously inside user click so SFX, break cues & chapter outro always play
      unlockSfxAudioContext();
      unlockBreathAudioContext();
      unlockOutroAudioContext();
      const mySession = sessionRef.current;
      const segment = segments[index];

      setActiveIndex(index);
      setErrorMessage(null);
      setCurrentTime(0);
      setDuration(0);
      setIsPlaying(true);
      setPlaybackPhase("story");

      // Direct Browser Voice mode (unlimited, instant)
      if (voiceModeRef.current === "browser") {
        playSegmentWithBrowser(index, continueAfter, mySession, currentStory, segments);
        return;
      }

      // AI Voice mode with per-character full-episode auto-batching & locked voice consistency
      setLoadingSegmentId(segment.id);

      try {
        const char = getCharacterById(currentStory, segment.characterId);
        const segKey = getLockedSegmentCacheKey(currentStory, segment, char);
        let wavBuffer = await getCachedAudio(segKey);

        if (!wavBuffer) {
          // Scan ALL uncached segments in the episode so edited lines ALWAYS batch together
          // with remaining uncached lines (same character AND compatible 2-speaker partners)
          const episodeKeys = segments.map((s) => {
            const segChar = getCharacterById(currentStory, s.characterId);
            return {
              id: s.id,
              key: getLockedSegmentCacheKey(currentStory, s, segChar),
            };
          });
          const existingSet = await getCachedKeysSet(episodeKeys.map((k) => k.key));
          const uncachedInEpisode = new Set<string>();
          episodeKeys.forEach((entry) => {
            if (!existingSet.has(entry.key)) uncachedInEpisode.add(entry.id);
          });
          uncachedInEpisode.add(segment.id);

          const take = findUnifiedTakeContainingSegment(
            currentStory,
            segments,
            segment.id,
            uncachedInEpisode
          );

          if (take && take.segments.length > 1) {
            if (take.kind === "multi_speaker") {
              const names = take.characterIds
                .map((id) => getCharacterById(currentStory, id).name)
                .join(" + ");
              setLoadingNote(
                `Đang gộp tạo chung ${take.segments.length} đoạn (${names}) trong 1 lượt để tiết kiệm API...`
              );
            } else {
              setLoadingNote(
                `Đang tạo đồng loạt ${take.segments.length} đoạn giọng ${char.name} để đồng nhất chất giọng...`
              );
            }
            const splitMap = await synthesizeCharacterTake(currentStory, take);
            wavBuffer = splitMap.get(segment.id) || (await getCachedAudio(segKey));
          } else {
            const singleTake: CharacterTtsTake = take || {
              takeId: `single::${segment.id}`,
              kind: "single_character",
              characterId: segment.characterId,
              characterIds: [segment.characterId],
              segmentIndices: [index],
              segments: [segment],
              wordCount: segment.text.split(/\s+/).filter(Boolean).length,
              takeIndexForChar: 1,
              totalTakesForChar: 1,
            };
            const singleMap = await synthesizeCharacterTake(currentStory, singleTake);
            wavBuffer = singleMap.get(segment.id) || (await getCachedAudio(segKey));
          }
        }

        if (sessionRef.current !== mySession) return;
        if (!wavBuffer) {
          throw new Error("Không tìm thấy dữ liệu âm thanh sau khi tạo.");
        }

        setLoadingSegmentId(null);
        setLoadingNote(null);

        const blob = new Blob([wavBuffer], { type: "audio/wav" });
        const objectUrl = URL.createObjectURL(blob);
        currentObjectUrlRef.current = objectUrl;

        const audio = audioRef.current || new Audio();
        audioRef.current = audio;
        ensureAudioAnalyserConnected(audio);
        audio.src = objectUrl;
        audio.playbackRate = playbackRateRef.current;

        audio.onloadedmetadata = () => {
          if (sessionRef.current !== mySession || !Number.isFinite(audio.duration)) {
            return;
          }
          setDuration(audio.duration);
        };

        audio.ontimeupdate = () => {
          if (sessionRef.current !== mySession) return;
          setCurrentTime(audio.currentTime);
        };

        audio.onended = () => {
          stopActiveSegmentSfx({ keepOneshotTail: true });
          if (sessionRef.current !== mySession) return;

          const proceedAfterSegment = () => {
            if (sessionRef.current !== mySession) return;
            const latestSegments = episodeRef.current?.segments || [];
            const latestStory = storyRef.current;
            const nextIndex = index + 1;
            if (continueAfter && latestStory && nextIndex < latestSegments.length) {
              const segSchedule = computeNaturalPauseSchedule(
                latestSegments,
                latestStory.readingPace,
                {
                  engineTailOffsetMs: 35,
                  respectManualExtremes: true,
                  sfxEnabled: sfxEnabledRef.current,
                  breathPreset: breathPresetRef.current,
                  autoMixCues: autoMixCuesRef.current,
                }
              );
              const sched = segSchedule[index];
              const scheduledCue = sched?.breakCue ?? null;
              const isLongBreath = Boolean(sched?.isLongBreath);
              const rawScheduled = sched?.pauseAfterMs ?? 95;
              const pauseMs = isLongBreath
                ? Math.max(
                    scheduledCue === "sip-water" ? 880 : 660,
                    Math.round(rawScheduled / playbackRateRef.current)
                  )
                : Math.max(50, Math.round(rawScheduled / playbackRateRef.current));

              const advanceNext = () => {
                if (sessionRef.current === mySession) {
                  playSegmentAtRef.current(nextIndex, true);
                }
              };

              if (scheduledCue && breathPresetRef.current !== "off") {
                const nextChar = getCharacterById(
                  latestStory,
                  latestSegments[nextIndex].characterId
                );
                const cue = playLiveBreathCueAsync({
                  pauseMs,
                  preset: scheduledCue,
                  tone: voiceNameToBreathTone(nextChar.voiceName),
                  seed: index + 1,
                });
                cue.promise.then(advanceNext);
              } else {
                pauseTimeoutRef.current = window.setTimeout(advanceNext, pauseMs);
              }
            } else if (
              continueAfter &&
              nextIndex >= latestSegments.length
            ) {
              const wrap = getEffectiveRadioWrap(episodeRef.current?.radioWrap);
              const hasSpokenOutro =
                wrap.outroEnabled && wrap.outroText.trim().length > 0;
              if (hasSpokenOutro) {
                playRadioWrapRef.current("outro", { continueToStory: false });
              } else if (outroPresetRef.current !== "off") {
                const activeOutro = outroPresetRef.current;
                setPlaybackPhase("outro");
                pauseTimeoutRef.current = window.setTimeout(() => {
                  if (sessionRef.current !== mySession) return;
                  playLiveOutroAsync(activeOutro).promise.then(() => {
                    if (sessionRef.current === mySession) {
                      setIsPlaying(false);
                      setPlaybackPhase("idle");
                    }
                  });
                }, 320);
              } else {
                setIsPlaying(false);
                setPlaybackPhase("idle");
              }
            } else {
              setIsPlaying(false);
              setPlaybackPhase("idle");
            }
          };

          if (
            sfxEnabledRef.current &&
            segment.sfx &&
            segment.sfx.mode === "oneshot" &&
            segment.sfx.timing === "end"
          ) {
            playEndSegmentSfxAsync(segment.sfx).promise.then(proceedAfterSegment);
          } else {
            proceedAfterSegment();
          }
        };

        audio.onerror = () => {
          stopActiveSegmentSfx();
          if (sessionRef.current !== mySession) return;
          setIsPlaying(false);
          setLoadingSegmentId(null);
          setLoadingNote(null);
          setErrorMessage(
            "Không thể phát tệp âm thanh trên trình duyệt. Vui lòng thử lại."
          );
        };

        if (sessionRef.current === mySession && sfxEnabledRef.current && segment.sfx) {
          await Promise.race([
            ensureSfxLoaded(segment.sfx.sfxId),
            new Promise<void>((resolve) => window.setTimeout(resolve, 220)),
          ]);
        }
        if (sessionRef.current !== mySession) return;

        await audio.play();
        if (sessionRef.current === mySession && sfxEnabledRef.current && segment.sfx) {
          const segDurSec = Math.max(
            0.6,
            getWavDurationSeconds(wavBuffer) / Math.max(0.5, playbackRateRef.current)
          );
          startLiveSegmentSfx(segment.sfx, segDurSec);
        }
      } catch (err) {
        if (sessionRef.current !== mySession) return;

        // Seamless automatic fallback to unlimited browser voice when credits/quota run out
        if (
          (err instanceof QuotaExceededError ||
            err instanceof InsufficientCreditsError ||
            err instanceof AccountSuspendedError) &&
          isBrowserTtsSupported()
        ) {
          setVoiceModeState("browser");
          voiceModeRef.current = "browser";
          try {
            window.localStorage.setItem(VOICE_MODE_STORAGE_KEY, "browser");
          } catch {
            // Ignore
          }
          setLoadingNote(null);
          setInfoNotice(
            err instanceof InsufficientCreditsError || err instanceof AccountSuspendedError
              ? `${err.message} Đã tự động chuyển sang Giọng trình duyệt miễn phí để tiếp tục đọc.`
              : "Hạn mức giọng AI tạm hết — đã tự động chuyển sang giọng trình duyệt không giới hạn để tiếp tục đọc."
          );
          playSegmentWithBrowser(
            index,
            continueAfter,
            mySession,
            currentStory,
            segments
          );
          return;
        }
        if (err instanceof AuthRequiredError) {
          setIsPlaying(false);
          setLoadingSegmentId(null);
          setLoadingNote(null);
          setInfoNotice(err.message);
          return;
        }

        setIsPlaying(false);
        setLoadingSegmentId(null);
        setLoadingNote(null);
        setErrorMessage(
          err instanceof Error ? err.message : "Đã có lỗi xảy ra khi tạo giọng đọc."
        );
      }
    },
    [
      ensureAudioAnalyserConnected,
      getCharacterById,
      playSegmentWithBrowser,
      stopAudioInternal,
      synthesizeCharacterTake,
    ]
  );

  playSegmentAtRef.current = playSegmentAt;

  const togglePlayPause = useCallback(() => {
    const segments = episodeRef.current?.segments || [];
    if (segments.length === 0) return;

    unlockSfxAudioContext();
    unlockBreathAudioContext();
    unlockOutroAudioContext();

    if (voiceModeRef.current === "browser") {
      if (isPlaying) {
        pauseBrowserSpeech();
        stopActiveSegmentSfx();
        isBrowserPausedRef.current = true;
        setIsPlaying(false);
        return;
      }
      if (isBrowserPausedRef.current && window.speechSynthesis?.paused) {
        resumeBrowserSpeech();
        isBrowserPausedRef.current = false;
        setIsPlaying(true);
        return;
      }
      const safeIndex = Math.min(activeIndex, segments.length - 1);
      playSegmentAt(safeIndex, true);
      return;
    }

    if (isPlaying) {
      if (audioRef.current && !audioRef.current.paused && !loadingSegmentId) {
        audioRef.current.pause();
        stopActiveSegmentSfx();
        setIsPlaying(false);
      } else {
        stopAudioInternal();
      }
      return;
    }

    if (
      audioRef.current &&
      audioRef.current.src &&
      audioRef.current.currentTime > 0 &&
      audioRef.current.currentTime < (audioRef.current.duration || Infinity)
    ) {
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => playSegmentAt(activeIndex, true));
      return;
    }

    const safeIndex = Math.min(activeIndex, segments.length - 1);
    const wrap = getEffectiveRadioWrap(episodeRef.current?.radioWrap);
    if (
      playbackPhase === "idle" &&
      safeIndex === 0 &&
      wrap.introEnabled &&
      wrap.introText.trim().length > 0
    ) {
      void playRadioWrapClip("intro", { continueToStory: true });
      return;
    }
    playSegmentAt(safeIndex, true);
  }, [
    activeIndex,
    isPlaying,
    loadingSegmentId,
    playRadioWrapClip,
    playSegmentAt,
    playbackPhase,
    stopAudioInternal,
  ]);

  const playEpisodeFromStart = useCallback(() => {
    const segments = episodeRef.current?.segments || [];
    if (segments.length === 0) return;
    const wrap = getEffectiveRadioWrap(episodeRef.current?.radioWrap);
    if (wrap.introEnabled && wrap.introText.trim().length > 0) {
      void playRadioWrapClip("intro", { continueToStory: true });
    } else {
      void playSegmentAt(0, true);
    }
  }, [playRadioWrapClip, playSegmentAt]);

  const playPrevious = useCallback(() => {
    const segments = episodeRef.current?.segments || [];
    if (segments.length === 0) return;
    playSegmentAt(Math.max(0, activeIndex - 1), true);
  }, [activeIndex, playSegmentAt]);

  const playNext = useCallback(() => {
    const segments = episodeRef.current?.segments || [];
    if (segments.length === 0) return;
    playSegmentAt(Math.min(segments.length - 1, activeIndex + 1), true);
  }, [activeIndex, playSegmentAt]);

  const previewCharacterVoice = useCallback(
    async (character: Character) => {
      if (previewingCharId === character.id) {
        if (previewAudioRef.current) {
          previewAudioRef.current.pause();
        }
        if (previewBrowserCancelRef.current) {
          previewBrowserCancelRef.current();
          previewBrowserCancelRef.current = null;
        }
        setPreviewingCharId(null);
        return;
      }

      if (isPlaying) {
        stopAudioInternal();
      }
      if (previewBrowserCancelRef.current) {
        previewBrowserCancelRef.current();
        previewBrowserCancelRef.current = null;
      }

      setPreviewingCharId(character.id);
      setErrorMessage(null);

      const sampleLine = `Xin chào, tôi là ${character.name}. Hãy nghe thử xem giọng đọc và cách nhấn nhá này có hợp với câu chuyện của bạn không nhé.`;

      const runBrowserPreview = () => {
        const cancelFn = speakWithBrowserTts({
          text: sampleLine,
          character,
          emotion: character.toneTag,
          readingPace: storyRef.current?.readingPace || "natural",
          playbackRate: 1.0,
          englishMode: storyRef.current?.englishMode || "bilingual",
          pronunciationDict: storyRef.current?.pronunciationDict || [],
          onEnd: () => {
            previewBrowserCancelRef.current = null;
            setPreviewingCharId(null);
          },
          onError: (msg) => {
            previewBrowserCancelRef.current = null;
            setPreviewingCharId(null);
            setErrorMessage(msg);
          },
        });
        previewBrowserCancelRef.current = cancelFn;
      };

      if (voiceModeRef.current === "browser") {
        runBrowserPreview();
        return;
      }

      const playPreviewWavBuffer = async (buf: ArrayBuffer) => {
        const blob = new Blob([buf], { type: "audio/wav" });
        if (previewObjectUrlRef.current) {
          URL.revokeObjectURL(previewObjectUrlRef.current);
        }
        const url = URL.createObjectURL(blob);
        previewObjectUrlRef.current = url;

        const audio = previewAudioRef.current || new Audio();
        previewAudioRef.current = audio;
        audio.src = url;
        audio.onended = () => setPreviewingCharId(null);
        audio.onerror = () => setPreviewingCharId(null);
        await audio.play();
      };

      try {
        const activeStorySnapshot = storyRef.current;
        const previewCharSegments = (activeStorySnapshot?.episodes || []).reduce(
          (sum, ep) =>
            sum +
            (ep.segments || []).filter((s) => s.characterId === character.id).length,
          0
        );
        const previewTier = resolveCharacterTtsTier(character, previewCharSegments);
        const previewEffectiveModel = resolveEffectiveTtsModel(
          character,
          previewCharSegments
        );
        const previewHasLock = Boolean(
          (character.ttsModel && character.ttsModel !== "auto") ||
            character.lockedTtsModel
        );

        const previewCacheKey = getVoicePreviewCacheKey({
          characterName: character.name,
          voiceName: character.voiceName,
          regionalAccent: character.regionalAccent,
          voicePersona: character.voicePersona,
          ttsModel: previewEffectiveModel,
        });

        // Layer 1: Reuse exact cached voice preview clip (0 API calls)
        const cachedPreviewBuf = await getCachedAudio(previewCacheKey);
        if (cachedPreviewBuf && cachedPreviewBuf.byteLength > 60) {
          setInfoNotice(
            `Đang phát bản nghe thử đã lưu đệm của "${character.name}" (không tốn lượt API).`
          );
          await playPreviewWavBuffer(cachedPreviewBuf);
          return;
        }

        // Layer 2: If this character already has generated narration in the story,
        // reuse an existing cached segment clip directly (0 API calls)
        if (character.id !== "__draft_preview__" && activeStorySnapshot) {
          const orderedEpisodes = [
            ...(episodeRef.current ? [episodeRef.current] : []),
            ...(activeStorySnapshot.episodes || []).filter(
              (ep) => ep.id !== episodeRef.current?.id
            ),
          ];
          const candidateSegs = orderedEpisodes
            .flatMap((ep) => ep.segments || [])
            .filter((seg) => seg.characterId === character.id && seg.text.trim().length > 0);

          if (candidateSegs.length > 0) {
            // Prefer a medium-length spoken line (6-40 words) as a crisp voice sample
            const sortedCandidates = [...candidateSegs].sort((a, b) => {
              const wa = a.text.trim().split(/\s+/).length;
              const wb = b.text.trim().split(/\s+/).length;
              const scoreA = Math.abs(wa - 16);
              const scoreB = Math.abs(wb - 16);
              return scoreA - scoreB;
            });

            const keyPairs = sortedCandidates.slice(0, 24).map((seg) => ({
              seg,
              lockedKey: getLockedSegmentCacheKey(activeStorySnapshot, seg, character),
              legacyKey: previewHasLock
                ? null
                : getLegacySegmentCacheKey(activeStorySnapshot, seg, character),
            }));
            const allKeys = keyPairs.flatMap((p) =>
              p.legacyKey && p.legacyKey !== p.lockedKey
                ? [p.lockedKey, p.legacyKey]
                : [p.lockedKey]
            );
            const cachedKeys = await getCachedKeysSet(allKeys);
            for (const pair of keyPairs) {
              const hitKey = cachedKeys.has(pair.lockedKey)
                ? pair.lockedKey
                : pair.legacyKey && cachedKeys.has(pair.legacyKey)
                  ? pair.legacyKey
                  : null;
              if (hitKey) {
                const segBuf = await getCachedAudio(hitKey);
                if (segBuf && segBuf.byteLength > 60) {
                  setInfoNotice(
                    `Đang phát mẫu giọng đã tạo sẵn của "${character.name}" từ bộ nhớ đệm (không tốn lượt API).`
                  );
                  await playPreviewWavBuffer(segBuf);
                  return;
                }
              }
            }
          }
        }

        // Layer 3: Generate fresh preview once via API and save it to IndexedDB cache
        const res = await previewVoiceApi({
          characterName: character.name,
          voiceName: character.voiceName,
          regionalAccent: character.regionalAccent,
          voicePersona: character.voicePersona,
          ttsModel: previewEffectiveModel,
          characterTier: previewTier,
          strictModelLock: previewHasLock,
        });
        if (
          res.modelUsed &&
          character.id !== "__draft_preview__" &&
          (!character.ttsModel || character.ttsModel === "auto") &&
          character.lockedTtsModel !== res.modelUsed
        ) {
          onPinCharacterModelRef.current?.(
            character.id,
            res.modelUsed as TtsModelId
          );
        }
        const buf = base64ToArrayBuffer(res.audioBase64);

        // Save preview clip into IndexedDB under both requested & actual resolved model keys
        await setCachedAudio(previewCacheKey, buf).catch(() => {});
        if (res.modelUsed && res.modelUsed !== previewEffectiveModel) {
          const resolvedPreviewKey = getVoicePreviewCacheKey({
            characterName: character.name,
            voiceName: character.voiceName,
            regionalAccent: character.regionalAccent,
            voicePersona: character.voicePersona,
            ttsModel: res.modelUsed,
          });
          await setCachedAudio(resolvedPreviewKey, buf).catch(() => {});
        }

        setInfoNotice(
          `Đã tạo và lưu đệm bản nghe thử của "${character.name}" — nghe lại lần sau sẽ không tốn lượt API.`
        );
        await playPreviewWavBuffer(buf);
      } catch (err) {
        if (
          (err instanceof QuotaExceededError ||
            err instanceof InsufficientCreditsError ||
            err instanceof AccountSuspendedError) &&
          isBrowserTtsSupported()
        ) {
          setInfoNotice(
            `${err.message} Đang thử giọng bằng Giọng trình duyệt miễn phí.`
          );
          runBrowserPreview();
          return;
        }
        if (err instanceof AuthRequiredError) {
          setPreviewingCharId(null);
          setInfoNotice(err.message);
          return;
        }
        setPreviewingCharId(null);
        setErrorMessage(
          err instanceof Error ? err.message : "Không thể thử giọng nhân vật lúc này."
        );
      }
    },
    [isPlaying, previewingCharId, stopAudioInternal]
  );

  // Per-character batch-optimized full-episode WAV export with automatic unlimited free fallback
  const exportFullWav = useCallback(async () => {
    const currentStory = storyRef.current;
    const currentEpisode = episodeRef.current;
    const segments = Array.isArray(currentEpisode?.segments)
      ? currentEpisode.segments
      : [];
    if (!currentStory || !currentEpisode || segments.length === 0) return;

    exportAbortRef.current = false;
    setErrorMessage(null);
    clearReadyDownload();

    const segKeys = segments.map((seg) => ({
      seg,
      char: getCharacterById(currentStory, seg.characterId),
      key: getLockedSegmentCacheKey(
        currentStory,
        seg,
        getCharacterById(currentStory, seg.characterId)
      ),
    }));

    const cachedSet = await getCachedKeysSet(segKeys.map((s) => s.key));
    const uncachedIds = new Set<string>();
    segKeys.forEach((s) => {
      if (!cachedSet.has(s.key)) uncachedIds.add(s.seg.id);
    });

    const uncachedTakes = planUnifiedTtsTakesForEpisode(currentStory, segments, {
      onlySegmentIds: uncachedIds,
    });

    let useFreeFallback = voiceModeRef.current === "browser";
    let usedFallbackForAny = false;

    const totalWorkSteps = useFreeFallback
      ? segments.length
      : Math.max(1, uncachedTakes.length);
    let avgStepMs = useFreeFallback ? 950 : 5200;
    const startedAt = Date.now();
    const initialEstimateMs = Math.max(
      1200,
      (useFreeFallback ? uncachedIds.size : uncachedTakes.length) * avgStepMs + 900
    );

    exportMetaRef.current = {
      startedAt,
      estimatedEndAt: startedAt + initialEstimateMs,
    };

    setExportProgress({
      active: true,
      current: 0,
      total: totalWorkSteps,
      percent: 4,
      elapsedSeconds: 0,
      remainingSeconds: Math.ceil(initialEstimateMs / 1000),
      stageLabel:
        uncachedTakes.length > 0
          ? useFreeFallback
            ? `Đang tạo tệp âm thanh dự phòng không giới hạn (${segments.length} đoạn)...`
            : `Đã gom ${uncachedIds.size} đoạn thành ${uncachedTakes.length} lượt theo nhân vật...`
          : "Đang ghép các đoạn âm thanh đã sẵn sàng...",
    });

    const englishMode = currentStory.englishMode || "bilingual";
    const dict = currentStory.pronunciationDict || [];

    const buildFallbackBufferForSegment = async (
      text: string,
      segChar: Character
    ): Promise<{ buffer: ArrayBuffer; speedFactor: number }> => {
      const prepared = applyPronunciationProcessing(text, englishMode, dict);
      const chunks =
        englishMode === "bilingual"
          ? splitBilingualChunks(prepared)
          : [{ text: prepared, lang: "vi" as const }];
      const res = await synthesizeFreeAudioApi(chunks);
      const buffer = base64ToArrayBuffer(res.audioBase64);
      const defaultSpeed =
        segChar.voiceName === "Charon"
          ? 0.96
          : segChar.voiceName === "Fenrir"
            ? 0.98
            : segChar.voiceName === "Puck"
              ? 1.03
              : segChar.voiceName === "Zephyr"
                ? 1.04
                : 1.0;
      const paceFactor =
        currentStory.readingPace === "slow"
          ? 0.95
          : currentStory.readingPace === "lively"
            ? 1.05
            : 1.0;
      return {
        buffer,
        speedFactor: Number((defaultSpeed * paceFactor).toFixed(3)),
      };
    };

    if (breathPresetRef.current === "auto-mix") {
      await preloadAutoMixBreakCues(autoMixCuesRef.current);
    } else if (breathPresetRef.current !== "off") {
      await ensureBreathPresetLoaded(breathPresetRef.current);
    }
    if (outroPresetRef.current !== "off") {
      await ensureOutroLoaded(outroPresetRef.current);
    }

    try {
      // Phase 1: Synthesize all uncached characters in ONE take per character (AI mode)
      if (!useFreeFallback && uncachedTakes.length > 0) {
        let measuredCount = 0;
        let measuredTotalMs = 0;
        for (let t = 0; t < uncachedTakes.length; t++) {
          if (exportAbortRef.current) {
            exportMetaRef.current = null;
            setExportProgress(INITIAL_EXPORT_PROGRESS);
            return;
          }
          const take = uncachedTakes[t];
          const takeCharNames = take.characterIds
            .map((id) => getCharacterById(currentStory, id).name)
            .join(" + ");
          const pct = Math.min(82, Math.round((t / uncachedTakes.length) * 76) + 5);

          setExportProgress((prev) => ({
            ...prev,
            current: t + 1,
            total: uncachedTakes.length,
            percent: pct,
            stageLabel: `Đang tạo đồng loạt giọng ${takeCharNames} (${take.segments.length} đoạn) · Lượt ${t + 1}/${uncachedTakes.length}`,
          }));

          const takeStart = Date.now();
          try {
            await synthesizeCharacterTake(currentStory, take);
          } catch (err) {
            if (
              err instanceof QuotaExceededError ||
              err instanceof InsufficientCreditsError ||
              err instanceof AccountSuspendedError ||
              err instanceof AuthRequiredError
            ) {
              useFreeFallback = true;
              usedFallbackForAny = true;
              break;
            }
            throw err;
          }
          const dt = Date.now() - takeStart;
          measuredCount += 1;
          measuredTotalMs += dt;
          avgStepMs = Math.round(measuredTotalMs / measuredCount);
          const remTakes = uncachedTakes.length - (t + 1);
          exportMetaRef.current = {
            startedAt,
            estimatedEndAt: Date.now() + remTakes * avgStepMs + 1200,
          };
        }
      }

      if (exportAbortRef.current) {
        exportMetaRef.current = null;
        setExportProgress(INITIAL_EXPORT_PROGRESS);
        return;
      }

      // Phase 2: Collect every segment's WAV in exact story order (with fallback for any still uncached)
      const segSchedule = computeNaturalPauseSchedule(
        segments,
        currentStory.readingPace,
        {
          engineTailOffsetMs: 0,
          respectManualExtremes: true,
          sfxEnabled: sfxEnabledRef.current,
          breathPreset: breathPresetRef.current,
          autoMixCues: autoMixCuesRef.current,
        }
      );

      const items: Array<{
        buffer: ArrayBuffer;
        pauseAfterMs: number;
        speedFactor?: number;
        compressInternalGaps?: boolean;
        includeBreathSfx?: boolean;
        breathPreset?: BreathPresetId;
        breathTone?: BreathTone;
        sfx?: SegmentSfx | null;
      }> = [];

      for (let i = 0; i < segKeys.length; i++) {
        if (exportAbortRef.current) {
          exportMetaRef.current = null;
          setExportProgress(INITIAL_EXPORT_PROGRESS);
          return;
        }
        const entry = segKeys[i];
        const sched = segSchedule[i];
        let buffer = await getCachedAudio(entry.key);
        let speedFactor: number | undefined;

        if (!buffer) {
          usedFallbackForAny = true;
          const pct = Math.min(92, Math.round((i / segKeys.length) * 86) + 6);
          setExportProgress((prev) => ({
            ...prev,
            current: i + 1,
            total: segKeys.length,
            percent: pct,
            stageLabel: `Đang tạo đoạn ${i + 1}/${segKeys.length} · ${entry.char.name} (giọng miễn phí)`,
          }));
          const fb = await buildFallbackBufferForSegment(entry.seg.text, entry.char);
          buffer = fb.buffer;
          speedFactor = fb.speedFactor;
        }

        const nextEntry = segKeys[i + 1];
        const nextChar = nextEntry ? nextEntry.char : entry.char;
        const scheduledCue = sched?.breakCue ?? null;
        items.push({
          buffer,
          pauseAfterMs: sched?.pauseAfterMs ?? entry.seg.pauseAfterMs,
          speedFactor,
          compressInternalGaps: Boolean(speedFactor),
          includeBreathSfx: Boolean(
            breathPresetRef.current !== "off" && scheduledCue
          ),
          breathPreset: scheduledCue || "off",
          breathTone: voiceNameToBreathTone(nextChar.voiceName),
          sfx: sfxEnabledRef.current ? entry.seg.sfx || null : null,
        });
      }

      if (exportAbortRef.current) {
        exportMetaRef.current = null;
        setExportProgress(INITIAL_EXPORT_PROGRESS);
        return;
      }

      setExportProgress((prev) => ({
        ...prev,
        percent: 94,
        remainingSeconds: 2,
        stageLabel: "Đang trộn nhạc mở đầu/kết tập & ghép tệp .wav...",
      }));

      const wrap = getEffectiveRadioWrap(currentEpisode.radioWrap);
      const shouldWrapIntro =
        wrap.includeInExport && wrap.introEnabled && wrap.introText.trim().length > 0;
      const shouldWrapOutro =
        wrap.includeInExport && wrap.outroEnabled && wrap.outroText.trim().length > 0;
      const narratorChar = getProjectNarrator(currentStory);

      let introFloat32: Float32Array | null = null;
      if (shouldWrapIntro) {
        try {
          const introMusicPreset = resolveIntroMusicPreset(wrap, outroPresetRef.current);
          if (introMusicPreset !== "off") {
            await ensureOutroLoaded(introMusicPreset);
          }
          let introSpeechWav: ArrayBuffer | null = null;
          if (!useFreeFallback) {
            try {
              introSpeechWav = await synthesizeOrGetRadioWrapSpeech(
                "intro",
                currentStory,
                wrap.introText
              );
            } catch {
              usedFallbackForAny = true;
            }
          }
          if (!introSpeechWav) {
            const fbIntro = await buildFallbackBufferForSegment(
              wrap.introText,
              narratorChar
            );
            introSpeechWav = fbIntro.buffer;
            usedFallbackForAny = true;
          }
          const introSpeechFloat = await decodeAudioBufferToMono24k(
            introSpeechWav,
            1.0
          );
          const introMusicFloat =
            introMusicPreset !== "off"
              ? getOutroFloat32(introMusicPreset, 24000)
              : null;
          introFloat32 = mixIntroFloat32(
            introSpeechFloat,
            introMusicFloat,
            24000
          );
        } catch {
          introFloat32 = null;
        }
      }

      let outroFloat32: Float32Array | null =
        outroPresetRef.current !== "off"
          ? getOutroFloat32(outroPresetRef.current, 24000)
          : null;
      let outroSkipGap = false;

      if (shouldWrapOutro) {
        try {
          let outroSpeechWav: ArrayBuffer | null = null;
          if (!useFreeFallback) {
            try {
              outroSpeechWav = await synthesizeOrGetRadioWrapSpeech(
                "outro",
                currentStory,
                wrap.outroText
              );
            } catch {
              usedFallbackForAny = true;
            }
          }
          if (!outroSpeechWav) {
            const fbOutro = await buildFallbackBufferForSegment(
              wrap.outroText,
              narratorChar
            );
            outroSpeechWav = fbOutro.buffer;
            usedFallbackForAny = true;
          }
          const outroSpeechFloat = await decodeAudioBufferToMono24k(
            outroSpeechWav,
            1.0
          );
          outroFloat32 = mixOutroFloat32(
            outroSpeechFloat,
            outroFloat32,
            24000
          );
          outroSkipGap = true;
        } catch {
          // Keep plain outro music bed if speech synthesis failed
        }
      }

      setExportProgress((prev) => ({
        ...prev,
        percent: 97,
        remainingSeconds: 1,
        stageLabel: "Đang xuất tệp âm thanh .wav hoàn chỉnh...",
      }));

      const mergedBlob = await stitchMixedAudioToWav(items, {
        introFloat32,
        outroFloat32,
        outroGapMs: 380,
        outroSkipGap,
      });
      const url = URL.createObjectURL(mergedBlob);
      const ext = mergedBlob.type.includes("mpeg") ? "mp3" : "wav";
      const slugify = (s: string) =>
        s
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "");

      const fileSlug = [slugify(currentStory.title), slugify(currentEpisode.title)]
        .filter(Boolean)
        .join("-");
      const filename = `${fileSlug || "truyen-thanh-van"}.${ext}`;
      const sizeKb = Math.round(mergedBlob.size / 1024);
      const sizeLabel =
        sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;

      readyDownloadUrlRef.current = url;
      setReadyDownload({
        url,
        filename,
        sizeLabel,
        usedFallback: usedFallbackForAny,
      });

      if (usedFallbackForAny) {
        setInfoNotice(
          "Tệp âm thanh đã tạo xong bằng giọng dự phòng không giới hạn (do hạn mức AI miễn phí tạm hết)."
        );
      }

      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Không thể xuất tệp âm thanh lúc này. Vui lòng thử lại."
      );
    } finally {
      exportMetaRef.current = null;
      setExportProgress(INITIAL_EXPORT_PROGRESS);
      void refreshCacheStats(storyRef.current, episodeRef.current);
    }
  }, [
    clearReadyDownload,
    getCharacterById,
    refreshCacheStats,
    synthesizeCharacterTake,
    synthesizeOrGetRadioWrapSpeech,
  ]);

  /**
   * Re-syncs all lines of a single character in the active episode on one locked TTS model:
   * clears any old/mixed cached clips for that character and re-generates them together.
   */
  const regenerateCharacterAudio = useCallback(
    async (characterId: string) => {
      const targetStory = storyRef.current;
      const targetEpisode = episodeRef.current;
      if (!targetStory || !targetEpisode || syncingCharId) return;

      const character = getCharacterById(targetStory, characterId);
      const charSegments = (targetEpisode.segments || []).filter(
        (s) => s.characterId === characterId
      );
      if (charSegments.length === 0) {
        setInfoNotice(`Nhân vật "${character.name}" chưa có lời thoại trong tập đang đọc.`);
        return;
      }

      if (voiceModeRef.current === "browser") {
        setInfoNotice(
          "Đang ở chế độ Giọng trình duyệt. Chuyển sang Giọng AI ở thanh trình phát để tạo lại đồng bộ giọng AI."
        );
        return;
      }

      stopAudioInternal();
      setErrorMessage(null);
      setSyncingCharId(characterId);

      try {
        // Purge both pinned and legacy cache entries for this character's lines in active episode
        const keysToPurge = new Set<string>();
        const charSegIds = new Set<string>();
        for (const seg of charSegments) {
          charSegIds.add(seg.id);
          keysToPurge.add(getLockedSegmentCacheKey(targetStory, seg, character));
          keysToPurge.add(getLegacySegmentCacheKey(targetStory, seg, character));
        }
        await deleteCachedAudioKeys(Array.from(keysToPurge));

        setCachedSegmentIds((prev) => {
          const next = new Set(prev);
          charSegIds.forEach((id) => next.delete(id));
          return next;
        });

        const takes = planCharacterTakesForEpisode(targetEpisode.segments || [], {
          onlySegmentIds: charSegIds,
        });

        for (let i = 0; i < takes.length; i++) {
          const take = takes[i];
          setLoadingNote(
            `Đang tạo lại đồng bộ giọng ${character.name} (${i + 1}/${takes.length} lượt)...`
          );
          await synthesizeCharacterTake(targetStory, take);
        }

        const totalCharSegments = (targetStory.episodes || []).reduce(
          (sum, ep) =>
            sum +
            (ep.segments || []).filter((s) => s.characterId === character.id).length,
          0
        );
        const lockedModel = resolveEffectiveTtsModel(character, totalCharSegments);
        setInfoNotice(
          `Đã tạo lại đồng bộ ${charSegments.length} đoạn giọng cho "${character.name}" trên 1 mô hình duy nhất (${getTtsModelOption(lockedModel).shortLabel}).`
        );
      } catch (err) {
        if (err instanceof AuthRequiredError) {
          setInfoNotice(err.message);
        } else {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Không thể tạo lại đồng bộ giọng nhân vật lúc này."
          );
        }
      } finally {
        setLoadingNote(null);
        setSyncingCharId(null);
        void refreshCacheStats(storyRef.current, episodeRef.current);
      }
    },
    [
      getCharacterById,
      refreshCacheStats,
      stopAudioInternal,
      syncingCharId,
      synthesizeCharacterTake,
    ]
  );

  const cancelExport = useCallback(() => {
    exportAbortRef.current = true;
    exportMetaRef.current = null;
    setExportProgress(INITIAL_EXPORT_PROGRESS);
  }, []);

  return {
    voiceMode,
    setVoiceMode,
    breathPreset,
    setBreathPreset,
    autoMixCues,
    toggleAutoMixCue,
    sfxEnabled,
    setSfxEnabled,
    outroPreset,
    setOutroPreset,
    customBreathName,
    uploadCustomBreathFile,
    customOutroName,
    uploadCustomOutroFile,
    activeIndex,
    setActiveIndex,
    isPlaying,
    playbackPhase,
    loadingSegmentId,
    loadingNote,
    cachedSegmentIds,
    totalBatchCount: episodeCharacterTakes.length,
    uncachedBatchCount,
    playbackRate,
    setPlaybackRate,
    currentTime,
    duration,
    errorMessage,
    setErrorMessage,
    infoNotice,
    setInfoNotice,
    exportProgress,
    batchGenProgress,
    readyDownload,
    clearReadyDownload,
    previewingCharId,
    syncingCharId,
    readAudioEnergy,
    playSegmentAt,
    playRadioWrapClip,
    playEpisodeFromStart,
    togglePlayPause,
    playPrevious,
    playNext,
    stopAudio: stopAudioInternal,
    previewCharacterVoice,
    regenerateCharacterAudio,
    preSynthesizeEpisodeByCharacter,
    cancelBatchGeneration,
    exportFullWav,
    cancelExport,
  };
}
