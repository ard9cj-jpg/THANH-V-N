import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  FilePenLine,
  FileUp,
  Languages,
  Layers,
  Loader2,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wind,
  X,
} from "lucide-react";
import heroUrbanTwilightImg from "../assets/images/hero_urban_twilight_1797514128143.jpg";
import {
  BREATH_CUES,
  Character,
  EnglishHandlingMode,
  Episode,
  PACE_LABELS,
  PronunciationEntry,
  ReadingPace,
  ScriptSegment,
  SegmentSfx,
  SfxFolderId,
  SfxId,
  SfxLevel,
  SfxMode,
  SfxTiming,
  Story,
  VoiceEngineMode,
  getRegionalAccentOption,
} from "../types";
import {
  analyzeEpisodeWithChunking,
  generatePhoneticDictApi,
  suggestEpisodeSfxApi,
} from "../utils/api";
import {
  getBrowserBilingualStatus,
  pickBestMultilingualVoiceURI,
  speakWithBrowserTts,
} from "../utils/browserTts";
import { consolidateStoryMinorCharacters } from "../utils/castOptimizer";
import { detectEnglishTermsInText } from "../utils/englishProcessor";
import {
  detectChaptersFromText,
  estimateConversion,
  estimateTtsForUncachedSegments,
  formatRangeVi,
  splitTextForAnalysis,
} from "../utils/estimator";
import {
  computeNaturalPauseSchedule,
  rebalanceSegmentsPauses,
} from "../utils/pacing";
import {
  AutoMixBreakCues,
  BREATH_LIBRARY_CHANGED_EVENT,
  BREATH_PRESET_OPTIONS,
  BreathPresetId,
  BuiltinBreakCueId,
  BuiltinBreakOverrideMeta,
  getBreakCueShortLabel,
  listBuiltinBreakOverrides,
  playLiveBreathCue,
  replaceBuiltinBreakCueFile,
  restoreBuiltinBreakCue,
  voiceNameToBreathTone,
} from "../utils/breathSound";
import {
  BuiltinSfxOverrideMeta,
  CustomSfxEntry,
  CustomSfxFolder,
  SFX_CATALOG,
  SFX_CATEGORIES,
  SFX_LEVEL_LABELS,
  SFX_LIBRARY_CHANGED_EVENT,
  SFX_TIMING_LABELS,
  getSfxDisplayLabel,
  getSfxPresetById,
  importCustomSfxFile,
  listBuiltinSfxOverrides,
  listCustomSfxEntries,
  listCustomSfxFolders,
  playLiveSfxPreview,
} from "../utils/sfxEngine";
import {
  BuiltinOutroId,
  BuiltinOutroOverrideMeta,
  OUTRO_LIBRARY_CHANGED_EVENT,
  OUTRO_MUSIC_OPTIONS,
  OutroPresetId,
  getOutroPresetLabel,
  listBuiltinOutroOverrides,
  playLiveOutroPreview,
  replaceBuiltinOutroFile,
  restoreBuiltinOutro,
  stopLiveOutro,
} from "../utils/outroMusic";
import { BatchGenProgress } from "../hooks/useStoryPlayer";
import { CastPanel } from "./CastPanel";
import { SoundWaveBars } from "./SoundWaveBars";
import {
  ConversionEstimateBox,
  LiveAnalyzeProgress,
} from "./ConversionEstimateBox";

interface ReaderViewProps {
  story: Story;
  activeEpisode: Episode;
  activeIndex: number;
  isPlaying: boolean;
  loadingSegmentId: string | null;
  cachedSegmentIds: Set<string>;
  voiceMode: VoiceEngineMode;
  breathPreset: BreathPresetId;
  autoMixCues: AutoMixBreakCues;
  sfxEnabled: boolean;
  outroPreset: OutroPresetId;
  customBreathName: string | null;
  customOutroName: string | null;
  totalBatchCount: number;
  uncachedBatchCount: number;
  batchGenProgress: BatchGenProgress;
  previewingCharId: string | null;
  syncingCharId: string | null;
  focusMode?: boolean;
  onSelectEpisode: (episodeId: string) => void;
  onPlaySegment: (index: number) => void;
  onTogglePlayPause: () => void;
  onStopAudio: () => void;
  onUpdateStory: (updater: (prev: Story) => Story) => void;
  onPreviewCharacter: (character: Character) => void;
  onRegenerateCharacterAudio: (characterId: string) => void;
  onSelectBreathPreset: (preset: BreathPresetId, preview?: boolean) => void;
  onToggleAutoMixCue: (key: keyof AutoMixBreakCues) => void;
  onToggleSfxEnabled: (enabled: boolean) => void;
  onSelectOutroPreset: (preset: OutroPresetId, preview?: boolean) => void;
  onUploadCustomBreath: (file: File) => void;
  onUploadCustomOutro: (file: File) => void;
  onPreSynthesizeEpisode: () => void;
  onCancelBatchGeneration: () => void;
  onOpenRadioWrap?: () => void;
}

const CUE_DISPLAY_MAP: Record<string, string> = {
  "<breath>": "lấy hơi",
  "<sigh>": "thở dài",
  "<laugh>": "cười nhẹ",
  "<gasp>": "giật mình",
};

const QUICK_EMOTIONS = [
  "Kể chậm rãi, trầm ấm",
  "Thì thầm, ngắt hơi nhẹ",
  "Vui tươi, nhấn giọng tự nhiên",
  "Ngạc nhiên, hơi nâng tông",
  "Sâu lắng, buông nhẹ cuối câu",
];

function renderManuscriptText(text: string, showCues: boolean) {
  const parts = text.split(/(<(?:breath|sigh|laugh|gasp)>)/gi);
  return parts.map((part, idx) => {
    const key = part.toLowerCase();
    if (key in CUE_DISPLAY_MAP) {
      if (!showCues) return null;
      return (
        <span
          key={idx}
          className="mx-1 font-sans text-[12px] italic text-[#78716C] select-none"
        >
          ({CUE_DISPLAY_MAP[key]})
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function normalizeViSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

function getMiniMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || ""}${words[words.length - 1][0] || ""}`.toLocaleUpperCase("vi-VN");
  }
  if (words.length === 1 && words[0].length > 0) {
    return words[0].slice(0, 2).toLocaleUpperCase("vi-VN");
  }
  return "NV";
}

export function ReaderView({
  story,
  activeEpisode,
  activeIndex,
  isPlaying,
  loadingSegmentId,
  cachedSegmentIds,
  voiceMode,
  breathPreset,
  autoMixCues,
  sfxEnabled,
  outroPreset,
  customBreathName,
  customOutroName,
  totalBatchCount,
  uncachedBatchCount,
  batchGenProgress,
  previewingCharId,
  syncingCharId,
  focusMode = false,
  onSelectEpisode,
  onPlaySegment,
  onTogglePlayPause,
  onStopAudio,
  onUpdateStory,
  onPreviewCharacter,
  onRegenerateCharacterAudio,
  onSelectBreathPreset,
  onToggleAutoMixCue,
  onToggleSfxEnabled,
  onSelectOutroPreset,
  onUploadCustomBreath,
  onUploadCustomOutro,
  onPreSynthesizeEpisode,
  onCancelBatchGeneration,
  onOpenRadioWrap,
}: ReaderViewProps) {
  const [editingSegmentId, setEditingSegmentId] = useState<string | null>(null);
  const [showBreathCues, setShowBreathCues] = useState<boolean>(true);
  const [showAudioSettings, setShowAudioSettings] = useState<boolean>(false);
  const [audioSettingsTab, setAudioSettingsTab] = useState<"break" | "outro">("break");
  const [showCastPanel, setShowCastPanel] = useState<boolean>(false);
  const audioSettingsRef = useRef<HTMLDivElement | null>(null);
  const castMenuRef = useRef<HTMLDivElement | null>(null);
  const customBreathInputRef = useRef<HTMLInputElement | null>(null);
  const customOutroInputRef = useRef<HTMLInputElement | null>(null);
  const replaceBreakInputRef = useRef<HTMLInputElement | null>(null);
  const replaceOutroInputRef = useRef<HTMLInputElement | null>(null);
  const pendingReplaceBreakIdRef = useRef<BuiltinBreakCueId | null>(null);
  const pendingReplaceOutroIdRef = useRef<BuiltinOutroId | null>(null);
  const [breakOverrides, setBreakOverrides] = useState<
    Record<string, BuiltinBreakOverrideMeta>
  >(() => listBuiltinBreakOverrides());
  const [outroOverrides, setOutroOverrides] = useState<
    Record<string, BuiltinOutroOverrideMeta>
  >(() => listBuiltinOutroOverrides());
  const [busyBreakCueId, setBusyBreakCueId] = useState<BuiltinBreakCueId | null>(
    null
  );
  const [busyOutroId, setBusyOutroId] = useState<BuiltinOutroId | null>(null);
  const [breakMenuFeedback, setBreakMenuFeedback] = useState<string | null>(null);
  const [outroMenuFeedback, setOutroMenuFeedback] = useState<string | null>(null);
  const [playingOutroId, setPlayingOutroId] = useState<OutroPresetId | null>(null);
  const [rebalanceToast, setRebalanceToast] = useState<boolean>(false);
  const [isEditingTitle, setIsEditingTitle] = useState<boolean>(false);
  const [titleInput, setTitleInput] = useState<string>(story.title);
  const [authorInput, setAuthorInput] = useState<string>(story.author);

  // Episode management states
  const [isEditingEpTitle, setIsEditingEpTitle] = useState<boolean>(false);
  const [epTitleInput, setEpTitleInput] = useState<string>(activeEpisode.title);
  const [confirmDeleteEp, setConfirmDeleteEp] = useState<boolean>(false);

  // Edit full episode content drawer states
  const [showEditEpContent, setShowEditEpContent] = useState<boolean>(false);
  const [editEpRawText, setEditEpRawText] = useState<string>("");
  const [editEpError, setEditEpError] = useState<string | null>(null);
  const [editEpProgress, setEditEpProgress] = useState<LiveAnalyzeProgress | null>(
    null
  );

  // English pronunciation & AI phonetic dictionary drawer states
  const [showEnglishPanel, setShowEnglishPanel] = useState<boolean>(false);
  const [newTermInput, setNewTermInput] = useState<string>("");
  const [newReadingInput, setNewReadingInput] = useState<string>("");
  const [isScanningEnglish, setIsScanningEnglish] = useState<boolean>(false);
  const [englishScanNote, setEnglishScanNote] = useState<string | null>(null);

  // Sound Effects (SFX) states
  const [isSuggestingSfx, setIsSuggestingSfx] = useState<boolean>(false);
  const [sfxNotice, setSfxNotice] = useState<string | null>(null);
  const [customSfxList, setCustomSfxList] = useState<CustomSfxEntry[]>(() =>
    listCustomSfxEntries()
  );
  const [customSfxFolders, setCustomSfxFolders] = useState<CustomSfxFolder[]>(() =>
    listCustomSfxFolders()
  );
  const [builtinSfxOverrides, setBuiltinSfxOverrides] = useState<
    Record<string, BuiltinSfxOverrideMeta>
  >(() => listBuiltinSfxOverrides());
  const [uploadingSfxSegmentId, setUploadingSfxSegmentId] = useState<string | null>(
    null
  );
  const [sfxUploadError, setSfxUploadError] = useState<string | null>(null);
  const [sfxCategoryTab, setSfxCategoryTab] = useState<SfxFolderId | "custom">(
    "nature"
  );
  const [sfxSearchQuery, setSfxSearchQuery] = useState<string>("");
  const customSfxInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSfxUploadSegIdRef = useRef<string | null>(null);

  useEffect(() => {
    const syncSfxLibrary = () => {
      setCustomSfxList(listCustomSfxEntries());
      setCustomSfxFolders(listCustomSfxFolders());
      setBuiltinSfxOverrides(listBuiltinSfxOverrides());
    };
    window.addEventListener(SFX_LIBRARY_CHANGED_EVENT, syncSfxLibrary);
    return () =>
      window.removeEventListener(SFX_LIBRARY_CHANGED_EVENT, syncSfxLibrary);
  }, []);

  // Add Episode drawer states
  const [showAddEpisode, setShowAddEpisode] = useState<boolean>(false);
  const [newEpTitle, setNewEpTitle] = useState<string>("");
  const [newEpRawText, setNewEpRawText] = useState<string>("");
  const [splitNewEpChapters, setSplitNewEpChapters] = useState<boolean>(true);
  const [addEpError, setAddEpError] = useState<string | null>(null);
  const [addEpProgress, setAddEpProgress] = useState<LiveAnalyzeProgress | null>(
    null
  );

  const segmentRefs = useRef<Record<string, HTMLElement | null>>({});
  const heroParallaxRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const addEpFileRef = useRef<HTMLInputElement | null>(null);
  const editEpFileRef = useRef<HTMLInputElement | null>(null);
  const addEpAbortRef = useRef<AbortController | null>(null);
  const editEpAbortRef = useRef<AbortController | null>(null);
  const addEpTimingRef = useRef<{ startedAt: number; estimatedEndAt: number } | null>(
    null
  );
  const editEpTimingRef = useRef<{ startedAt: number; estimatedEndAt: number } | null>(
    null
  );

  const safeCharacters = Array.isArray(story.characters) ? story.characters : [];
  const safeEpisodes = Array.isArray(story.episodes) ? story.episodes : [];
  const safeSegments = Array.isArray(activeEpisode?.segments)
    ? activeEpisode.segments
    : [];

  const activeEpisodeIndex = Math.max(
    0,
    safeEpisodes.findIndex((ep) => ep.id === activeEpisode.id)
  );
  const nextEpisode =
    activeEpisodeIndex + 1 < safeEpisodes.length
      ? safeEpisodes[activeEpisodeIndex + 1]
      : null;

  useEffect(() => {
    setTitleInput(story.title);
    setAuthorInput(story.author);
    setIsEditingTitle(false);
    setShowAddEpisode(false);
    setShowEditEpContent(false);
  }, [story.id, story.title, story.author]);

  useEffect(() => {
    setEpTitleInput(activeEpisode.title);
    setIsEditingEpTitle(false);
    setConfirmDeleteEp(false);
    setEditingSegmentId(null);
    setShowEditEpContent(false);
    setEditEpError(null);
    setSfxNotice(null);
    setSfxUploadError(null);
  }, [activeEpisode.id, activeEpisode.title]);

  useEffect(() => {
    if (!isPlaying) return;
    const seg = safeSegments[activeIndex];
    if (!seg) return;
    const el = segmentRefs.current[seg.id];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [activeIndex, isPlaying, safeSegments]);

  // Subtle zero-rerender scroll parallax for Hero acoustic backdrop
  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let rafId = 0;
    const syncParallax = () => {
      rafId = 0;
      const el = heroParallaxRef.current;
      if (!el) return;
      const offset = Math.min(26, Math.max(0, (window.scrollY || 0) * 0.12));
      el.style.setProperty("--hero-parallax", `${offset.toFixed(1)}px`);
    };

    const handleScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(syncParallax);
      }
    };

    syncParallax();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Live countdown ticker while adding & casting a new episode
  useEffect(() => {
    if (!addEpProgress?.active) return;
    const interval = window.setInterval(() => {
      const meta = addEpTimingRef.current;
      if (!meta) return;
      const now = Date.now();
      const elapsedSeconds = Math.max(0, Math.floor((now - meta.startedAt) / 1000));
      const remainingSeconds = Math.max(
        0,
        Math.ceil((meta.estimatedEndAt - now) / 1000)
      );
      setAddEpProgress((prev) => {
        if (!prev?.active) return prev;
        const totalWindow = Math.max(1000, meta.estimatedEndAt - meta.startedAt);
        const timeRatio = Math.min(0.92, (now - meta.startedAt) / totalWindow);
        const nextPercent = Math.max(prev.percent, Math.round(timeRatio * 94));
        return {
          ...prev,
          elapsedSeconds,
          remainingSeconds,
          percent: Math.min(95, nextPercent),
        };
      });
    }, 500);
    return () => window.clearInterval(interval);
  }, [addEpProgress?.active]);

  // Live countdown ticker while editing & re-casting the active episode
  useEffect(() => {
    if (!editEpProgress?.active) return;
    const interval = window.setInterval(() => {
      const meta = editEpTimingRef.current;
      if (!meta) return;
      const now = Date.now();
      const elapsedSeconds = Math.max(0, Math.floor((now - meta.startedAt) / 1000));
      const remainingSeconds = Math.max(
        0,
        Math.ceil((meta.estimatedEndAt - now) / 1000)
      );
      setEditEpProgress((prev) => {
        if (!prev?.active) return prev;
        const totalWindow = Math.max(1000, meta.estimatedEndAt - meta.startedAt);
        const timeRatio = Math.min(0.92, (now - meta.startedAt) / totalWindow);
        const nextPercent = Math.max(prev.percent, Math.round(timeRatio * 94));
        return {
          ...prev,
          elapsedSeconds,
          remainingSeconds,
          percent: Math.min(95, nextPercent),
        };
      });
    }, 500);
    return () => window.clearInterval(interval);
  }, [editEpProgress?.active]);

  useEffect(() => {
    return () => {
      addEpAbortRef.current?.abort();
      editEpAbortRef.current?.abort();
    };
  }, []);

  const charMap = new Map<string, Character>(
    safeCharacters.map((c) => [c.id, c])
  );
  const fallbackChar = safeCharacters[0];

  // Count total lines per character across ALL episodes in the shared project
  const segmentCountByChar: Record<string, number> = {};
  safeEpisodes.forEach((ep) => {
    (ep.segments || []).forEach((seg) => {
      segmentCountByChar[seg.characterId] =
        (segmentCountByChar[seg.characterId] || 0) + 1;
    });
  });

  // Pre-export TTS readiness forecast for the active episode (counted in merged AI batches)
  const readyCount = safeSegments.filter((s) => cachedSegmentIds.has(s.id)).length;
  const episodeTtsEstimate = useMemo(
    () => estimateTtsForUncachedSegments(uncachedBatchCount),
    [uncachedBatchCount]
  );

  // Chapter detection & pre-action estimate inside the Add Episode drawer
  const newEpDetectedChapters = useMemo(
    () => detectChaptersFromText(newEpRawText),
    [newEpRawText]
  );
  const newEpHasMulti = newEpDetectedChapters.length >= 2;
  const effectiveNewEpisodes = useMemo(() => {
    if (newEpHasMulti && splitNewEpChapters) return newEpDetectedChapters;
    const trimmed = newEpRawText.trim();
    if (!trimmed) return [];
    return [
      {
        title: newEpTitle.trim() || `Tập ${safeEpisodes.length + 1}`,
        rawText: trimmed,
        wordCount: trimmed.split(/\s+/).length,
      },
    ];
  }, [
    newEpDetectedChapters,
    newEpHasMulti,
    newEpRawText,
    newEpTitle,
    safeEpisodes.length,
    splitNewEpChapters,
  ]);

  const newEpEstimate = useMemo(
    () =>
      estimateConversion({
        rawText: newEpRawText,
        episodeCount: Math.max(1, effectiveNewEpisodes.length),
        readingPace: story.readingPace,
      }),
    [newEpRawText, effectiveNewEpisodes.length, story.readingPace]
  );

  const editEpEstimate = useMemo(
    () =>
      estimateConversion({
        rawText: editEpRawText,
        episodeCount: 1,
        readingPace: story.readingPace,
      }),
    [editEpRawText, story.readingPace]
  );

  const currentEnglishMode: EnglishHandlingMode = story.englishMode || "bilingual";
  const pronunciationDict: PronunciationEntry[] = Array.isArray(
    story.pronunciationDict
  )
    ? story.pronunciationDict
    : [];

  const detectedEnglishTerms = useMemo(() => {
    const joined = safeSegments.map((s) => s.text).join("\n");
    return detectEnglishTermsInText(joined);
  }, [safeSegments]);

  const handleChangeEnglishMode = (mode: EnglishHandlingMode) => {
    onUpdateStory((prev) => ({
      ...prev,
      englishMode: mode,
      updatedAt: Date.now(),
    }));
  };

  const handleAddPronunciationEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const term = newTermInput.trim();
    const reading = newReadingInput.trim();
    if (!term || !reading) return;
    onUpdateStory((prev) => {
      const existing = Array.isArray(prev.pronunciationDict)
        ? prev.pronunciationDict
        : [];
      const filtered = existing.filter(
        (item) => item.term.toLowerCase() !== term.toLowerCase()
      );
      return {
        ...prev,
        pronunciationDict: [{ term, reading }, ...filtered],
        updatedAt: Date.now(),
      };
    });
    setNewTermInput("");
    setNewReadingInput("");
    setEnglishScanNote(null);
  };

  const handleRemovePronunciationEntry = (term: string) => {
    onUpdateStory((prev) => ({
      ...prev,
      pronunciationDict: (prev.pronunciationDict || []).filter(
        (item) => item.term.toLowerCase() !== term.toLowerCase()
      ),
      updatedAt: Date.now(),
    }));
  };

  const handleUpdatePronunciationReading = (term: string, nextReading: string) => {
    onUpdateStory((prev) => ({
      ...prev,
      pronunciationDict: (prev.pronunciationDict || []).map((item) =>
        item.term.toLowerCase() === term.toLowerCase()
          ? { ...item, reading: nextReading }
          : item
      ),
      updatedAt: Date.now(),
    }));
  };

  const handleClearPronunciationDict = () => {
    onUpdateStory((prev) => ({
      ...prev,
      pronunciationDict: [],
      updatedAt: Date.now(),
    }));
    setEnglishScanNote(null);
  };

  const handleTestPronunciationReading = (reading: string) => {
    const narrator =
      safeCharacters.find((c) => c.role === "narrator") || safeCharacters[0];
    if (!narrator || !reading.trim()) return;
    speakWithBrowserTts({
      text: reading.trim(),
      character: narrator,
      readingPace: story.readingPace,
      playbackRate: 1.0,
      englishMode: "original",
      pronunciationDict: [],
    });
  };

  const handleAiPhoneticScan = async () => {
    const sourceText = safeSegments.map((s) => s.text).join("\n");
    if (!sourceText.trim()) return;
    setIsScanningEnglish(true);
    setEnglishScanNote(null);
    try {
      const entries = await generatePhoneticDictApi(sourceText);
      if (entries.length === 0) {
        setEnglishScanNote(
          "AI không phát hiện từ tiếng Anh hay tên nước ngoài nào cần phiên âm trong tập này."
        );
      } else {
        onUpdateStory((prev) => {
          const existing = Array.isArray(prev.pronunciationDict)
            ? prev.pronunciationDict
            : [];
          const map = new Map<string, PronunciationEntry>();
          existing.forEach((item) => map.set(item.term.toLowerCase(), item));
          entries.forEach((item) => map.set(item.term.toLowerCase(), item));
          return {
            ...prev,
            englishMode: "phonetic",
            pronunciationDict: Array.from(map.values()),
            updatedAt: Date.now(),
          };
        });
        setEnglishScanNote(
          `AI đã thêm ${entries.length} từ tiếng Anh vào Từ điển phát âm và bật chế độ Phiên âm tiếng Việt.`
        );
      }
    } catch (err) {
      setEnglishScanNote(
        err instanceof Error
          ? err.message
          : "Không thể gọi AI phiên âm lúc này. Bạn vẫn có thể thêm thủ công bên dưới."
      );
    } finally {
      setIsScanningEnglish(false);
    }
  };

  const reconstructTextFromSegments = () =>
    safeSegments
      .map((s) =>
        s.text
          .replace(/<(?:breath|sigh|laugh|gasp)>/gi, "")
          .replace(/\s+/g, " ")
          .trim()
      )
      .filter(Boolean)
      .join("\n\n");

  const handleToggleEditEpContent = () => {
    if (showEditEpContent) {
      setShowEditEpContent(false);
      setEditEpError(null);
      return;
    }
    setShowAddEpisode(false);
    setConfirmDeleteEp(false);
    setIsEditingEpTitle(false);
    const initialText =
      activeEpisode.rawText?.trim() || reconstructTextFromSegments();
    setEditEpRawText(initialText);
    setEditEpError(null);
    setShowEditEpContent(true);
  };

  const handleEditEpFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      if (content.trim()) {
        setEditEpRawText(content.trim());
        setEditEpError(null);
      }
    };
    reader.readAsText(file, "utf-8");
    e.target.value = "";
  };

  const handleCancelEditEpContent = () => {
    editEpAbortRef.current?.abort();
    editEpAbortRef.current = null;
    editEpTimingRef.current = null;
    setEditEpProgress(null);
  };

  const handleRecastActiveEpisodeWithAI = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = editEpRawText.trim();
    if (cleaned.length < 10) {
      setEditEpError("Nội dung tập cần dài tối thiểu 10 ký tự để phân vai lại.");
      return;
    }

    const controller = new AbortController();
    editEpAbortRef.current = controller;
    setEditEpError(null);

    const chunksCount = splitTextForAnalysis(cleaned).length;
    const startedAt = Date.now();
    const initialEstimateMs = Math.max(4000, editEpEstimate.analyzeMidSeconds * 1000);
    editEpTimingRef.current = {
      startedAt,
      estimatedEndAt: startedAt + initialEstimateMs,
    };

    setEditEpProgress({
      active: true,
      currentEpisode: 1,
      totalEpisodes: 1,
      stageLabel:
        chunksCount > 1
          ? `Đang phân vai lại ${activeEpisode.title} · Phần 1/${chunksCount}...`
          : `Đang phân vai lại ${activeEpisode.title} · Giữ nguyên Sổ Nhân Vật...`,
      percent: 6,
      elapsedSeconds: 0,
      remainingSeconds: Math.ceil(initialEstimateMs / 1000),
    });

    try {
      let measuredMs = 0;
      const result = await analyzeEpisodeWithChunking({
        rawText: cleaned,
        title: story.title,
        author: story.author,
        readingPace: story.readingPace,
        episodeTitle: activeEpisode.title,
        existingCharacters: safeCharacters,
        signal: controller.signal,
        onChunkStart: (chunkIdx, totalChunks) => {
          const basePct = Math.round((chunkIdx / Math.max(1, totalChunks)) * 88) + 6;
          setEditEpProgress((prev) =>
            prev
              ? {
                  ...prev,
                  percent: Math.max(prev.percent, basePct),
                  stageLabel:
                    totalChunks > 1
                      ? `Đang phân vai lại ${activeEpisode.title} · Phần ${chunkIdx + 1}/${totalChunks}...`
                      : `Đang phân vai lại ${activeEpisode.title} · Giữ nguyên Sổ Nhân Vật...`,
                }
              : prev
          );
        },
        onChunkComplete: (chunkIdx, totalChunks, durationMs) => {
          measuredMs += durationMs;
          const remaining = totalChunks - (chunkIdx + 1);
          if (remaining > 0) {
            const avg = measuredMs / (chunkIdx + 1);
            editEpTimingRef.current = {
              startedAt,
              estimatedEndAt: Date.now() + Math.round(remaining * avg),
            };
          }
        },
      });

      if (controller.signal.aborted) return;

      onStopAudio();
      onUpdateStory((prev) => ({
        ...prev,
        characters: result.characters,
        episodes: prev.episodes.map((ep) =>
          ep.id === activeEpisode.id
            ? {
                ...ep,
                rawText: cleaned,
                segments: result.segments,
                updatedAt: Date.now(),
              }
            : ep
        ),
        updatedAt: Date.now(),
      }));

      setShowEditEpContent(false);
      editEpTimingRef.current = null;
      setEditEpProgress(null);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        setEditEpProgress(null);
        return;
      }
      editEpTimingRef.current = null;
      setEditEpProgress(null);
      setEditEpError(
        err instanceof Error
          ? err.message
          : "Không thể phân vai lại tập này lúc này. Vui lòng thử lại."
      );
    } finally {
      editEpAbortRef.current = null;
    }
  };

  const handleUpdateActiveEpisodeManual = () => {
    const cleaned = editEpRawText.trim();
    if (cleaned.length < 5) {
      setEditEpError("Vui lòng nhập ít nhất một đoạn văn bản.");
      return;
    }
    const paragraphs = cleaned
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length === 0) {
      setEditEpError("Vui lòng nhập nội dung hợp lệ.");
      return;
    }

    const narratorId =
      safeCharacters.find((c) => c.role === "narrator")?.id ||
      safeCharacters[0]?.id ||
      "narrator";
    const now = Date.now();
    const updatedSegments: ScriptSegment[] = rebalanceSegmentsPauses(
      paragraphs.map((text, idx) => {
        const existing = safeSegments[idx];
        return {
          id: existing?.id || `seg_${now}_${idx}`,
          characterId: existing?.characterId || narratorId,
          text,
          emotion: existing?.emotion || "Tự nhiên, truyền cảm",
          pauseAfterMs: existing?.pauseAfterMs || 120,
        };
      }),
      story.readingPace
    );

    onStopAudio();
    updateActiveEpisode((ep) => ({
      ...ep,
      rawText: cleaned,
      segments: updatedSegments,
      updatedAt: now,
    }));
    setShowEditEpContent(false);
    setEditEpError(null);
  };

  const updateActiveEpisode = (updater: (ep: Episode) => Episode) => {
    onUpdateStory((prev) => ({
      ...prev,
      episodes: prev.episodes.map((ep) =>
        ep.id === activeEpisode.id ? updater(ep) : ep
      ),
      updatedAt: Date.now(),
    }));
  };

  const handlePaceChange = (pace: ReadingPace) => {
    onUpdateStory((prev) => ({
      ...prev,
      readingPace: pace,
      updatedAt: Date.now(),
    }));
  };

  useEffect(() => {
    if (!showAudioSettings && !showCastPanel) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        showAudioSettings &&
        audioSettingsRef.current &&
        !audioSettingsRef.current.contains(target)
      ) {
        setShowAudioSettings(false);
      }
      if (
        showCastPanel &&
        castMenuRef.current &&
        !castMenuRef.current.contains(target)
      ) {
        setShowCastPanel(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowAudioSettings(false);
        setShowCastPanel(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showAudioSettings, showCastPanel]);

  useEffect(() => {
    const onChanged = () => {
      setBreakOverrides(listBuiltinBreakOverrides());
    };
    window.addEventListener(BREATH_LIBRARY_CHANGED_EVENT, onChanged);
    return () =>
      window.removeEventListener(BREATH_LIBRARY_CHANGED_EVENT, onChanged);
  }, []);

  useEffect(() => {
    if (!breakMenuFeedback) return;
    const t = window.setTimeout(() => setBreakMenuFeedback(null), 3800);
    return () => window.clearTimeout(t);
  }, [breakMenuFeedback]);

  const handleTriggerReplaceBreakCue = (cueId: BuiltinBreakCueId) => {
    pendingReplaceBreakIdRef.current = cueId;
    if (replaceBreakInputRef.current) {
      replaceBreakInputRef.current.value = "";
      replaceBreakInputRef.current.click();
    }
  };

  const handleReplaceBreakCueFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    const cueId = pendingReplaceBreakIdRef.current;
    e.target.value = "";
    pendingReplaceBreakIdRef.current = null;
    if (!file || !cueId) return;

    setBusyBreakCueId(cueId);
    setBreakMenuFeedback(null);
    try {
      const meta = await replaceBuiltinBreakCueFile(cueId, file);
      setBreakOverrides(listBuiltinBreakOverrides());
      const label =
        BREATH_PRESET_OPTIONS.find((o) => o.id === cueId)?.label || cueId;
      setBreakMenuFeedback(`Đã thay “${label}” (${meta.durationSec}s).`);
      playLiveBreathCue({
        pauseMs: cueId === "sip-water" ? 900 : 700,
        preset: cueId,
        tone: "warm",
        seed: Date.now(),
      });
    } catch (err) {
      setBreakMenuFeedback(
        err instanceof Error ? err.message : "Không thể thay tệp âm nghỉ."
      );
    } finally {
      setBusyBreakCueId(null);
    }
  };

  const handleRestoreBreakCue = async (cueId: BuiltinBreakCueId) => {
    setBusyBreakCueId(cueId);
    try {
      await restoreBuiltinBreakCue(cueId);
      setBreakOverrides(listBuiltinBreakOverrides());
      const label =
        BREATH_PRESET_OPTIONS.find((o) => o.id === cueId)?.label || cueId;
      setBreakMenuFeedback(`Đã khôi phục âm gốc “${label}”.`);
    } finally {
      setBusyBreakCueId(null);
    }
  };

  const activeAutoMixCount =
    Number(autoMixCues.breath) +
    Number(autoMixCues.pageTurn) +
    Number(autoMixCues.sipWater);

  const isBreakAudioActive =
    breathPreset !== "off" &&
    (breathPreset !== "auto-mix" || activeAutoMixCount > 0);

  useEffect(() => {
    const onOutroChanged = () => {
      setOutroOverrides(listBuiltinOutroOverrides());
    };
    window.addEventListener(OUTRO_LIBRARY_CHANGED_EVENT, onOutroChanged);
    return () => {
      window.removeEventListener(OUTRO_LIBRARY_CHANGED_EVENT, onOutroChanged);
      stopLiveOutro();
    };
  }, []);

  useEffect(() => {
    if (!outroMenuFeedback) return;
    const t = window.setTimeout(() => setOutroMenuFeedback(null), 3800);
    return () => window.clearTimeout(t);
  }, [outroMenuFeedback]);

  const handleToggleOutroPreview = (preset: OutroPresetId) => {
    if (preset === "off") return;
    if (playingOutroId === preset) {
      stopLiveOutro();
      setPlayingOutroId(null);
      return;
    }
    setPlayingOutroId(preset);
    playLiveOutroPreview(preset, {
      onEnded: () => {
        setPlayingOutroId((prev) => (prev === preset ? null : prev));
      },
    });
  };

  const handleTriggerReplaceOutro = (outroId: BuiltinOutroId) => {
    pendingReplaceOutroIdRef.current = outroId;
    if (replaceOutroInputRef.current) {
      replaceOutroInputRef.current.value = "";
      replaceOutroInputRef.current.click();
    }
  };

  const handleReplaceOutroFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    const outroId = pendingReplaceOutroIdRef.current;
    e.target.value = "";
    pendingReplaceOutroIdRef.current = null;
    if (!file || !outroId) return;

    setBusyOutroId(outroId);
    setOutroMenuFeedback(null);
    try {
      const meta = await replaceBuiltinOutroFile(outroId, file);
      setOutroOverrides(listBuiltinOutroOverrides());
      const label =
        OUTRO_MUSIC_OPTIONS.find((o) => o.id === outroId)?.label || outroId;
      setOutroMenuFeedback(`Đã thay “${label}” (${meta.durationSec}s).`);
      setPlayingOutroId(outroId);
      playLiveOutroPreview(outroId, {
        onEnded: () => setPlayingOutroId((prev) => (prev === outroId ? null : prev)),
      });
    } catch (err) {
      setOutroMenuFeedback(
        err instanceof Error ? err.message : "Không thể thay tệp nhạc kết."
      );
    } finally {
      setBusyOutroId(null);
    }
  };

  const handleRestoreOutro = async (outroId: BuiltinOutroId) => {
    setBusyOutroId(outroId);
    try {
      await restoreBuiltinOutro(outroId);
      setOutroOverrides(listBuiltinOutroOverrides());
      if (playingOutroId === outroId) {
        stopLiveOutro();
        setPlayingOutroId(null);
      }
      const label =
        OUTRO_MUSIC_OPTIONS.find((o) => o.id === outroId)?.label || outroId;
      setOutroMenuFeedback(`Đã khôi phục nhạc gốc “${label}”.`);
    } finally {
      setBusyOutroId(null);
    }
  };

  const activeOutroLabel = useMemo(() => {
    if (outroPreset === "custom" && customOutroName) {
      return customOutroName.replace(/\.[^.]+$/, "").slice(0, 14);
    }
    return getOutroPresetLabel(outroPreset);
  }, [outroPreset, customOutroName]);

  const activeBreathLabel = (() => {
    if (breathPreset === "off") return "Tắt";
    if (breathPreset === "auto-mix") {
      if (activeAutoMixCount === 3) return "Luân phiên";
      if (activeAutoMixCount === 0) return "Tắt";
      const parts: string[] = [];
      if (autoMixCues.breath) parts.push("Lấy hơi");
      if (autoMixCues.pageTurn) parts.push("Lật trang");
      if (autoMixCues.sipWater) parts.push("Uống nước");
      return parts.join(" · ");
    }
    if (breathPreset === "custom") {
      return customBreathName
        ? customBreathName.replace(/\.[^.]+$/, "").slice(0, 14)
        : "Tệp riêng";
    }
    return (
      BREATH_PRESET_OPTIONS.find((o) => o.id === breathPreset)?.label ||
      "Hít hơi nhẹ"
    );
  })();

  const handleSaveProjectMeta = () => {
    onUpdateStory((prev) => ({
      ...prev,
      title: titleInput.trim() || prev.title,
      author: authorInput.trim() || "Bản thảo cá nhân",
      updatedAt: Date.now(),
    }));
    setIsEditingTitle(false);
  };

  const handleSaveEpisodeTitle = () => {
    const clean = epTitleInput.trim();
    if (clean) {
      updateActiveEpisode((ep) => ({
        ...ep,
        title: clean,
        updatedAt: Date.now(),
      }));
    }
    setIsEditingEpTitle(false);
  };

  const handleMoveEpisode = (direction: -1 | 1) => {
    const targetIdx = activeEpisodeIndex + direction;
    if (targetIdx < 0 || targetIdx >= safeEpisodes.length) return;
    onUpdateStory((prev) => {
      const nextEps = [...prev.episodes];
      const [moved] = nextEps.splice(activeEpisodeIndex, 1);
      nextEps.splice(targetIdx, 0, moved);
      return { ...prev, episodes: nextEps, updatedAt: Date.now() };
    });
  };

  const handleDeleteActiveEpisode = () => {
    if (safeEpisodes.length <= 1) return;
    const remaining = safeEpisodes.filter((ep) => ep.id !== activeEpisode.id);
    const nextActiveId =
      remaining[Math.min(activeEpisodeIndex, remaining.length - 1)]?.id ||
      remaining[0].id;
    onUpdateStory((prev) => ({
      ...prev,
      episodes: remaining,
      activeEpisodeId: nextActiveId,
      updatedAt: Date.now(),
    }));
    setConfirmDeleteEp(false);
  };

  const handleAddEpFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      if (content.trim()) {
        setNewEpRawText(content.trim());
        if (!newEpTitle.trim()) {
          setNewEpTitle(file.name.replace(/\.(txt|md)$/i, ""));
        }
        setAddEpError(null);
      }
    };
    reader.readAsText(file, "utf-8");
    e.target.value = "";
  };

  const handleCancelAddEpisode = () => {
    addEpAbortRef.current?.abort();
    addEpAbortRef.current = null;
    addEpTimingRef.current = null;
    setAddEpProgress(null);
  };

  const handleAddEpisodesWithAI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newEpRawText.trim().length < 10 || effectiveNewEpisodes.length === 0) {
      setAddEpError("Vui lòng nhập nội dung tập mới dài tối thiểu 10 ký tự.");
      return;
    }

    const controller = new AbortController();
    addEpAbortRef.current = controller;
    setAddEpError(null);

    const totalNew = effectiveNewEpisodes.length;
    const startedAt = Date.now();
    const initialEstimateMs = Math.max(4000, newEpEstimate.analyzeMidSeconds * 1000);
    addEpTimingRef.current = {
      startedAt,
      estimatedEndAt: startedAt + initialEstimateMs,
    };

    setAddEpProgress({
      active: true,
      currentEpisode: 1,
      totalEpisodes: totalNew,
      stageLabel:
        totalNew > 1
          ? `Đang phân vai tập mới 1/${totalNew} · Giữ nguyên Sổ Nhân Vật...`
          : "Đang phân vai tập mới & đối chiếu Sổ Nhân Vật...",
      percent: 6,
      elapsedSeconds: 0,
      remainingSeconds: Math.ceil(initialEstimateMs / 1000),
    });

    try {
      let runningCharacters = [...safeCharacters];
      const createdEpisodes: Episode[] = [];
      const totalChunks = effectiveNewEpisodes.reduce(
        (sum, item) => sum + splitTextForAnalysis(item.rawText).length,
        0
      );
      let completedChunks = 0;
      let measuredChunkMs = 0;

      for (let i = 0; i < totalNew; i++) {
        if (controller.signal.aborted) return;
        const item = effectiveNewEpisodes[i];

        const result = await analyzeEpisodeWithChunking({
          rawText: item.rawText,
          title: story.title,
          author: story.author,
          readingPace: story.readingPace,
          episodeTitle: item.title,
          existingCharacters: runningCharacters,
          signal: controller.signal,
          onChunkStart: (chunkIdx, epChunks) => {
            const basePct =
              Math.round((completedChunks / Math.max(1, totalChunks)) * 90) + 5;
            const suffix = epChunks > 1 ? ` · Phần ${chunkIdx + 1}/${epChunks}` : "";
            setAddEpProgress((prev) =>
              prev
                ? {
                    ...prev,
                    currentEpisode: i + 1,
                    percent: Math.max(prev.percent, basePct),
                    stageLabel:
                      totalNew > 1
                        ? `Đang phân vai ${item.title} (${i + 1}/${totalNew})${suffix}...`
                        : `Đang phân vai ${item.title}${suffix} · Dùng chung Sổ Nhân Vật...`,
                  }
                : prev
            );
          },
          onChunkComplete: (_chunkIdx, _epChunks, durationMs) => {
            completedChunks += 1;
            measuredChunkMs += durationMs;
            const remaining = Math.max(0, totalChunks - completedChunks);
            if (remaining > 0) {
              const avg = measuredChunkMs / completedChunks;
              addEpTimingRef.current = {
                startedAt,
                estimatedEndAt: Date.now() + Math.round(remaining * avg),
              };
            }
          },
        });

        runningCharacters = result.characters;

        const now = Date.now();
        createdEpisodes.push({
          id: `ep_${now}_${i + 1}`,
          title: item.title || `Tập ${safeEpisodes.length + i + 1}`,
          rawText: item.rawText,
          segments: result.segments,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (controller.signal.aborted) return;

      onUpdateStory((prev) => ({
        ...prev,
        characters: runningCharacters,
        episodes: [...prev.episodes, ...createdEpisodes],
        activeEpisodeId: createdEpisodes[0].id,
        updatedAt: Date.now(),
      }));

      setNewEpTitle("");
      setNewEpRawText("");
      setShowAddEpisode(false);
      addEpTimingRef.current = null;
      setAddEpProgress(null);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        setAddEpProgress(null);
        return;
      }
      addEpTimingRef.current = null;
      setAddEpProgress(null);
      setAddEpError(
        err instanceof Error
          ? err.message
          : "Không thể phân vai tập mới lúc này. Vui lòng thử lại."
      );
    } finally {
      addEpAbortRef.current = null;
    }
  };

  const handleAddEpisodesManual = () => {
    if (newEpRawText.trim().length < 5 || effectiveNewEpisodes.length === 0) {
      setAddEpError("Vui lòng nhập ít nhất một đoạn nội dung cho tập mới.");
      return;
    }
    const narratorId =
      safeCharacters.find((c) => c.role === "narrator")?.id ||
      safeCharacters[0]?.id ||
      "narrator";
    const now = Date.now();
    const createdEpisodes: Episode[] = effectiveNewEpisodes.map((item, epIdx) => {
      const paragraphs = item.rawText
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
      return {
        id: `ep_${now}_${epIdx + 1}`,
        title: item.title || `Tập ${safeEpisodes.length + epIdx + 1}`,
        rawText: item.rawText,
        segments: rebalanceSegmentsPauses(
          paragraphs.map((text, idx) => ({
            id: `seg_${now}_${epIdx}_${idx}`,
            characterId: narratorId,
            text,
            emotion: "Tự nhiên, truyền cảm",
            pauseAfterMs: 120,
          })),
          story.readingPace
        ),
        createdAt: now,
        updatedAt: now,
      };
    });

    onUpdateStory((prev) => ({
      ...prev,
      episodes: [...prev.episodes, ...createdEpisodes],
      activeEpisodeId: createdEpisodes[0].id,
      updatedAt: Date.now(),
    }));
    setNewEpTitle("");
    setNewEpRawText("");
    setShowAddEpisode(false);
    setAddEpError(null);
  };

  const handleUpdateSegment = (
    segmentId: string,
    patch: Partial<ScriptSegment>
  ) => {
    updateActiveEpisode((ep) => ({
      ...ep,
      segments: ep.segments.map((s) =>
        s.id === segmentId ? { ...s, ...patch } : s
      ),
      updatedAt: Date.now(),
    }));
  };

  const handleInsertSegmentAfter = (afterIndex: number) => {
    const narrator =
      safeCharacters.find((c) => c.role === "narrator") || safeCharacters[0];
    const newSeg: ScriptSegment = {
      id: `seg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      characterId: narrator?.id || "narrator",
      text: "",
      emotion: "Tự nhiên, truyền cảm",
      pauseAfterMs: 120,
    };
    updateActiveEpisode((ep) => {
      const next = [...ep.segments];
      next.splice(afterIndex + 1, 0, newSeg);
      return { ...ep, segments: next, updatedAt: Date.now() };
    });
    setEditingSegmentId(newSeg.id);
  };

  const effectivePauseSchedule = useMemo(
    () =>
      computeNaturalPauseSchedule(safeSegments, story.readingPace, {
        engineTailOffsetMs: 0,
        respectManualExtremes: true,
        sfxEnabled,
        breathPreset,
        autoMixCues,
      }),
    [safeSegments, story.readingPace, sfxEnabled, breathPreset, autoMixCues]
  );

  const handleRebalanceEpisodePauses = () => {
    if (safeSegments.length === 0) return;
    updateActiveEpisode((ep) => ({
      ...ep,
      segments: rebalanceSegmentsPauses(ep.segments, story.readingPace),
      updatedAt: Date.now(),
    }));
    setRebalanceToast(true);
    window.setTimeout(() => setRebalanceToast(false), 2600);
  };

  const sfxSegmentCount = useMemo(
    () => safeSegments.filter((s) => Boolean(s.sfx)).length,
    [safeSegments]
  );

  const handleSuggestEpisodeSfx = async () => {
    if (safeSegments.length === 0 || isSuggestingSfx) return;
    setIsSuggestingSfx(true);
    setSfxNotice(null);
    try {
      const suggestions = await suggestEpisodeSfxApi(
        safeSegments.map((s) => ({ id: s.id, text: s.text }))
      );
      if (suggestions.length === 0) {
        setSfxNotice(
          "AI không thấy đoạn nào miêu tả rõ tiếng động hay âm nền đặc trưng trong tập này. Bạn vẫn có thể gắn thủ công từng đoạn."
        );
        return;
      }

      const bySegmentId = new Map<string, SegmentSfx>();
      suggestions.forEach((item) => {
        bySegmentId.set(item.segmentId, item.sfx);
      });

      updateActiveEpisode((ep) => ({
        ...ep,
        segments: ep.segments.map((seg) => {
          const suggested = bySegmentId.get(seg.id);
          return suggested ? { ...seg, sfx: suggested } : seg;
        }),
        updatedAt: Date.now(),
      }));

      if (!sfxEnabled) {
        onToggleSfxEnabled(true);
      }

      setSfxNotice(
        `AI đã tự động gắn hiệu ứng tiếng động cho ${suggestions.length} đoạn phù hợp — bấm Nghe thử hoặc chỉnh sửa trên từng đoạn.`
      );
    } catch (err) {
      setSfxNotice(
        err instanceof Error
          ? err.message
          : "Không thể gọi AI gợi ý tiếng động lúc này. Bạn vẫn có thể chọn thủ công trên từng đoạn."
      );
    } finally {
      setIsSuggestingSfx(false);
    }
  };

  const handleClearAllEpisodeSfx = () => {
    updateActiveEpisode((ep) => ({
      ...ep,
      segments: ep.segments.map((seg) =>
        seg.sfx ? { ...seg, sfx: null } : seg
      ),
      updatedAt: Date.now(),
    }));
    setSfxNotice("Đã gỡ toàn bộ hiệu ứng tiếng động trong tập này.");
  };

  const handleSelectSegmentSfx = (segmentId: string, rawValue: string) => {
    setSfxUploadError(null);
    if (!rawValue) {
      handleUpdateSegment(segmentId, { sfx: null });
      return;
    }
    const preset = getSfxPresetById(rawValue as SfxId);
    if (preset) {
      const nextSfx: SegmentSfx = {
        sfxId: preset.id,
        mode: preset.mode,
        timing: preset.defaultTiming,
        level: "medium",
      };
      handleUpdateSegment(segmentId, { sfx: nextSfx });
      void playLiveSfxPreview(nextSfx);
      return;
    }
    const customEntry = customSfxList.find((c) => c.id === rawValue);
    if (customEntry) {
      const nextSfx: SegmentSfx = {
        sfxId: customEntry.id,
        mode: customEntry.mode,
        timing: customEntry.mode === "ambience" ? "start" : "middle",
        level: "medium",
        customName: customEntry.name,
      };
      handleUpdateSegment(segmentId, { sfx: nextSfx });
      void playLiveSfxPreview(nextSfx);
    }
  };

  const handleCustomSfxFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    const targetSegId = pendingSfxUploadSegIdRef.current;
    e.target.value = "";
    if (!file || !targetSegId) return;

    setUploadingSfxSegmentId(targetSegId);
    setSfxUploadError(null);
    try {
      const entry = await importCustomSfxFile(file, "oneshot");
      setCustomSfxList(listCustomSfxEntries());
      const nextSfx: SegmentSfx = {
        sfxId: entry.id,
        mode: entry.mode,
        timing: "start",
        level: "medium",
        customName: entry.name,
      };
      handleUpdateSegment(targetSegId, { sfx: nextSfx });
      void playLiveSfxPreview(nextSfx);
    } catch (err) {
      setSfxUploadError(
        err instanceof Error
          ? err.message
          : "Không thể đọc tệp tiếng động này. Vui lòng thử tệp .mp3 hoặc .wav."
      );
    } finally {
      setUploadingSfxSegmentId(null);
      pendingSfxUploadSegIdRef.current = null;
    }
  };

  useEffect(() => {
    setSfxSearchQuery("");
    if (!editingSegmentId) return;
    const edited = safeSegments.find((s) => s.id === editingSegmentId);
    if (!edited?.sfx) return;
    if (edited.sfx.sfxId.startsWith("custom:")) {
      setSfxCategoryTab("custom");
      return;
    }
    const preset = getSfxPresetById(edited.sfx.sfxId);
    if (preset) {
      setSfxCategoryTab(preset.category);
    }
  }, [editingSegmentId]);

  const handleDeleteSegment = (segmentId: string) => {
    if (safeSegments.length <= 1) return;
    updateActiveEpisode((ep) => ({
      ...ep,
      segments: ep.segments.filter((s) => s.id !== segmentId),
      updatedAt: Date.now(),
    }));
    if (editingSegmentId === segmentId) {
      setEditingSegmentId(null);
    }
  };

  const handleInsertCueAtCursor = (segment: ScriptSegment, token: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      handleUpdateSegment(segment.id, {
        text: `${segment.text}${segment.text.endsWith(" ") ? "" : " "}${token} `,
      });
      return;
    }
    const start = textarea.selectionStart ?? segment.text.length;
    const end = textarea.selectionEnd ?? segment.text.length;
    const before = segment.text.slice(0, start);
    const after = segment.text.slice(end);
    const padLeft = before.length > 0 && !before.endsWith(" ") ? " " : "";
    const padRight = after.length > 0 && !after.startsWith(" ") ? " " : " ";
    const updated = `${before}${padLeft}${token}${padRight}${after}`;
    handleUpdateSegment(segment.id, { text: updated });
    window.requestAnimationFrame(() => {
      const nextPos = start + padLeft.length + token.length + padRight.length;
      textarea.focus();
      textarea.setSelectionRange(nextPos, nextPos);
    });
  };

  const handleAddCharacter = (newChar: Omit<Character, "id">) => {
    const created: Character = {
      ...newChar,
      id: `char_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    };
    onUpdateStory((prev) => ({
      ...prev,
      characters: [...prev.characters, created],
      updatedAt: Date.now(),
    }));
  };

  const handleUpdateCharacter = (updatedChar: Character) => {
    onUpdateStory((prev) => ({
      ...prev,
      characters: prev.characters.map((c) =>
        c.id === updatedChar.id ? updatedChar : c
      ),
      updatedAt: Date.now(),
    }));
  };

  const handleDeleteCharacter = (characterId: string) => {
    const fallbackId =
      safeCharacters.find((c) => c.role === "narrator" && c.id !== characterId)
        ?.id ||
      safeCharacters.find((c) => c.id !== characterId)?.id ||
      "narrator";

    onUpdateStory((prev) => ({
      ...prev,
      characters: prev.characters.filter((c) => c.id !== characterId),
      episodes: prev.episodes.map((ep) => ({
        ...ep,
        segments: ep.segments.map((s) =>
          s.characterId === characterId ? { ...s, characterId: fallbackId } : s
        ),
      })),
      updatedAt: Date.now(),
    }));
  };

  const handleConsolidateMinorCharacters = () => {
    onUpdateStory((prev) => {
      const { characters, episodes, mergedCount } =
        consolidateStoryMinorCharacters(prev.characters, prev.episodes, 2);
      if (mergedCount === 0) return prev;
      return {
        ...prev,
        characters,
        episodes,
        updatedAt: Date.now(),
      };
    });
  };

  const isAddingEpBusy = Boolean(addEpProgress?.active);

  const activeAudioSettingsCount =
    Number(isBreakAudioActive) +
    Number(sfxEnabled) +
    Number(outroPreset !== "off") +
    Number(showBreathCues);

  const activeEpisodeCharIds = useMemo(
    () => new Set(safeSegments.map((s) => s.characterId)),
    [safeSegments]
  );
  const activeEpisodeCastCount = safeCharacters.filter((c) =>
    activeEpisodeCharIds.has(c.id)
  ).length;
  const previewCastChars = useMemo(() => {
    const activeChars = safeCharacters.filter((c) =>
      activeEpisodeCharIds.has(c.id)
    );
    const source = activeChars.length > 0 ? activeChars : safeCharacters;
    return source.slice(0, 3);
  }, [safeCharacters, activeEpisodeCharIds]);

  const readinessPercent =
    safeSegments.length > 0
      ? Math.round((readyCount / safeSegments.length) * 100)
      : 0;

  return (
    <div className="mx-auto max-w-[1180px] px-4 pt-5 pb-16 sm:px-7">
      {/* Cinematic Urban Twilight Hero Banner (hidden in Đọc tập trung mode) */}
      {!focusMode && (
        <header className="relative z-30 mb-5 rounded-2xl border border-[#2C3343]/40 bg-[#181D29] shadow-[0_20px_44px_-24px_rgba(17,21,32,0.58)]">
          {/* Clipped background image + gradient scrim + grain */}
          <div
            ref={heroParallaxRef}
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 overflow-hidden rounded-2xl"
          >
            <img
              src={heroUrbanTwilightImg}
              alt=""
              className="h-[116%] w-full object-cover object-center opacity-85"
              style={{
                transform:
                  "translate3d(0, calc(var(--hero-parallax, 0px) * -0.55), 0)",
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#111521]/92 via-[#191F2E]/74 to-[#141824]/56" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0F131E]/85 via-transparent to-[#0F131E]/45" />
            <div className="archival-paper-grain absolute inset-0 opacity-35 mix-blend-overlay" />
          </div>

          <div className="relative z-10 flex min-h-[188px] flex-col justify-between gap-6 px-5 py-5 sm:px-8 sm:py-6">
            {/* Top row: Unboxed metadata on left + Unified Audio Settings trigger on right */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-white/85 tabular-nums">
                <span className="font-semibold text-[#F2D388]">
                  Trang đọc chính
                </span>
                <span aria-hidden="true" className="text-white/40">
                  ·
                </span>
                <span>
                  {safeEpisodes.length} tập · {safeCharacters.length} nhân vật
                </span>
              </div>

              {/* Unified Cài đặt âm thanh popover */}
              <div ref={audioSettingsRef} className="relative">
                <input
                  ref={replaceBreakInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={handleReplaceBreakCueFile}
                />
                <input
                  ref={replaceOutroInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleReplaceOutroFile}
                  className="hidden"
                />
                <input
                  ref={customBreathInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      onUploadCustomBreath(f);
                    }
                    e.target.value = "";
                  }}
                />
                <input
                  ref={customOutroInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      onUploadCustomOutro(f);
                    }
                    e.target.value = "";
                  }}
                />

                <button
                  type="button"
                  onClick={() => {
                    setShowCastPanel(false);
                    setShowAudioSettings((prev) => !prev);
                  }}
                  aria-expanded={showAudioSettings}
                  title="Cài đặt âm nghỉ, tiếng động AI, nhạc kết và cân chỉnh nhịp nghỉ"
                  className={`liquid-glass-dark inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0 ${
                    showAudioSettings
                      ? "!border-white/45 !bg-[#1B2234]/85 shadow-lg"
                      : "text-white/95"
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#93C5FD]" />
                  <span>Cài đặt âm thanh</span>
                  <span className="rounded-md bg-white/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#F2D388] tabular-nums">
                    {activeAudioSettingsCount} bật
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-white/75 transition-transform duration-200 ${
                      showAudioSettings ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {showAudioSettings && (
                  <div className="liquid-glass-popover animate-dropdown-enter absolute right-0 top-full z-50 mt-2.5 w-[356px] sm:w-[404px] max-w-[92vw] rounded-2xl p-3.5 text-[#1C1917]">
                    {/* Quick Toggles Row */}
                    <div className="space-y-1.5 border-b border-[#E2DCD2] pb-3">
                      <div className="flex items-center justify-between gap-2 px-1 pb-1">
                        <span className="text-xs font-semibold text-[#1C1917]">
                          Cài đặt âm thanh đọc truyện
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAudioSettings(false)}
                          aria-label="Đóng cài đặt âm thanh"
                          className="tactile-press rounded-md p-1 text-[#78716C] hover:bg-[#EFEAE0] hover:text-[#1C1917]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5">
                        {onOpenRadioWrap && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowAudioSettings(false);
                              onOpenRadioWrap();
                            }}
                            className="tactile-press flex items-center justify-between gap-2 rounded-xl border border-[#E2DCD2] bg-white px-3 py-2 text-left hover:border-[#1E3A8A]/45"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Radio className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-[#1C1917]">
                                  Mở đầu & kết tập (radio đêm)
                                </div>
                                <div className="text-[11px] text-[#78716C] truncate">
                                  AI viết lời chào không tiết lộ truyện · ghép .wav
                                </div>
                              </div>
                            </div>
                            <span className="text-[11px] font-medium text-[#1E3A8A] whitespace-nowrap shrink-0">
                              {activeEpisode.radioWrap?.introEnabled ||
                              activeEpisode.radioWrap?.outroEnabled
                                ? "Đang bật"
                                : "Thiết lập"}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={sfxEnabled}
                          onClick={() => onToggleSfxEnabled(!sfxEnabled)}
                          className="tactile-press flex items-center justify-between gap-2 rounded-xl border border-[#E2DCD2] bg-white px-3 py-2 text-left hover:border-[#C7BFAF]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <AudioLines className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#1C1917]">
                                Tiếng động minh họa (SFX)
                              </div>
                              <div className="text-[11px] text-[#78716C] truncate">
                                Hòa trộn tiếng sấm, mưa, cửa mở... vào bản đọc & .wav
                              </div>
                            </div>
                          </div>
                          <span
                            className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full transition-colors ${
                              sfxEnabled ? "bg-[#1E3A8A]" : "bg-[#D8D1C5]"
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                                sfxEnabled ? "translate-x-4" : "translate-x-0.5"
                              }`}
                            />
                          </span>
                        </button>

                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShowBreathCues((prev) => !prev)}
                            className={`tactile-press flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                              showBreathCues
                                ? "border-[#1E3A8A]/35 bg-[#EEF2FA] text-[#1E3A8A]"
                                : "border-[#E2DCD2] bg-white text-[#57534E] hover:border-[#C7BFAF]"
                            }`}
                          >
                            {showBreathCues ? (
                              <Eye className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>
                              {showBreathCues ? "Hiện ký hiệu thở" : "Ẩn ký hiệu thở"}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={handleRebalanceEpisodePauses}
                            className={`tactile-press flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                              rebalanceToast
                                ? "border-[#14532D]/35 bg-[#ECFDF3] text-[#14532D]"
                                : "border-[#E2DCD2] bg-white text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                            }`}
                          >
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {rebalanceToast ? "Đã chỉnh 1 phút" : "Chỉnh nhịp nghỉ"}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Sub-tabs: Âm nghỉ vs Nhạc kết */}
                    <div className="liquid-glass-track mt-3 flex items-center gap-1 rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => setAudioSettingsTab("break")}
                        className={`tactile-press flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                          audioSettingsTab === "break"
                            ? "liquid-glass-segment-active text-[#1E3A8A]"
                            : "text-[#57534E] hover:text-[#1C1917]"
                        }`}
                      >
                        <Wind className="h-3.5 w-3.5" />
                        <span>Âm nghỉ: {activeBreathLabel}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAudioSettingsTab("outro")}
                        className={`tactile-press flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                          audioSettingsTab === "outro"
                            ? "liquid-glass-segment-active text-[#1E3A8A]"
                            : "text-[#57534E] hover:text-[#1C1917]"
                        }`}
                      >
                        <Music className="h-3.5 w-3.5" />
                        <span>Nhạc kết: {activeOutroLabel}</span>
                      </button>
                    </div>

                    {audioSettingsTab === "break" ? (
                      <div className="mt-3 max-h-[340px] overflow-y-auto pr-0.5">
                        {/* Auto-Mix Section with 3 independent toggles */}
                        <div className="pb-2.5 border-b border-[#E2DCD2]">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectBreathPreset("auto-mix", false)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
                                {breathPreset === "auto-mix" && (
                                  <Check className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                                )}
                                <span>Tự động luân phiên sinh động</span>
                              </div>
                              <p className="mt-0.5 text-[11px] leading-snug text-[#78716C]">
                                Tự bỏ hẳn lượt nghỉ khi đoạn liền kề đã có hiệu ứng SFX.
                              </p>
                            </button>
                            {breathPreset !== "auto-mix" && (
                              <button
                                type="button"
                                onClick={() => onSelectBreathPreset("auto-mix", false)}
                                className="tactile-press rounded-md border border-[#1E3A8A]/30 bg-white px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-[#1E3A8A] hover:text-white whitespace-nowrap shrink-0"
                              >
                                Bật luân phiên
                              </button>
                            )}
                          </div>

                          <div className="mt-2.5 space-y-1.5">
                            {(
                              [
                                {
                                  key: "breath" as const,
                                  cueId: "inhale-soft" as BuiltinBreakCueId,
                                  label: "Lấy hơi tự nhiên",
                                  cadence: "~1 phút/lần",
                                },
                                {
                                  key: "pageTurn" as const,
                                  cueId: "page-turn" as BuiltinBreakCueId,
                                  label: "Lật trang sách",
                                  cadence: "Mỗi 6–8 đoạn",
                                },
                                {
                                  key: "sipWater" as const,
                                  cueId: "sip-water" as BuiltinBreakCueId,
                                  label: "Uống nước",
                                  cadence: "Tối đa 1 lần/tập",
                                },
                              ] as const
                            ).map((row) => {
                              const checked =
                                breathPreset === "auto-mix" && autoMixCues[row.key];
                              const overrideMeta = breakOverrides[row.cueId];
                              const isBusy = busyBreakCueId === row.cueId;
                              return (
                                <div
                                  key={row.key}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-[#E2DCD2] bg-white px-2.5 py-1.5"
                                >
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={checked}
                                    onClick={() => onToggleAutoMixCue(row.key)}
                                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                  >
                                    <span
                                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                                        checked ? "bg-[#1E3A8A]" : "bg-[#D8D1C5]"
                                      }`}
                                    >
                                      <span
                                        className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                                          checked ? "translate-x-3.5" : "translate-x-0.5"
                                        }`}
                                      />
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-xs font-medium text-[#1C1917] truncate">
                                        {row.label}
                                      </div>
                                      <div className="text-[11px] text-[#78716C] tabular-nums truncate">
                                        {row.cadence}
                                        {overrideMeta ? " · Đã thay tệp" : ""}
                                      </div>
                                    </div>
                                  </button>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        playLiveBreathCue({
                                          pauseMs:
                                            row.cueId === "sip-water" ? 900 : 700,
                                          preset: row.cueId,
                                          tone: "warm",
                                          seed: Date.now(),
                                        });
                                      }}
                                      title={`Nghe thử ${row.label}`}
                                      className="tactile-press rounded-md border border-[#E2DCD2] bg-[#FBF9F5] p-1 text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                                    >
                                      <Play className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleTriggerReplaceBreakCue(row.cueId);
                                      }}
                                      title={`Thay tệp âm thanh cho ${row.label}`}
                                      className="tactile-press rounded-md border border-[#E2DCD2] bg-[#FBF9F5] p-1 text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Upload className="h-3 w-3" />
                                      )}
                                    </button>
                                    {overrideMeta && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleRestoreBreakCue(row.cueId);
                                        }}
                                        title={`Khôi phục âm gốc cho ${row.label}`}
                                        className="tactile-press rounded-md p-1 text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Fixed cue presets */}
                        <div className="pt-2">
                          <p className="px-1 text-[11px] font-medium text-[#78716C]">
                            Hoặc cố định 1 mẫu âm nghỉ
                          </p>
                          <div className="mt-1 space-y-1">
                            {BREATH_PRESET_OPTIONS.map((opt) => {
                              const selected = breathPreset === opt.id;
                              const overrideMeta = breakOverrides[opt.id];
                              const isBusy = busyBreakCueId === opt.id;
                              return (
                                <div
                                  key={opt.id}
                                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                                    selected
                                      ? "bg-[#E9EEF7] text-[#1E3A8A]"
                                      : "text-[#1C1917] hover:bg-[#F3EFE7]"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => onSelectBreathPreset(opt.id, true)}
                                    className="min-w-0 flex-1 text-left"
                                  >
                                    <div className="flex items-center gap-1.5 text-xs font-medium">
                                      {selected && <Check className="h-3 w-3 shrink-0" />}
                                      <span className="truncate">{opt.label}</span>
                                      {overrideMeta && (
                                        <span className="text-[10px] font-normal text-[#1E3A8A] whitespace-nowrap">
                                          · Đã thay
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-0.5 text-[11px] text-[#57534E] truncate">
                                      {opt.description}
                                    </p>
                                  </button>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        playLiveBreathCue({
                                          pauseMs:
                                            opt.id === "sip-water" ? 900 : 700,
                                          preset: opt.id,
                                          tone: "warm",
                                          seed: Date.now(),
                                        });
                                      }}
                                      title={`Nghe thử ${opt.label}`}
                                      className="tactile-press rounded-md border border-[#D8D1C5] bg-[#FBF9F5] p-1 text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                                    >
                                      <Play className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleTriggerReplaceBreakCue(opt.id);
                                      }}
                                      title={`Thay tệp cho ${opt.label}`}
                                      className="tactile-press rounded-md border border-[#D8D1C5] bg-[#FBF9F5] p-1 text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Upload className="h-3 w-3" />
                                      )}
                                    </button>
                                    {overrideMeta && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleRestoreBreakCue(opt.id);
                                        }}
                                        title={`Khôi phục âm gốc ${opt.label}`}
                                        className="tactile-press rounded-md p-1 text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}

                            {customBreathName && (
                              <div
                                className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                                  breathPreset === "custom"
                                    ? "bg-[#E9EEF7] text-[#1E3A8A]"
                                    : "text-[#1C1917] hover:bg-[#F3EFE7]"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => onSelectBreathPreset("custom", true)}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <div className="flex items-center gap-1.5 text-xs font-medium truncate">
                                    {breathPreset === "custom" && (
                                      <Check className="h-3 w-3 shrink-0" />
                                    )}
                                    <span className="truncate">{customBreathName}</span>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-[#57534E]">
                                    Tệp âm nghỉ riêng của bạn
                                  </p>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    playLiveBreathCue({
                                      pauseMs: 750,
                                      preset: "custom",
                                      tone: "warm",
                                      seed: Date.now(),
                                    });
                                  }}
                                  title="Nghe thử tệp của bạn"
                                  className="tactile-press rounded-md border border-[#D8D1C5] bg-[#FBF9F5] p-1 text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A] shrink-0"
                                >
                                  <Play className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {breakMenuFeedback && (
                          <p className="mt-2 px-1 text-[11px] font-medium text-[#14532D]">
                            {breakMenuFeedback}
                          </p>
                        )}

                        <div className="mt-2.5 border-t border-[#E2DCD2] pt-2 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => customBreathInputRef.current?.click()}
                            className="tactile-press inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-[#F3EFE7] whitespace-nowrap"
                          >
                            <FileUp className="h-3 w-3" />
                            Tải tệp âm riêng
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectBreathPreset("off", false)}
                            className={`tactile-press rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                              breathPreset === "off"
                                ? "bg-[#F3EFE7] text-[#1C1917]"
                                : "text-[#78716C] hover:bg-[#F3EFE7] hover:text-[#991B1B]"
                            }`}
                          >
                            Tắt âm nghỉ
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3">
                        <p className="px-1 text-[11px] leading-snug text-[#78716C] mb-2">
                          Tự động vang lên êm ái khi kết thúc tập và ghép sẵn vào cuối tệp .wav xuất ra.
                        </p>
                        <div className="space-y-1 max-h-[280px] overflow-y-auto pr-0.5">
                          {OUTRO_MUSIC_OPTIONS.map((opt) => {
                            const selected = outroPreset === opt.id;
                            const isPreviewing = playingOutroId === opt.id;
                            const overrideMeta = outroOverrides[opt.id];
                            const isBusy = busyOutroId === opt.id;

                            return (
                              <div
                                key={opt.id}
                                className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                                  selected
                                    ? "bg-[#E9EEF7] text-[#1E3A8A]"
                                    : "text-[#1C1917] hover:bg-[#F3EFE7]/80"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectOutroPreset(opt.id, false);
                                    setPlayingOutroId(opt.id);
                                    playLiveOutroPreview(opt.id, {
                                      onEnded: () =>
                                        setPlayingOutroId((prev) =>
                                          prev === opt.id ? null : prev
                                        ),
                                    });
                                  }}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <div className="flex items-center gap-1.5 text-xs font-medium">
                                    {selected && (
                                      <Check className="h-3 w-3 shrink-0 text-[#1E3A8A]" />
                                    )}
                                    <span className="truncate">{opt.label}</span>
                                    <span className="font-mono text-[10px] text-[#78716C] tabular-nums shrink-0">
                                      {overrideMeta
                                        ? `${overrideMeta.durationSec}s`
                                        : opt.durationHint}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 truncate text-[11px] text-[#78716C]">
                                    {overrideMeta
                                      ? `Đã thay bằng ${overrideMeta.fileName}`
                                      : `${opt.genreHint} · ${opt.description}`}
                                  </p>
                                </button>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleToggleOutroPreview(opt.id);
                                    }}
                                    title={
                                      isPreviewing
                                        ? "Dừng nghe thử"
                                        : `Nghe thử ${opt.label}`
                                    }
                                    className={`tactile-press rounded-md border p-1 transition-colors ${
                                      isPreviewing
                                        ? "border-[#1E3A8A] bg-[#1E3A8A] text-white"
                                        : "border-[#D8D1C5] bg-[#FBF9F5] text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                                    }`}
                                  >
                                    {isPreviewing ? (
                                      <Square className="h-3 w-3 fill-current" />
                                    ) : (
                                      <Play className="h-3 w-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleTriggerReplaceOutro(opt.id);
                                    }}
                                    title={`Thay tệp âm thanh cho “${opt.label}”`}
                                    className="tactile-press rounded-md border border-[#D8D1C5] bg-[#FBF9F5] p-1 text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50"
                                  >
                                    {isBusy ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Upload className="h-3 w-3" />
                                    )}
                                  </button>
                                  {overrideMeta && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleRestoreOutro(opt.id);
                                      }}
                                      title="Khôi phục nhạc gốc"
                                      className="tactile-press rounded-md p-1 text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}

                          {customOutroName && (
                            <div
                              className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 ${
                                outroPreset === "custom"
                                  ? "bg-[#E9EEF7] text-[#1E3A8A]"
                                  : "text-[#1C1917] hover:bg-[#F3EFE7]/80"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectOutroPreset("custom", false);
                                  setPlayingOutroId("custom");
                                  playLiveOutroPreview("custom", {
                                    onEnded: () =>
                                      setPlayingOutroId((prev) =>
                                        prev === "custom" ? null : prev
                                      ),
                                  });
                                }}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="flex items-center gap-1.5 text-xs font-medium truncate">
                                  {outroPreset === "custom" && (
                                    <Check className="h-3 w-3 shrink-0" />
                                  )}
                                  <span className="truncate">{customOutroName}</span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-[#57534E]">
                                  Tệp nhạc kết riêng của bạn
                                </p>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleOutroPreview("custom");
                                }}
                                title="Nghe thử nhạc riêng"
                                className={`tactile-press rounded-md border p-1 shrink-0 ${
                                  playingOutroId === "custom"
                                    ? "border-[#1E3A8A] bg-[#1E3A8A] text-white"
                                    : "border-[#D8D1C5] bg-[#FBF9F5] text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                                }`}
                              >
                                {playingOutroId === "custom" ? (
                                  <Square className="h-3 w-3 fill-current" />
                                ) : (
                                  <Play className="h-3 w-3" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>

                        {outroMenuFeedback && (
                          <p className="mt-2 px-1 text-[11px] font-medium text-[#14532D]">
                            {outroMenuFeedback}
                          </p>
                        )}

                        <div className="mt-2.5 border-t border-[#E2DCD2] pt-2 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => customOutroInputRef.current?.click()}
                            className="tactile-press inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-[#F3EFE7] whitespace-nowrap"
                          >
                            <FileUp className="h-3 w-3" />
                            Tải nhạc kết riêng
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectOutroPreset("off", false);
                              setPlayingOutroId(null);
                            }}
                            className={`tactile-press rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                              outroPreset === "off"
                                ? "bg-[#F3EFE7] text-[#1C1917]"
                                : "text-[#78716C] hover:bg-[#F3EFE7] hover:text-[#991B1B]"
                            }`}
                          >
                            Tắt nhạc kết
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom row: Bold serif title + warm gold author + frosted edit button */}
            {isEditingTitle ? (
              <div className="space-y-3 rounded-xl border border-white/15 bg-[#121622]/75 p-4 backdrop-blur-md">
                <input
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  className="w-full rounded-lg border border-white/25 bg-white/95 px-3.5 py-2 font-serif text-2xl font-semibold text-[#1C1917] focus:border-[#93C5FD] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={authorInput}
                    onChange={(e) => setAuthorInput(e.target.value)}
                    placeholder="Tác giả"
                    className="rounded-lg border border-white/25 bg-white/95 px-3 py-1.5 text-sm text-[#1C1917] focus:border-[#93C5FD] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveProjectMeta}
                    className="tactile-press rounded-lg bg-[#1E3A8A] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#172E6E]"
                  >
                    Lưu tiêu đề
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingTitle(false)}
                    className="px-2.5 py-1.5 text-xs text-white/80 hover:text-white"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="font-serif text-3xl font-semibold leading-tight tracking-tight text-white sm:text-[38px] text-balance">
                    {story.title}
                  </h1>
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-white/80">
                    <span className="font-serif font-medium text-[#E6C57A]">
                      {story.author}
                    </span>
                    <span aria-hidden="true" className="text-white/35">
                      ·
                    </span>
                    <span className="text-xs sm:text-sm text-white/75">
                      Khóa đồng nhất giọng nhân vật đang bật
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditingTitle(true)}
                  title="Sửa tên truyện & tác giả"
                  aria-label="Sửa tên dự án truyện"
                  className="liquid-glass-dark inline-flex h-9 w-9 items-center justify-center rounded-xl text-white/90 hover:text-white shrink-0"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </header>
      )}

      {/* Main Single-Column Editorial Sheet */}
      <article className="primary-sheet rounded-2xl p-5 sm:p-7">
        {/* Action Row: Play / Batch Generate + Sổ Nhân Vật Popover + Pace Segmented Control */}
        <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE4D9] pb-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onTogglePlayPause}
              className="liquid-glass-primary btn-sheen tactile-press group inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium text-white hover:-translate-y-0.5 whitespace-nowrap shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-4 w-4 transition-transform duration-150 group-hover:scale-110" />
                  <span>Tạm dừng đọc</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current transition-transform duration-200 group-hover:scale-110" />
                  <span>Nghe đọc tập này</span>
                </>
              )}
            </button>

            {voiceMode === "ai" && (
              <button
                type="button"
                disabled={batchGenProgress.active || uncachedBatchCount === 0}
                onClick={onPreSynthesizeEpisode}
                title={
                  uncachedBatchCount === 0
                    ? "Toàn bộ tập đã được tạo đồng loạt và lưu sẵn giọng AI đồng nhất"
                    : `Gom toàn bộ câu của từng nhân vật trong tập tạo chung trong ${uncachedBatchCount} lượt gọi AI để đồng nhất giọng và tiết kiệm API`
                }
                className={`liquid-glass-btn chip-spring tactile-press group inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  uncachedBatchCount === 0
                    ? "border-[#D8D1C5]/80 text-[#14532D] cursor-default"
                    : "border-[#D8D1C5]/85 text-[#1C1917] hover:border-[#1E3A8A]/70 hover:text-[#1E3A8A] disabled:opacity-60"
                }`}
              >
                {batchGenProgress.active ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A8A]" />
                    <span>Đang tạo đồng loạt...</span>
                  </>
                ) : uncachedBatchCount === 0 ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#14532D]" />
                    <span>Đã tạo sẵn cả tập</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-[#1E3A8A] transition-transform duration-200 group-hover:rotate-12" />
                    <span>Tạo giọng cả tập</span>
                    <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                      ({uncachedBatchCount} lượt)
                    </span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Center: Sổ Nhân Vật Dropdown Trigger + Popover */}
          <div ref={castMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setShowAudioSettings(false);
                setShowCastPanel((prev) => !prev);
              }}
              aria-expanded={showCastPanel}
              title="Mở Sổ Nhân Vật để xem, nghe thử hoặc chỉnh giọng từng nhân vật"
              className={`liquid-glass-btn chip-spring tactile-press inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 ${
                showCastPanel
                  ? "border-[#1E3A8A]/70 !bg-[#EEF2FA]/85 text-[#1E3A8A] shadow-[0_8px_20px_-10px_rgba(30,58,138,0.35)]"
                  : "border-[#D8D1C5]/85 text-[#1C1917] hover:border-[#1E3A8A]/70"
              }`}
            >
              {previewCastChars.length > 0 && (
                <span className="flex items-center -space-x-1.5 shrink-0" aria-hidden="true">
                  {previewCastChars.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-white text-[9px] font-bold tracking-tight shadow-2xs"
                      style={{
                        backgroundColor: `${c.inkColor || "#1E3A8A"}18`,
                        color: c.inkColor || "#1E3A8A",
                      }}
                    >
                      {getMiniMonogram(c.name)}
                    </span>
                  ))}
                </span>
              )}
              <span className="font-semibold">Sổ Nhân Vật</span>
              <span className="rounded-md bg-[#F3EFE7] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#57534E] tabular-nums">
                {activeEpisodeCastCount}/{safeCharacters.length}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#78716C] transition-transform duration-200 ${
                  showCastPanel ? "rotate-180 text-[#1E3A8A]" : ""
                }`}
              />
            </button>

            {showCastPanel && (
              <div className="animate-dropdown-enter absolute left-1/2 top-full z-40 mt-2.5 w-[min(94vw,430px)] -translate-x-1/2">
                <CastPanel
                  variant="popover"
                  onClose={() => setShowCastPanel(false)}
                  characters={safeCharacters}
                  episodes={safeEpisodes}
                  activeEpisodeId={activeEpisode.id}
                  segmentCountByChar={segmentCountByChar}
                  previewingCharId={previewingCharId}
                  syncingCharId={syncingCharId}
                  onPreviewCharacter={onPreviewCharacter}
                  onRegenerateCharacterAudio={onRegenerateCharacterAudio}
                  onAddCharacter={handleAddCharacter}
                  onUpdateCharacter={handleUpdateCharacter}
                  onDeleteCharacter={handleDeleteCharacter}
                  onConsolidateMinorCharacters={handleConsolidateMinorCharacters}
                />
              </div>
            )}
          </div>

          {/* Right: Reading Pace Segmented Control */}
          <div
            role="group"
            aria-label="Nhịp đọc toàn dự án"
            className="liquid-glass-track flex items-center gap-1 rounded-xl p-1"
          >
            {(Object.keys(PACE_LABELS) as ReadingPace[]).map((pace) => {
              const selected = story.readingPace === pace;
              return (
                <button
                  key={pace}
                  type="button"
                  onClick={() => handlePaceChange(pace)}
                  title={PACE_LABELS[pace].desc}
                  className={`tactile-press rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    selected
                      ? "liquid-glass-segment-active text-[#1E3A8A]"
                      : "text-[#57534E] hover:bg-white/45 hover:text-[#1C1917]"
                  }`}
                >
                  {PACE_LABELS[pace].label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Per-Character Pre-Synthesis Progress Strip */}
        {batchGenProgress.active && (
          <div className="mt-4 rounded-xl border border-[#D8D1C5] bg-[#FAF7F0] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A8A] shrink-0" />
                <span className="font-medium text-[#1C1917] truncate">
                  Đang tạo đồng loạt giọng{" "}
                  <span className="text-[#1E3A8A]">
                    {batchGenProgress.currentCharacterName}
                  </span>{" "}
                  ({batchGenProgress.currentTakeSegmentCount} đoạn) · Lượt{" "}
                  <span className="font-mono tabular-nums">
                    {batchGenProgress.currentTake}/{batchGenProgress.totalTakes}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0 tabular-nums">
                <span className="font-mono text-[11px] text-[#57534E]">
                  {batchGenProgress.completedSegments}/{batchGenProgress.totalSegments} đoạn
                </span>
                <button
                  type="button"
                  onClick={onCancelBatchGeneration}
                  className="tactile-press inline-flex items-center gap-1 rounded border border-[#D8D1C5] bg-[#FBF9F5] px-2 py-0.5 text-[11px] font-medium text-[#57534E] hover:text-[#991B1B]"
                >
                  <X className="h-3 w-3" />
                  Dừng
                </button>
              </div>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2DCD2]">
              <div
                className="h-full rounded-full bg-[#1E3A8A] transition-[width] duration-300"
                style={{
                  width: `${Math.max(4, Math.min(100, batchGenProgress.percent))}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Episode Navigation Rail & Status Strip (compact/hidden in Đọc tập trung mode) */}
        {!focusMode && (
          <section
            aria-label="Mục lục các tập trong dự án"
            className="border-b border-[#EAE4D9] py-4"
          >
            {/* Horizontal Episode Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {safeEpisodes.map((ep, idx) => {
                const isCurrentEp = ep.id === activeEpisode.id;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => onSelectEpisode(ep.id)}
                    className={`chip-spring tactile-press inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                      isCurrentEp
                        ? "border-[#1E3A8A]/45 bg-[#E8EEF9]/85 text-[#1E3A8A] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_4px_12px_-6px_rgba(30,58,138,0.28)]"
                        : "liquid-glass-btn border-[#DDD5C7]/85 text-[#57534E] hover:border-[#C7BFAF] hover:text-[#1C1917]"
                    }`}
                  >
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isCurrentEp ? "text-[#1E3A8A]/80" : "text-[#78716C]"
                      }`}
                    >
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="max-w-[200px] truncate">{ep.title}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setShowEditEpContent(false);
                  setShowAddEpisode((prev) => !prev);
                  setAddEpError(null);
                }}
                className={`chip-spring tactile-press group inline-flex items-center gap-1.5 rounded-full border border-dashed px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  showAddEpisode
                    ? "border-[#1E3A8A] bg-[#EEF2FA] text-[#1E3A8A]"
                    : "border-[#C7BFAF] bg-transparent text-[#57534E] hover:border-[#1E3A8A] hover:bg-[#F5F0E7] hover:text-[#1E3A8A]"
                }`}
              >
                <Plus className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-90" />
                <span>Thêm tập</span>
              </button>
            </div>

            {/* Active Episode Status Progress & Tool Buttons */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
              {isEditingEpTitle ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={epTitleInput}
                    onChange={(e) => setEpTitleInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveEpisodeTitle();
                    }}
                    className="rounded-md border border-[#D8D1C5] bg-white px-2.5 py-1 font-serif text-sm font-semibold text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveEpisodeTitle}
                    className="tactile-press rounded-md bg-[#1E3A8A] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#172E6E]"
                  >
                    Lưu
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingEpTitle(false)}
                    className="text-xs text-[#57534E] hover:text-[#1C1917]"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#57534E] tabular-nums">
                  <span className="font-serif text-base font-semibold text-[#1C1917]">
                    {activeEpisode.title}
                  </span>

                  {/* Mini Voice Readiness Progress Bar */}
                  <div
                    className="h-1.5 w-20 overflow-hidden rounded-full bg-[#E5DFD3]"
                    title={`Đã tạo sẵn ${readyCount}/${safeSegments.length} đoạn`}
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${
                        readinessPercent === 100 ? "bg-[#14532D]" : "bg-[#1E3A8A]"
                      }`}
                      style={{ width: `${Math.max(4, readinessPercent)}%` }}
                    />
                  </div>

                  <span className="font-medium text-[#1C1917]">
                    {readyCount}/{safeSegments.length} đoạn
                  </span>

                  <span aria-hidden="true" className="text-[#D6CEBE]">
                    ·
                  </span>

                  {voiceMode === "browser" ? (
                    <span className="text-[#14532D] font-medium">
                      Giọng trình duyệt · Đọc không giới hạn
                    </span>
                  ) : uncachedBatchCount === 0 ? (
                    <span className="text-[#14532D] font-medium">
                      Đã lưu sẵn toàn bộ giọng AI
                    </span>
                  ) : (
                    <span>
                      Gom lượt thông minh:{" "}
                      <span className="font-mono font-medium text-[#1C1917]">
                        {uncachedBatchCount}/{totalBatchCount}
                      </span>{" "}
                      (
                      <span className="font-mono text-[#57534E]">
                        {formatRangeVi(
                          episodeTtsEstimate.minSeconds,
                          episodeTtsEstimate.maxSeconds
                        )}
                      </span>
                      )
                    </span>
                  )}
                </div>
              )}

              {/* Episode Tools */}
              {!isEditingEpTitle && (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onOpenRadioWrap && (
                    <button
                      type="button"
                      onClick={onOpenRadioWrap}
                      title="Soạn lời mở đầu & kết tập kiểu radio đêm khuya (AI tự viết, cho sửa tay, ghép vào .wav)"
                      className={`chip-spring tactile-press inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                        activeEpisode.radioWrap?.introEnabled ||
                        activeEpisode.radioWrap?.outroEnabled
                          ? "border-[#1E3A8A]/35 bg-[#EEF2FA]/85 text-[#1E3A8A] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:border-[#1E3A8A]"
                          : "liquid-glass-btn border-[#D8D1C5]/85 text-[#1C1917] hover:border-[#1E3A8A]/70 hover:text-[#1E3A8A]"
                      }`}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      <span>Mở đầu & kết</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isSuggestingSfx || safeSegments.length === 0}
                    onClick={handleSuggestEpisodeSfx}
                    title="AI đọc kịch bản tập này và tự gắn hiệu ứng tiếng động phù hợp (sấm, mưa, tiếng rầm, bước chân, xe cộ...) — không tốn lượt giọng AI"
                    className={`chip-spring tactile-press inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      sfxSegmentCount > 0
                        ? "border-[#1E3A8A]/35 bg-[#EEF2FA]/85 text-[#1E3A8A] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:border-[#1E3A8A]"
                        : "liquid-glass-btn border-[#D8D1C5]/85 text-[#1C1917] hover:border-[#1E3A8A]/70 hover:text-[#1E3A8A]"
                    }`}
                  >
                    {isSuggestingSfx ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A8A]" />
                    ) : (
                      <AudioLines className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isSuggestingSfx ? "Đang gợi ý..." : "Tiếng động AI"}
                    </span>
                    {sfxSegmentCount > 0 && !isSuggestingSfx && (
                      <span className="rounded bg-[#1E3A8A] px-1.5 py-0.2 font-mono text-[10px] font-semibold text-white tabular-nums">
                        {sfxSegmentCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowEditEpContent(false);
                      setShowAddEpisode(false);
                      setShowEnglishPanel((prev) => !prev);
                      setEnglishScanNote(null);
                    }}
                    className={`chip-spring tactile-press inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                      showEnglishPanel
                        ? "liquid-glass-primary text-white"
                        : "liquid-glass-btn border-[#D8D1C5]/85 text-[#1C1917] hover:border-[#1E3A8A]/70 hover:text-[#1E3A8A]"
                    }`}
                  >
                    <Languages className="h-3.5 w-3.5" />
                    <span>Tiếng Anh</span>
                    {pronunciationDict.length > 0 && (
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          showEnglishPanel ? "text-white/80" : "text-[#78716C]"
                        }`}
                      >
                        ({pronunciationDict.length})
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowEnglishPanel(false);
                      handleToggleEditEpContent();
                    }}
                    className={`chip-spring tactile-press inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                      showEditEpContent
                        ? "liquid-glass-primary text-white"
                        : "liquid-glass-btn border-[#D8D1C5]/85 text-[#1C1917] hover:border-[#1E3A8A]/70 hover:text-[#1E3A8A]"
                    }`}
                  >
                    <FilePenLine className="h-3.5 w-3.5" />
                    <span>Sửa tập</span>
                  </button>

                  <div className="liquid-glass-btn flex items-center rounded-lg border border-[#D8D1C5]/85 p-0.5">
                    <button
                      type="button"
                      onClick={() => setIsEditingEpTitle(true)}
                      title="Đổi tên tập"
                      aria-label="Đổi tên tập hiện tại"
                      className="tactile-press rounded-md p-1.5 text-[#78716C] hover:bg-[#F3EFE7] hover:text-[#1C1917]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {safeEpisodes.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={activeEpisodeIndex === 0}
                          onClick={() => handleMoveEpisode(-1)}
                          title="Đưa tập này lên trước"
                          aria-label="Đưa tập lên trước"
                          className="tactile-press rounded-md p-1.5 text-[#78716C] hover:bg-[#F3EFE7] hover:text-[#1C1917] disabled:opacity-30"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={activeEpisodeIndex === safeEpisodes.length - 1}
                          onClick={() => handleMoveEpisode(1)}
                          title="Đưa tập này ra sau"
                          aria-label="Đưa tập ra sau"
                          className="tactile-press rounded-md p-1.5 text-[#78716C] hover:bg-[#F3EFE7] hover:text-[#1C1917] disabled:opacity-30"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEp((p) => !p)}
                          title="Xóa tập này"
                          aria-label="Xóa tập hiện tại"
                          className="tactile-press rounded-md p-1.5 text-[#78716C] hover:bg-[#F3EFE7] hover:text-[#991B1B]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {sfxNotice && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D8D1C5] bg-[#F3EFE7]/85 px-3.5 py-2 text-xs text-[#1C1917]">
                <span className="min-w-0 flex-1">{sfxNotice}</span>
                <div className="flex items-center gap-3 shrink-0">
                  {sfxSegmentCount > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAllEpisodeSfx}
                      className="text-[11px] text-[#78716C] underline decoration-[#D8D1C5] underline-offset-2 hover:text-[#991B1B]"
                    >
                      Gỡ hết tiếng động
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSfxNotice(null)}
                    aria-label="Đóng thông báo tiếng động"
                    className="rounded p-0.5 text-[#57534E] hover:text-[#1C1917]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Inline English Handling & AI Phonetic Dictionary Drawer */}
            {showEnglishPanel && (
              <div className="animate-dropdown-enter mt-4 space-y-4 rounded-xl border border-[#D8D1C5] bg-[#F3EFE7]/65 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-base font-semibold text-[#1C1917]">
                      Xử lý từ tiếng Anh & Từ điển phát âm
                    </h3>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      Khắc phục lỗi giọng tiếng Việt đánh vần sai từ tiếng Anh. Áp dụng cho cả giọng trình duyệt và giọng AI trên toàn dự án.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowEnglishPanel(false)}
                    aria-label="Đóng bảng xử lý tiếng Anh"
                    className="rounded p-1 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* 3 English Handling Modes */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: "bilingual",
                        label: "Song ngữ chuẩn (Anh–Việt)",
                        desc: "Giọng AI và giọng Đa ngôn ngữ đọc chuẩn cả Anh–Việt bằng đúng 1 giọng. Giọng máy thường tự khớp giọng Anh cùng giới tính & cùng hệ.",
                      },
                      {
                        id: "phonetic",
                        label: "Phiên âm tiếng Việt",
                        desc: "Đổi từ tiếng Anh sang âm Việt (ví dụ: deadline → đét lai) để đọc 100% cùng 1 giọng Việt, không bao giờ lệch tông.",
                      },
                      {
                        id: "original",
                        label: "Giữ nguyên gốc",
                        desc: "Đọc nguyên văn bản gốc (vẫn dùng các từ bạn tự thêm trong từ điển bên dưới).",
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = currentEnglishMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleChangeEnglishMode(opt.id)}
                        className={`rounded-lg border p-3 text-left transition-colors ${
                          selected
                            ? "border-[#1E3A8A] bg-[#FBF9F5]"
                            : "border-[#E2DCD2] bg-[#FBF9F5]/60 hover:border-[#C7BFAF]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              selected ? "text-[#1E3A8A]" : "text-[#1C1917]"
                            }`}
                          >
                            {opt.label}
                          </span>
                          {selected && (
                            <Check className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#57534E]">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Tone-matching status & 1-click Multilingual single-voice upgrade for Browser mode */}
                {currentEnglishMode === "bilingual" &&
                  (() => {
                    const narrator =
                      safeCharacters.find((c) => c.role === "narrator") ||
                      safeCharacters[0];
                    const status = narrator
                      ? getBrowserBilingualStatus(narrator)
                      : null;

                    if (voiceMode === "ai") {
                      return (
                        <div className="rounded-lg border border-[#E2DCD2] bg-[#FBF9F5] px-3.5 py-2 text-xs text-[#57534E]">
                          <span className="font-medium text-[#14532D]">
                            Giọng AI đồng nhất 1 giọng:
                          </span>{" "}
                          Phát âm chuẩn từ tiếng Anh bằng chính chất giọng của nhân vật, không tách sang giọng khác.
                        </div>
                      );
                    }

                    if (!status) return null;

                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2DCD2] bg-[#FBF9F5] px-3.5 py-2 text-xs text-[#57534E]">
                        <div className="min-w-0 flex-1">
                          {status.isSingleMultilingual ? (
                            <span>
                              <span className="font-medium text-[#14532D]">
                                Đang dùng 1 giọng Đa ngôn ngữ:
                              </span>{" "}
                              {status.viVoiceName} (đọc chuẩn Anh–Việt không lệch tông).
                            </span>
                          ) : status.availableMultilingualCount > 0 ? (
                            <span>
                              Trình duyệt có sẵn{" "}
                              <span className="font-medium text-[#1C1917]">
                                {status.availableMultilingualCount} giọng Đa ngôn ngữ
                              </span>{" "}
                              đọc chuẩn cả Anh lẫn Việt bằng đúng 1 giọng, không bị đổi tông.
                            </span>
                          ) : (
                            <span>
                              Đang tự khớp cùng giới tính & hệ giọng:{" "}
                              <span className="font-medium text-[#1C1917]">
                                {status.viVoiceName || "Việt"} ↔{" "}
                                {status.enVoiceName || "Anh"}
                              </span>
                              . Để 100% cùng 1 chất giọng, hãy dùng{" "}
                              <span className="font-medium text-[#1C1917]">
                                Giọng AI
                              </span>{" "}
                              hoặc{" "}
                              <span className="font-medium text-[#1C1917]">
                                Phiên âm tiếng Việt
                              </span>
                              .
                            </span>
                          )}
                        </div>
                        {!status.isSingleMultilingual &&
                          status.availableMultilingualCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateStory((prev) => ({
                                  ...prev,
                                  characters: prev.characters.map((c) => {
                                    const uri = pickBestMultilingualVoiceURI(c);
                                    return uri
                                      ? { ...c, browserVoiceURI: uri }
                                      : c;
                                  }),
                                  updatedAt: Date.now(),
                                }));
                                setEnglishScanNote(
                                  "Đã chuyển toàn bộ nhân vật sang giọng Đa ngôn ngữ Anh–Việt (1 giọng đồng nhất)."
                                );
                              }}
                              className="rounded-md border border-[#1E3A8A]/35 bg-[#F3EFE7] px-2.5 py-1 text-[11px] font-medium text-[#1E3A8A] hover:border-[#1E3A8A] whitespace-nowrap shrink-0"
                            >
                              Bật 1 giọng Đa ngôn ngữ
                            </button>
                          )}
                      </div>
                    );
                  })()}

                {/* AI Auto-Phonetic Scanner (uses fast text AI, doesn't burn TTS quota) */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2DCD2] bg-[#FBF9F5] px-3.5 py-2.5">
                  <div className="min-w-0 flex-1 text-xs text-[#57534E]">
                    {detectedEnglishTerms.length > 0 ? (
                      <span>
                        Phát hiện{" "}
                        <span className="font-mono font-semibold text-[#1C1917] tabular-nums">
                          {detectedEnglishTerms.length}
                        </span>{" "}
                        từ ngoại lai trong tập này:{" "}
                        <span className="italic text-[#1C1917]">
                          {detectedEnglishTerms.slice(0, 6).join(", ")}
                          {detectedEnglishTerms.length > 6 ? "..." : ""}
                        </span>
                      </span>
                    ) : (
                      <span>
                        Nhờ AI quét toàn bộ tập để tìm tên riêng nước ngoài hoặc từ tiếng Anh và tạo sẵn phiên âm tiếng Việt (không tốn lượt giọng đọc AI).
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isScanningEnglish}
                    onClick={handleAiPhoneticScan}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#172E6E] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isScanningEnglish ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    AI tự phiên âm tập này
                  </button>
                </div>

                {englishScanNote && (
                  <p className="text-xs text-[#1E3A8A]">{englishScanNote}</p>
                )}

                {/* Custom Project Pronunciation Dictionary */}
                <div className="space-y-2.5 border-t border-[#E2DCD2] pt-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#1C1917]">
                      Từ điển phát âm dùng chung toàn dự án
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                        {pronunciationDict.length} từ
                      </span>
                      {pronunciationDict.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearPronunciationDict}
                          className="text-[11px] text-[#78716C] underline decoration-[#D8D1C5] underline-offset-2 hover:text-[#991B1B]"
                        >
                          Xóa hết
                        </button>
                      )}
                    </div>
                  </div>

                  <form
                    onSubmit={handleAddPronunciationEntry}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      value={newTermInput}
                      onChange={(e) => setNewTermInput(e.target.value)}
                      placeholder="Từ gốc (vd: penthouse, streamer, CEO)"
                      className="rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-1.5 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none sm:col-span-5"
                    />
                    <input
                      type="text"
                      value={newReadingInput}
                      onChange={(e) => setNewReadingInput(e.target.value)}
                      placeholder="Cách đọc tiếng Việt (vd: pen hao, sờ trim mơ)"
                      className="rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-1.5 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none sm:col-span-5"
                    />
                    <button
                      type="submit"
                      disabled={!newTermInput.trim() || !newReadingInput.trim()}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#1E3A8A]/40 bg-[#FBF9F5] px-3 py-1.5 text-xs font-medium text-[#1E3A8A] transition-colors hover:bg-[#1E3A8A] hover:text-white disabled:opacity-40 sm:col-span-2 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Thêm
                    </button>
                  </form>

                  {pronunciationDict.length > 0 && (
                    <div className="max-h-52 divide-y divide-[#E2DCD2] overflow-y-auto rounded-lg border border-[#E2DCD2] bg-[#FBF9F5]">
                      {pronunciationDict.map((entry) => (
                        <div
                          key={entry.term}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                        >
                          <div className="flex flex-1 items-center gap-2 min-w-0">
                            <span className="font-mono font-medium text-[#1C1917] shrink-0">
                              {entry.term}
                            </span>
                            <ArrowRight className="h-3 w-3 text-[#A8A29E] shrink-0" />
                            <input
                              type="text"
                              value={entry.reading}
                              onChange={(e) =>
                                handleUpdatePronunciationReading(
                                  entry.term,
                                  e.target.value
                                )
                              }
                              aria-label={`Cách đọc của ${entry.term}`}
                              className="w-full min-w-0 rounded border border-transparent bg-transparent px-1.5 py-0.5 font-serif text-[#1E3A8A] hover:border-[#E2DCD2] focus:border-[#1E3A8A] focus:bg-white focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                handleTestPronunciationReading(entry.reading)
                              }
                              title="Nghe thử cách đọc này"
                              aria-label={`Nghe thử ${entry.term}`}
                              className="rounded p-1 text-[#78716C] hover:bg-[#F3EFE7] hover:text-[#1E3A8A]"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleRemovePronunciationEntry(entry.term)
                              }
                              aria-label={`Xóa từ ${entry.term}`}
                              className="rounded p-1 text-[#78716C] hover:bg-[#F3EFE7] hover:text-[#991B1B]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Inline Edit Full Episode Content Drawer */}
            {showEditEpContent && (
              <form
                onSubmit={handleRecastActiveEpisodeWithAI}
                className="mt-4 space-y-4 rounded-xl border border-[#D8D1C5] bg-[#F3EFE7]/65 p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-base font-semibold text-[#1C1917]">
                      Sửa toàn bộ nội dung: {activeEpisode.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      Chỉnh sửa văn bản gốc hoặc dán bản thảo mới cho tập này, sau đó chọn để AI phân vai lại (giữ nguyên Sổ Nhân Vật) hoặc cập nhật thủ công ngay lập tức.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(editEpProgress?.active)}
                    onClick={() => setShowEditEpContent(false)}
                    aria-label="Đóng khung sửa nội dung tập"
                    className="rounded p-1 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917] disabled:opacity-40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#57534E]">
                      Văn bản đầy đủ của tập
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={Boolean(editEpProgress?.active)}
                        onClick={() => {
                          setEditEpRawText(reconstructTextFromSegments());
                          setEditEpError(null);
                        }}
                        className="text-[#1E3A8A] underline decoration-[#1E3A8A]/30 underline-offset-2 hover:decoration-[#1E3A8A] disabled:opacity-40"
                      >
                        Đồng bộ từ các đoạn hiện có
                      </button>
                      <span aria-hidden="true" className="text-[#D6CEBE]">
                        ·
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(editEpProgress?.active)}
                        onClick={() => editEpFileRef.current?.click()}
                        className="inline-flex items-center gap-1 text-[#57534E] hover:text-[#1C1917] disabled:opacity-40"
                      >
                        <FileUp className="h-3.5 w-3.5" />
                        Tải tệp .txt thay thế
                      </button>
                      <input
                        ref={editEpFileRef}
                        type="file"
                        accept=".txt,.md,text/plain"
                        onChange={handleEditEpFileUpload}
                        className="hidden"
                      />
                    </div>
                  </div>

                  <textarea
                    rows={8}
                    disabled={Boolean(editEpProgress?.active)}
                    value={editEpRawText}
                    onChange={(e) => {
                      setEditEpRawText(e.target.value);
                      if (editEpError) setEditEpError(null);
                    }}
                    placeholder="Nhập hoặc dán lại toàn bộ nội dung tập này..."
                    className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-4 py-3 font-serif text-base leading-relaxed text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none disabled:opacity-65"
                  />
                </div>

                <ConversionEstimateBox
                  estimate={editEpEstimate}
                  liveProgress={editEpProgress}
                  onCancelLive={handleCancelEditEpContent}
                />

                {editEpError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#991B1B]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
                  >
                    {editEpError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={Boolean(editEpProgress?.active)}
                    onClick={() => setShowEditEpContent(false)}
                    className="px-3 py-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917] disabled:opacity-40"
                  >
                    Hủy
                  </button>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={
                        Boolean(editEpProgress?.active) ||
                        editEpRawText.trim().length < 5
                      }
                      onClick={handleUpdateActiveEpisodeManual}
                      className="rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3.5 py-2 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                    >
                      Cập nhật thủ công
                    </button>
                    <button
                      type="submit"
                      disabled={
                        Boolean(editEpProgress?.active) ||
                        editEpRawText.trim().length < 10
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-medium text-white hover:bg-[#172E6E] disabled:opacity-50 whitespace-nowrap"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Phân vai lại bằng AI
                    </button>
                  </div>
                </div>
              </form>
            )}

            {confirmDeleteEp && safeEpisodes.length > 1 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2DCD2] bg-[#F3EFE7]/80 px-3.5 py-2 text-xs">
                <span className="text-[#57534E]">
                  Xóa <strong className="text-[#1C1917]">{activeEpisode.title}</strong> khỏi dự án? Sổ Nhân Vật dùng chung vẫn được giữ nguyên.
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteEp(false)}
                    className="text-[#57534E] hover:text-[#1C1917]"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteActiveEpisode}
                    className="font-semibold text-[#991B1B] hover:underline"
                  >
                    Xác nhận xóa tập
                  </button>
                </div>
              </div>
            )}

            {/* Inline Add Episode Drawer (keeps shared cast + live conversion forecast & countdown) */}
            {showAddEpisode && (
              <form
                onSubmit={handleAddEpisodesWithAI}
                className="mt-4 space-y-4 rounded-xl border border-[#D8D1C5] bg-[#F3EFE7]/65 p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-base font-semibold text-[#1C1917]">
                      Thêm tập mới vào dự án
                    </h3>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      AI tự giữ đúng giọng của {safeCharacters.length} nhân vật hiện có trong Sổ Nhân Vật và chỉ thêm vai mới nếu xuất hiện.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isAddingEpBusy}
                    onClick={() => setShowAddEpisode(false)}
                    aria-label="Đóng khung thêm tập"
                    className="rounded p-1 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917] disabled:opacity-40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-[200px] flex-1">
                    <label className="mb-1 block text-xs font-medium text-[#57534E]">
                      Tên tập mới (bỏ trống sẽ đặt Tập {safeEpisodes.length + 1})
                    </label>
                    <input
                      type="text"
                      disabled={isAddingEpBusy}
                      value={newEpTitle}
                      onChange={(e) => setNewEpTitle(e.target.value)}
                      placeholder={`Ví dụ: Tập ${safeEpisodes.length + 1}: Đêm Sương Xuống`}
                      className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={isAddingEpBusy}
                    onClick={() => addEpFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-xs font-medium text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1C1917] whitespace-nowrap"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    Tải tệp .txt
                  </button>
                  <input
                    ref={addEpFileRef}
                    type="file"
                    accept=".txt,.md,text/plain"
                    onChange={handleAddEpFileUpload}
                    className="hidden"
                  />
                </div>

                <div>
                  <textarea
                    rows={6}
                    disabled={isAddingEpBusy}
                    value={newEpRawText}
                    onChange={(e) => {
                      setNewEpRawText(e.target.value);
                      if (addEpError) setAddEpError(null);
                    }}
                    placeholder="Dán nội dung tập tiếp theo (hoặc dán nhiều chương cùng lúc để tách tự động)..."
                    className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-4 py-3 font-serif text-base leading-relaxed text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>

                {newEpHasMulti && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2DCD2] bg-[#FBF9F5] px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-[#1C1917]">
                      <Layers className="h-3.5 w-3.5 text-[#1E3A8A]" />
                      <span>
                        Phát hiện {newEpDetectedChapters.length} chương trong đoạn vừa dán
                      </span>
                    </div>
                    <div className="flex items-center gap-1 rounded-md bg-[#F3EFE7] p-0.5">
                      <button
                        type="button"
                        disabled={isAddingEpBusy}
                        onClick={() => setSplitNewEpChapters(true)}
                        className={`rounded px-2 py-1 text-xs font-medium ${
                          splitNewEpChapters
                            ? "bg-[#FBF9F5] text-[#1E3A8A]"
                            : "text-[#57534E]"
                        }`}
                      >
                        Thêm {newEpDetectedChapters.length} tập
                      </button>
                      <button
                        type="button"
                        disabled={isAddingEpBusy}
                        onClick={() => setSplitNewEpChapters(false)}
                        className={`rounded px-2 py-1 text-xs font-medium ${
                          !splitNewEpChapters
                            ? "bg-[#FBF9F5] text-[#1E3A8A]"
                            : "text-[#57534E]"
                        }`}
                      >
                        Gộp 1 tập
                      </button>
                    </div>
                  </div>
                )}

                <ConversionEstimateBox
                  estimate={newEpEstimate}
                  liveProgress={addEpProgress}
                  onCancelLive={handleCancelAddEpisode}
                />

                {addEpError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#991B1B]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
                  >
                    {addEpError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={isAddingEpBusy || newEpRawText.trim().length < 5}
                    onClick={handleAddEpisodesManual}
                    className="rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3.5 py-2 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                  >
                    Thêm tập thủ công
                  </button>
                  <button
                    type="submit"
                    disabled={isAddingEpBusy || newEpRawText.trim().length < 10}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-medium text-white hover:bg-[#172E6E] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {effectiveNewEpisodes.length > 1
                      ? `Phân vai ${effectiveNewEpisodes.length} tập mới`
                      : "Phân vai tập mới"}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

          {/* Hidden shared file input for uploading custom segment SFX */}
          <input
            ref={customSfxInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={handleCustomSfxFileSelected}
          />

          {/* Literary Manuscript Segments */}
          <div className="mt-5 space-y-4">
            {safeSegments.map((segment, index) => {
              const char = charMap.get(segment.characterId) || fallbackChar;
              const isCurrent = activeIndex === index;
              const isThisPlaying = isCurrent && isPlaying;
              const isLoadingThis = loadingSegmentId === segment.id;
              const isReady = cachedSegmentIds.has(segment.id);
              const isEditing = editingSegmentId === segment.id;
              const useDropCap =
                index === 0 && !isEditing && char?.role === "narrator";

              return (
                <section
                  key={segment.id}
                  ref={(el) => {
                    segmentRefs.current[segment.id] = el;
                  }}
                  className={`group rounded-2xl border px-5 py-5 backdrop-blur-md transition-[transform,background-color,border-color,box-shadow] duration-200 sm:px-7 ${
                    isCurrent
                      ? "border-[#1E3A8A]/40 bg-[#FAF7F0]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_12px_28px_-18px_rgba(30,58,138,0.32)]"
                      : "border-[#E5DFD3]/85 bg-white/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.88)] hover:border-[#CEC5B6] hover:bg-white/92 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.96),0_10px_24px_-18px_rgba(28,25,23,0.22)]"
                  }`}
                >
                  {/* Segment Top Metadata Line (Zero-pill clean typography) */}
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-[11px] text-[#78716C] tabular-nums transition-colors group-hover:text-[#57534E]">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span aria-hidden="true" className="text-[#D6CEBE]">
                        ·
                      </span>
                      {isThisPlaying && !isLoadingThis && (
                        <SoundWaveBars
                          active
                          color={char?.inkColor || "#1E3A8A"}
                          size="sm"
                        />
                      )}
                      <span
                        className="font-semibold"
                        style={{ color: char?.inkColor || "#1E3A8A" }}
                      >
                        {char?.name || "Người kể chuyện"}
                      </span>
                      {char?.regionalAccent && char.regionalAccent !== "bac_hanoi" && (
                        <>
                          <span aria-hidden="true" className="text-[#D6CEBE]">
                            ·
                          </span>
                          <span className="text-[11px] font-medium text-[#1E3A8A]/85">
                            {getRegionalAccentOption(char.regionalAccent).shortLabel}
                          </span>
                        </>
                      )}
                      {segment.emotion && (
                        <>
                          <span aria-hidden="true" className="text-[#D6CEBE]">
                            ·
                          </span>
                          <span className="italic text-[#57534E]">
                            {segment.emotion}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-[#D6CEBE]">
                        ·
                      </span>
                      <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                        nghỉ{" "}
                        {effectivePauseSchedule[index]?.pauseAfterMs ??
                          segment.pauseAfterMs}
                        ms
                        {effectivePauseSchedule[index]?.breakCue && (
                          <button
                            type="button"
                            onClick={() => {
                              const cue = effectivePauseSchedule[index]?.breakCue;
                              if (!cue) return;
                              playLiveBreathCue({
                                pauseMs:
                                  effectivePauseSchedule[index]?.pauseAfterMs ??
                                  (cue === "sip-water" ? 900 : 700),
                                preset: cue,
                                tone: voiceNameToBreathTone(char?.voiceName),
                                seed: index + 1,
                              });
                            }}
                            title={`Nghe thử âm nghỉ: ${getBreakCueShortLabel(
                              effectivePauseSchedule[index]?.breakCue ?? null
                            )}`}
                            className="ml-1 inline-flex items-center gap-0.5 font-sans italic text-[#1E3A8A] hover:underline"
                          >
                            ·{" "}
                            {getBreakCueShortLabel(
                              effectivePauseSchedule[index]?.breakCue ?? null
                            )}
                            <Wind className="h-2.5 w-2.5 inline-block" />
                          </button>
                        )}
                      </span>
                      {isLoadingThis && (
                        <>
                          <span aria-hidden="true" className="text-[#D6CEBE]">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-[#1E3A8A]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Đang tạo giọng
                          </span>
                        </>
                      )}
                      {!isLoadingThis && isReady && (
                        <>
                          <span aria-hidden="true" className="text-[#D6CEBE]">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-[#14532D]">
                            <Check className="h-3 w-3" />
                            Sẵn sàng
                          </span>
                        </>
                      )}
                    </div>

                    {/* Affordance-only action controls */}
                    <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:translate-y-0.5 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:focus-within:translate-y-0 sm:focus-within:opacity-100 transition-[opacity,transform] duration-150">
                      <button
                        type="button"
                        onClick={() =>
                          isThisPlaying
                            ? onTogglePlayPause()
                            : onPlaySegment(index)
                        }
                        title={isThisPlaying ? "Tạm dừng" : "Đọc từ đoạn này"}
                        aria-label={
                          isThisPlaying
                            ? "Tạm dừng đoạn này"
                            : `Đọc đoạn ${index + 1}`
                        }
                        className="tactile-press rounded-md p-1.5 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1E3A8A]"
                      >
                        {isLoadingThis ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A8A]" />
                        ) : isThisPlaying ? (
                          <Pause className="h-3.5 w-3.5 text-[#1E3A8A]" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setEditingSegmentId(isEditing ? null : segment.id)
                        }
                        title={
                          segment.sfx
                            ? `Chỉnh hiệu ứng: ${getSfxDisplayLabel(segment.sfx)}`
                            : "Gắn tiếng động (sấm, mưa, rầm, xe cộ...) cho đoạn này"
                        }
                        aria-label={`Gắn hoặc chỉnh tiếng động đoạn ${index + 1}`}
                        className={`tactile-press rounded-md p-1.5 ${
                          segment.sfx
                            ? "text-[#1E3A8A] hover:bg-[#EAE4D9]"
                            : "text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1E3A8A]"
                        }`}
                      >
                        <AudioLines className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setEditingSegmentId(isEditing ? null : segment.id)
                        }
                        title="Sửa câu thoại, nhân vật, tiếng động & nhịp thở"
                        aria-label={`Chỉnh sửa đoạn ${index + 1}`}
                        className={`tactile-press rounded-md p-1.5 ${
                          isEditing
                            ? "bg-[#1E3A8A] text-white"
                            : "text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
                        }`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleInsertSegmentAfter(index)}
                        title="Thêm đoạn mới bên dưới"
                        aria-label="Thêm đoạn mới bên dưới"
                        className="tactile-press rounded-md p-1.5 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>

                      {safeSegments.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSegment(segment.id)}
                          title="Xóa đoạn này"
                          aria-label={`Xóa đoạn ${index + 1}`}
                          className="tactile-press rounded-md p-1.5 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#991B1B]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Manuscript Body or Inline Editor */}
                  {isEditing ? (
                    <div className="animate-dropdown-enter mt-3 space-y-3 border-t border-[#E2DCD2] pt-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[#57534E]">
                            Nhân vật đọc đoạn này
                          </label>
                          <select
                            value={segment.characterId}
                            onChange={(e) =>
                              handleUpdateSegment(segment.id, {
                                characterId: e.target.value,
                              })
                            }
                            className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
                          >
                            {safeCharacters.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.voiceName})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#57534E]">
                            <span>Khoảng nghỉ sau câu</span>
                            <span className="font-mono tabular-nums text-[#1C1917]">
                              {segment.pauseAfterMs} ms
                            </span>
                          </label>
                          <input
                            type="range"
                            min={50}
                            max={1400}
                            step={50}
                            value={segment.pauseAfterMs}
                            onChange={(e) =>
                              handleUpdateSegment(segment.id, {
                                pauseAfterMs: Number(e.target.value),
                              })
                            }
                            className="mt-2 w-full accent-[#1E3A8A]"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-medium text-[#57534E]">
                            Nội dung lời đọc (chèn điểm lấy hơi tại vị trí con trỏ)
                          </label>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {BREATH_CUES.map((cue) => (
                              <button
                                key={cue.token}
                                type="button"
                                title={cue.hint}
                                onClick={() =>
                                  handleInsertCueAtCursor(segment, cue.token)
                                }
                                className="rounded border border-[#D8D1C5] bg-[#FBF9F5] px-2 py-0.5 text-[11px] font-medium text-[#1C1917] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap"
                              >
                                + {cue.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <textarea
                          ref={textareaRef}
                          rows={3}
                          value={segment.text}
                          onChange={(e) =>
                            handleUpdateSegment(segment.id, {
                              text: e.target.value,
                            })
                          }
                          placeholder="Nhập lời dẫn hoặc lời thoại của nhân vật..."
                          className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3.5 py-2.5 font-serif text-base leading-relaxed text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#57534E]">
                          Sắc thái cảm xúc & cách nhấn nhá
                        </label>
                        <input
                          type="text"
                          value={segment.emotion}
                          onChange={(e) =>
                            handleUpdateSegment(segment.id, {
                              emotion: e.target.value,
                            })
                          }
                          placeholder="Ví dụ: Thì thầm hồi hộp, nhấn nhẹ cuối câu..."
                          className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
                        />
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#78716C]">
                          <span>Gợi ý:</span>
                          {QUICK_EMOTIONS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                handleUpdateSegment(segment.id, {
                                  emotion: preset,
                                })
                              }
                              className="underline decoration-[#D8D1C5] underline-offset-2 hover:text-[#1E3A8A]"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Sound Effect (SFX) Picker & Timing / Intensity Controls */}
                      <div className="space-y-2.5 rounded-lg border border-[#E2DCD2] bg-[#FBF9F5]/90 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-[#1C1917]">
                            <AudioLines className="h-3.5 w-3.5 text-[#1E3A8A]" />
                            <span>
                              Hiệu ứng tiếng động ({SFX_CATALOG.length} mẫu có sẵn)
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={uploadingSfxSegmentId === segment.id}
                            onClick={() => {
                              pendingSfxUploadSegIdRef.current = segment.id;
                              customSfxInputRef.current?.click();
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A8A] hover:underline disabled:opacity-50 whitespace-nowrap"
                          >
                            {uploadingSfxSegmentId === segment.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <FileUp className="h-3 w-3" />
                            )}
                            Tải file .mp3 / .wav riêng
                          </button>
                        </div>

                        {/* Currently Selected SFX Summary */}
                        {segment.sfx && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1E3A8A]/25 bg-white px-2.5 py-2">
                            <div className="min-w-0 flex items-center gap-2 text-xs">
                              <Check className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                              <span className="font-medium text-[#1C1917] truncate">
                                {getSfxDisplayLabel(segment.sfx)}
                              </span>
                              <span aria-hidden="true" className="text-[#C7BFAF]">
                                ·
                              </span>
                              <span className="text-[11px] text-[#57534E] whitespace-nowrap">
                                {segment.sfx.mode === "ambience"
                                  ? "Âm nền nhẹ"
                                  : SFX_TIMING_LABELS[segment.sfx.timing || "middle"]}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (segment.sfx) {
                                    void playLiveSfxPreview(segment.sfx);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-[#D8D1C5] bg-[#FBF9F5] px-2.5 py-1 text-[11px] font-medium text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap"
                              >
                                <Play className="h-2.5 w-2.5" />
                                Nghe thử
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateSegment(segment.id, { sfx: null })
                                }
                                className="rounded-md px-2 py-1 text-[11px] text-[#78716C] hover:text-[#991B1B] whitespace-nowrap"
                              >
                                Gỡ
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Search + Categorized SFX Library & Custom Folders */}
                        {(() => {
                          const q = normalizeViSearch(sfxSearchQuery);
                          const isSearching = q.length > 0;
                          const matchedBuiltins = isSearching
                            ? SFX_CATALOG.filter((item) => {
                                const hay = normalizeViSearch(
                                  `${item.label} ${item.hint} ${item.keywords}`
                                );
                                return hay.includes(q);
                              })
                            : sfxCategoryTab === "custom" ||
                                sfxCategoryTab.startsWith("folder:")
                              ? []
                              : SFX_CATALOG.filter(
                                  (item) => item.category === sfxCategoryTab
                                );
                          const matchedCustom = isSearching
                            ? customSfxList.filter((c) =>
                                normalizeViSearch(c.name).includes(q)
                              )
                            : sfxCategoryTab === "custom"
                              ? customSfxList
                              : customSfxList.filter(
                                  (c) => c.folderId === sfxCategoryTab
                                );

                          return (
                            <div className="space-y-2">
                              <div className="relative">
                                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#78716C]" />
                                <input
                                  type="text"
                                  value={sfxSearchQuery}
                                  onChange={(e) => setSfxSearchQuery(e.target.value)}
                                  placeholder="Tìm nhanh tiếng động (vd: đá, tát, xương gãy, hét, cười ma, sấm, mưa...)"
                                  className="w-full rounded-lg border border-[#D8D1C5] bg-white py-1.5 pl-8 pr-7 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
                                />
                                {sfxSearchQuery && (
                                  <button
                                    type="button"
                                    onClick={() => setSfxSearchQuery("")}
                                    aria-label="Xóa từ khóa tìm tiếng động"
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917]"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>

                              {!isSearching && (
                                <div className="flex flex-wrap items-center gap-1">
                                  {SFX_CATEGORIES.map((cat) => {
                                    const active = sfxCategoryTab === cat.id;
                                    const count =
                                      SFX_CATALOG.filter(
                                        (s) => s.category === cat.id
                                      ).length +
                                      customSfxList.filter(
                                        (c) => c.folderId === cat.id
                                      ).length;
                                    return (
                                      <button
                                        key={cat.id}
                                        type="button"
                                        onClick={() => setSfxCategoryTab(cat.id)}
                                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums ${
                                          active
                                            ? "bg-[#1E3A8A] text-white"
                                            : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
                                        }`}
                                      >
                                        {cat.shortLabel} ({count})
                                      </button>
                                    );
                                  })}
                                  {customSfxFolders.map((folder) => {
                                    const count = customSfxList.filter(
                                      (c) => c.folderId === folder.id
                                    ).length;
                                    const active = sfxCategoryTab === folder.id;
                                    return (
                                      <button
                                        key={folder.id}
                                        type="button"
                                        onClick={() => setSfxCategoryTab(folder.id)}
                                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums ${
                                          active
                                            ? "bg-[#1E3A8A] text-white"
                                            : "border border-[#D8D1C5] bg-white text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                                        }`}
                                      >
                                        {folder.name} ({count})
                                      </button>
                                    );
                                  })}
                                  {customSfxList.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setSfxCategoryTab("custom")}
                                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums ${
                                        sfxCategoryTab === "custom"
                                          ? "bg-[#1E3A8A] text-white"
                                          : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
                                      }`}
                                    >
                                      Tệp riêng ({customSfxList.length})
                                    </button>
                                  )}
                                </div>
                              )}

                              <div className="max-h-48 overflow-y-auto overscroll-contain divide-y divide-[#EDE8DF] rounded-lg border border-[#E2DCD2] bg-white">
                                {matchedBuiltins.length === 0 &&
                                matchedCustom.length === 0 ? (
                                  <p className="px-3 py-4 text-center text-xs text-[#78716C]">
                                    Không thấy tiếng động khớp với “{sfxSearchQuery}”.
                                  </p>
                                ) : (
                                  <>
                                    {matchedBuiltins.map((item) => {
                                      const isSelected =
                                        segment.sfx?.sfxId === item.id;
                                      return (
                                        <div
                                          key={item.id}
                                          className={`flex items-center justify-between gap-2 px-2.5 py-2 transition-colors ${
                                            isSelected
                                              ? "bg-[#1E3A8A]/[0.06]"
                                              : "hover:bg-[#FBF9F5]"
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleSelectSegmentSfx(
                                                segment.id,
                                                item.id
                                              )
                                            }
                                            className="min-w-0 flex-1 text-left"
                                          >
                                            <div className="flex items-center gap-1.5">
                                              {isSelected && (
                                                <Check className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                                              )}
                                              <span
                                                className={`text-xs font-medium truncate ${
                                                  isSelected
                                                    ? "text-[#1E3A8A]"
                                                    : "text-[#1C1917]"
                                                }`}
                                              >
                                                {item.label}
                                              </span>
                                            </div>
                                            <p className="mt-0.5 text-[11px] text-[#78716C] truncate">
                                              <span>
                                                {item.mode === "ambience"
                                                  ? "Nền nhẹ"
                                                  : "Nhấn"}
                                              </span>
                                              <span className="mx-1 text-[#C7BFAF]">
                                                ·
                                              </span>
                                              <span>{item.hint}</span>
                                              {builtinSfxOverrides[item.id] && (
                                                <>
                                                  <span className="mx-1 text-[#C7BFAF]">
                                                    ·
                                                  </span>
                                                  <span className="font-medium text-[#1E3A8A]">
                                                    Đã thay âm riêng
                                                  </span>
                                                </>
                                              )}
                                            </p>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              void playLiveSfxPreview({
                                                sfxId: item.id,
                                                mode: item.mode,
                                                timing: item.defaultTiming,
                                                level: "medium",
                                              });
                                            }}
                                            title={`Nghe thử ${item.label}`}
                                            aria-label={`Nghe thử ${item.label}`}
                                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E2DCD2] bg-[#FBF9F5] text-[#57534E] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                                          >
                                            <Play className="h-3 w-3" />
                                          </button>
                                        </div>
                                      );
                                    })}

                                    {matchedCustom.map((c) => {
                                      const isSelected =
                                        segment.sfx?.sfxId === c.id;
                                      return (
                                        <div
                                          key={c.id}
                                          className={`flex items-center justify-between gap-2 px-2.5 py-2 transition-colors ${
                                            isSelected
                                              ? "bg-[#1E3A8A]/[0.06]"
                                              : "hover:bg-[#FBF9F5]"
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleSelectSegmentSfx(
                                                segment.id,
                                                c.id
                                              )
                                            }
                                            className="min-w-0 flex-1 text-left"
                                          >
                                            <div className="flex items-center gap-1.5">
                                              {isSelected && (
                                                <Check className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                                              )}
                                              <span
                                                className={`text-xs font-medium truncate ${
                                                  isSelected
                                                    ? "text-[#1E3A8A]"
                                                    : "text-[#1C1917]"
                                                }`}
                                              >
                                                {c.name}
                                              </span>
                                            </div>
                                            <p className="mt-0.5 text-[11px] text-[#78716C]">
                                              Tệp tải lên ·{" "}
                                              {c.mode === "ambience"
                                                ? "Nền nhẹ"
                                                : "Nhấn"}
                                            </p>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              void playLiveSfxPreview({
                                                sfxId: c.id,
                                                mode: c.mode,
                                                timing: "start",
                                                level: "medium",
                                                customName: c.name,
                                              });
                                            }}
                                            title={`Nghe thử ${c.name}`}
                                            aria-label={`Nghe thử ${c.name}`}
                                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E2DCD2] bg-[#FBF9F5] text-[#57534E] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                                          >
                                            <Play className="h-3 w-3" />
                                          </button>
                                        </div>
                                      );
                                    })}
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {segment.sfx && (
                          <div className="space-y-1.5 pt-0.5 text-[11px] text-[#57534E]">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                              {segment.sfx.sfxId.startsWith("custom:") && (
                                <div className="flex items-center gap-1.5">
                                  <span>Kiểu hòa trộn:</span>
                                  {(["oneshot", "ambience"] as SfxMode[]).map(
                                    (m) => (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() =>
                                          handleUpdateSegment(segment.id, {
                                            sfx: segment.sfx
                                              ? { ...segment.sfx, mode: m }
                                              : null,
                                          })
                                        }
                                        className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
                                          segment.sfx?.mode === m
                                            ? "bg-[#1E3A8A] text-white"
                                            : "bg-[#F3EFE7] text-[#57534E] hover:text-[#1C1917]"
                                        }`}
                                      >
                                        {m === "oneshot" ? "Nhấn lúc đọc" : "Nền nhẹ"}
                                      </button>
                                    )
                                  )}
                                </div>
                              )}

                              {segment.sfx.mode === "oneshot" ? (
                                <div className="flex items-center gap-1.5">
                                  <span>Thời điểm:</span>
                                  {(["start", "middle", "end"] as SfxTiming[]).map(
                                    (timing) => (
                                      <button
                                        key={timing}
                                        type="button"
                                        onClick={() =>
                                          handleUpdateSegment(segment.id, {
                                            sfx: segment.sfx
                                              ? { ...segment.sfx, timing }
                                              : null,
                                          })
                                        }
                                        className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
                                          segment.sfx?.timing === timing
                                            ? "bg-[#1E3A8A] text-white"
                                            : "bg-[#F3EFE7] text-[#57534E] hover:text-[#1C1917]"
                                        }`}
                                      >
                                        {SFX_TIMING_LABELS[timing]}
                                      </button>
                                    )
                                  )}
                                </div>
                              ) : (
                                <span className="italic text-[#78716C]">
                                  Hòa trộn làm tiếng nền êm nhẹ, tự mở và tắt dần theo đoạn đọc.
                                </span>
                              )}

                              <div className="flex items-center gap-1.5">
                                <span>Âm lượng:</span>
                                {(["soft", "medium", "strong"] as SfxLevel[]).map(
                                  (lvl) => (
                                    <button
                                      key={lvl}
                                      type="button"
                                      onClick={() =>
                                        handleUpdateSegment(segment.id, {
                                          sfx: segment.sfx
                                            ? { ...segment.sfx, level: lvl }
                                            : null,
                                        })
                                      }
                                      className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
                                        (segment.sfx?.level || "medium") === lvl
                                          ? "bg-[#1E3A8A] text-white"
                                          : "bg-[#F3EFE7] text-[#57534E] hover:text-[#1C1917]"
                                      }`}
                                    >
                                      {SFX_LEVEL_LABELS[lvl]}
                                    </button>
                                  )
                                )}
                              </div>
                            </div>

                            {segment.sfx.mode === "oneshot" &&
                              segment.sfx.timing === "end" && (
                                <p className="italic text-[#78716C]">
                                  Đọc xong câu sẽ vang trọn tiếng động này rồi mới chuyển sang câu kế tiếp.
                                </p>
                              )}
                          </div>
                        )}

                        {sfxUploadError && (
                          <p className="text-[11px] text-[#991B1B]">{sfxUploadError}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {voiceMode === "ai" && safeSegments.length - readyCount > 1 ? (
                          <span className="text-[11px] text-[#78716C]">
                            Khi nghe thử sẽ tự gộp chung với các đoạn chưa tạo giọng cùng lượt.
                          </span>
                        ) : (
                          <span />
                        )}
                        <div className="flex items-center gap-2">
                          {voiceMode === "ai" && uncachedBatchCount >= 1 && (
                            <button
                              type="button"
                              disabled={batchGenProgress.active}
                              onClick={() => {
                                setEditingSegmentId(null);
                                onPreSynthesizeEpisode();
                              }}
                              title="Gom đoạn vừa sửa cùng tất cả các đoạn chưa tạo giọng trong tập thành ít lượt gọi nhất"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E3A8A]/35 bg-[#F3EFE7] px-3 py-1.5 text-xs font-medium text-[#1E3A8A] hover:border-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              Gộp tạo cả tập ({uncachedBatchCount} lượt)
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onPlaySegment(index)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-1.5 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Nghe thử đoạn này
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSegmentId(null)}
                            className="rounded-lg bg-[#1E3A8A] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#172E6E] whitespace-nowrap"
                          >
                            Xong
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div
                        onClick={() => onPlaySegment(index)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onPlaySegment(index);
                          }
                        }}
                        className={`max-w-[74ch] font-serif text-[18px] leading-[1.85] text-[#1C1917] cursor-pointer ${
                          useDropCap ? "drop-cap" : ""
                        } ${char?.role === "character" ? "pl-3 sm:pl-5" : ""}`}
                      >
                        {segment.text ? (
                          char?.role === "character" ? (
                            <span>
                              “{renderManuscriptText(segment.text, showBreathCues)}”
                            </span>
                          ) : (
                            renderManuscriptText(segment.text, showBreathCues)
                          )
                        ) : (
                          <span className="italic text-[#A8A29E]">
                            Đoạn trống — bấm biểu tượng bút để nhập lời đọc...
                          </span>
                        )}
                      </div>

                      {segment.sfx && (
                        <div className="mt-4 border-t border-[#ECE6DA] pt-3">
                          <div
                            className={`inline-flex flex-wrap items-center gap-2 rounded-lg border px-3 py-1 text-[11px] ${
                              sfxEnabled
                                ? "border-[#DED7CA] bg-[#F7F4ED] text-[#1C1917]"
                                : "border-[#E5DFD3] bg-[#F7F4ED]/55 text-[#78716C]"
                            }`}
                          >
                            <Volume2 className="h-3.5 w-3.5 text-[#57534E] shrink-0" />
                            <span className="font-medium">
                              {getSfxDisplayLabel(segment.sfx)}
                            </span>
                            <span aria-hidden="true" className="text-[#C7BFAF]">
                              ·
                            </span>
                            <span className="text-[#57534E]">
                              {segment.sfx.mode === "ambience"
                                ? "Nền nhẹ"
                                : SFX_TIMING_LABELS[segment.sfx.timing || "middle"]}
                            </span>
                            <span aria-hidden="true" className="text-[#C7BFAF]">
                              ·
                            </span>
                            <span className="text-[#57534E]">
                              {SFX_LEVEL_LABELS[segment.sfx.level || "medium"]}
                            </span>
                            {!sfxEnabled && (
                              <span className="italic text-[#78716C]">(đang tắt)</span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (segment.sfx) {
                                  void playLiveSfxPreview(segment.sfx);
                                }
                              }}
                              title="Nghe thử hiệu ứng tiếng động"
                              className="tactile-press inline-flex items-center gap-0.5 font-semibold text-[#1E3A8A] hover:underline"
                            >
                              Thử
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingSegmentId(segment.id);
                              }}
                              className="tactile-press text-[#57534E] hover:text-[#1C1917]"
                            >
                              Sửa
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdateSegment(segment.id, { sfx: null });
                              }}
                              title="Gỡ tiếng động khỏi đoạn này"
                              aria-label="Gỡ tiếng động"
                              className="tactile-press text-[#78716C] hover:text-[#991B1B]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>
              );
            })}
          </div>

          {/* Editorial chapter-ending music marker */}
          {outroPreset !== "off" && safeSegments.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DCD2] bg-[#F3EFE7]/60 px-4 py-2.5 text-xs text-[#57534E]">
              <div className="flex items-center gap-2 min-w-0">
                <Music className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                <span className="truncate">
                  Nhạc kết chương:{" "}
                  <span className="font-medium text-[#1C1917]">
                    {activeOutroLabel}
                  </span>{" "}
                  · Tự động vang lên khi đọc hết tập và ghép vào cuối tệp .wav
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleToggleOutroPreview(outroPreset)}
                className="tactile-press inline-flex items-center gap-1 font-medium text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0"
              >
                {playingOutroId === outroPreset ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    Dừng nghe thử
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3" />
                    Nghe thử nhạc kết
                  </>
                )}
              </button>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DCD2] pt-5">
            <button
              type="button"
              onClick={() => handleInsertSegmentAfter(safeSegments.length - 1)}
              className="chip-spring tactile-press inline-flex items-center gap-2 rounded-xl border border-[#D8D1C5] bg-[#FBF9F5] px-4 py-2 text-sm font-medium text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
            >
              <Plus className="h-4 w-4" />
              Thêm đoạn thoại mới
            </button>

            {nextEpisode ? (
              <button
                type="button"
                onClick={() => onSelectEpisode(nextEpisode.id)}
                className="chip-spring tactile-press inline-flex items-center gap-2 rounded-xl bg-[#EEF2FA] px-4 py-2 text-sm font-medium text-[#1E3A8A] hover:bg-[#E1E8F7]"
              >
                <span>Đọc tiếp: {nextEpisode.title}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setShowAddEpisode(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="tactile-press inline-flex items-center gap-1.5 text-sm font-medium text-[#1E3A8A] hover:underline"
              >
                <Plus className="h-4 w-4" />
                Thêm tập tiếp theo
              </button>
            )}
          </div>
      </article>
    </div>
  );
}
