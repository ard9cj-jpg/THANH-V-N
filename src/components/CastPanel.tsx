import { useEffect, useMemo, useRef, useState } from "react";
import {
  Layers,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  CHARACTER_ARCHETYPES,
  CHARACTER_INK_PALETTE,
  Character,
  Episode,
  REGIONAL_ACCENT_OPTIONS,
  RegionalAccent,
  TTS_MODEL_OPTIONS,
  TtsModelPreference,
  VOICE_OPTIONS,
  VoiceName,
  getRegionalAccentOption,
  getTtsModelOption,
  resolveCharacterTtsTier,
  resolveEffectiveTtsModel,
} from "../types";
import {
  BrowserVoiceOption,
  subscribeBrowserVoices,
} from "../utils/browserTts";
import {
  findConsolidatableStoryMinorCharacters,
  isSupportingCharacterId,
} from "../utils/castOptimizer";
import { SoundWaveBars } from "./SoundWaveBars";

interface CastPanelProps {
  characters: Character[];
  episodes: Episode[];
  activeEpisodeId: string;
  segmentCountByChar: Record<string, number>;
  previewingCharId: string | null;
  syncingCharId: string | null;
  variant?: "rail" | "popover";
  onClose?: () => void;
  onPreviewCharacter: (character: Character) => void;
  onRegenerateCharacterAudio: (characterId: string) => void;
  onAddCharacter: (character: Omit<Character, "id">) => void;
  onUpdateCharacter: (character: Character) => void;
  onDeleteCharacter: (characterId: string) => void;
  onConsolidateMinorCharacters: () => void;
}

interface CharacterDraft {
  name: string;
  role: "narrator" | "character";
  gender?: "male" | "female";
  voiceName: VoiceName;
  ttsModel: TtsModelPreference;
  regionalAccent: RegionalAccent;
  toneTag: string;
  voicePersona: string;
  inkColor: string;
  browserVoiceURI: string;
  browserPitch: number;
  browserRate: number;
}

const DEFAULT_PITCH_BY_VOICE: Record<VoiceName, number> = {
  Charon: 0.84,
  Fenrir: 0.9,
  Kore: 1.04,
  Puck: 1.12,
  Zephyr: 1.18,
};

const EMPTY_DRAFT: CharacterDraft = {
  name: "",
  role: "character",
  voiceName: "Puck",
  ttsModel: "auto",
  regionalAccent: "bac_hanoi",
  toneTag: "Tự nhiên, truyền cảm",
  voicePersona:
    "Giọng nói tiếng Việt tự nhiên như người bình thường, có lấy hơi nhẹ, nhả chữ rõ ràng và nhấn nhá theo cảm xúc câu thoại.",
  inkColor: "#14532D",
  browserVoiceURI: "",
  browserPitch: 1.12,
  browserRate: 1.0,
};

function getCharacterMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    const first = words[0][0] || "";
    const last = words[words.length - 1][0] || "";
    return `${first}${last}`.toLocaleUpperCase("vi-VN");
  }
  if (words.length === 1 && words[0].length > 0) {
    return words[0].slice(0, 1).toLocaleUpperCase("vi-VN");
  }
  return "?";
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace("#", "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(30, 58, 138, ${alpha})`;
}

export function CastPanel({
  characters,
  episodes,
  activeEpisodeId,
  segmentCountByChar,
  previewingCharId,
  syncingCharId,
  variant = "rail",
  onClose,
  onPreviewCharacter,
  onRegenerateCharacterAudio,
  onAddCharacter,
  onUpdateCharacter,
  onDeleteCharacter,
  onConsolidateMinorCharacters,
}: CastPanelProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CharacterDraft>(EMPTY_DRAFT);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmConsolidate, setConfirmConsolidate] = useState(false);
  const [consolidateFeedback, setConsolidateFeedback] = useState<string | null>(null);
  const [browserVoices, setBrowserVoices] = useState<BrowserVoiceOption[]>([]);
  // Default to active episode ("episode") per user preference; switchable to "all" or any specific chapter
  const [scopeMode, setScopeMode] = useState<"episode" | "all">("episode");
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>(activeEpisodeId);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return subscribeBrowserVoices(setBrowserVoices);
  }, []);

  useEffect(() => {
    if (!consolidateFeedback) return;
    const timer = window.setTimeout(() => setConsolidateFeedback(null), 4500);
    return () => window.clearTimeout(timer);
  }, [consolidateFeedback]);

  const minorPreview = useMemo(
    () => findConsolidatableStoryMinorCharacters(characters, episodes, 2),
    [characters, episodes]
  );

  useEffect(() => {
    if (minorPreview.candidates.length === 0) {
      setConfirmConsolidate(false);
    }
  }, [minorPreview.candidates.length]);

  // Keep chapter filter synced when the user switches active episode
  useEffect(() => {
    setSelectedEpisodeId(activeEpisodeId);
  }, [activeEpisodeId]);

  const effectiveEpisode = useMemo(() => {
    return (
      episodes.find((ep) => ep.id === selectedEpisodeId) ||
      episodes.find((ep) => ep.id === activeEpisodeId) ||
      episodes[0] ||
      null
    );
  }, [episodes, selectedEpisodeId, activeEpisodeId]);

  // Count lines per character inside the selected episode
  const episodeCountByChar = useMemo(() => {
    const counts: Record<string, number> = {};
    if (effectiveEpisode && Array.isArray(effectiveEpisode.segments)) {
      effectiveEpisode.segments.forEach((seg) => {
        counts[seg.characterId] = (counts[seg.characterId] || 0) + 1;
      });
    }
    return counts;
  }, [effectiveEpisode]);

  // Count lines per character inside the currently playing activeEpisode (for sync button)
  const activeEpisodeCountByChar = useMemo(() => {
    const counts: Record<string, number> = {};
    const activeEp = episodes.find((ep) => ep.id === activeEpisodeId) || episodes[0];
    if (activeEp && Array.isArray(activeEp.segments)) {
      activeEp.segments.forEach((seg) => {
        counts[seg.characterId] = (counts[seg.characterId] || 0) + 1;
      });
    }
    return counts;
  }, [episodes, activeEpisodeId]);

  // Count how many distinct episodes each character appears in across the story
  const episodeAppearancesByChar = useMemo(() => {
    const map: Record<string, number> = {};
    episodes.forEach((ep) => {
      const seen = new Set<string>();
      (ep.segments || []).forEach((seg) => seen.add(seg.characterId));
      seen.forEach((cid) => {
        map[cid] = (map[cid] || 0) + 1;
      });
    });
    return map;
  }, [episodes]);

  const episodeCharacters = useMemo(() => {
    const inEp = characters.filter(
      (c) => (episodeCountByChar[c.id] || 0) > 0 || c.id === editingId
    );
    const list = inEp.length > 0 ? inEp : characters;
    return [...list].sort((a, b) => {
      if (a.role === "narrator" && b.role !== "narrator") return -1;
      if (b.role === "narrator" && a.role !== "narrator") return 1;
      return (episodeCountByChar[b.id] || 0) - (episodeCountByChar[a.id] || 0);
    });
  }, [characters, episodeCountByChar, editingId]);

  const visibleCharacters = useMemo(() => {
    const base = scopeMode === "episode" ? episodeCharacters : characters;
    const q = searchQuery
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (!q) return base;
    return base.filter((c) => {
      const hay = `${c.name} ${c.toneTag} ${c.voiceName} ${getRegionalAccentOption(c.regionalAccent).label}`
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      return hay.includes(q);
    });
  }, [scopeMode, episodeCharacters, characters, searchQuery]);

  const openAddForm = () => {
    const nextColor =
      CHARACTER_INK_PALETTE[characters.length % CHARACTER_INK_PALETTE.length];
    setEditingId(null);
    setDraft({
      ...EMPTY_DRAFT,
      inkColor: nextColor,
    });
    setIsAdding(true);
    window.requestAnimationFrame(() => {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    });
  };

  const openEditForm = (char: Character) => {
    setIsAdding(false);
    setConfirmDeleteId(null);
    setEditingId(char.id);
    setDraft({
      name: char.name,
      role: char.role,
      gender: char.gender,
      voiceName: char.voiceName,
      ttsModel: char.ttsModel || "auto",
      regionalAccent: char.regionalAccent || "bac_hanoi",
      toneTag: char.toneTag,
      voicePersona: char.voicePersona,
      inkColor: char.inkColor,
      browserVoiceURI: char.browserVoiceURI || "",
      browserPitch:
        typeof char.browserPitch === "number"
          ? char.browserPitch
          : DEFAULT_PITCH_BY_VOICE[char.voiceName] ?? 1.0,
      browserRate:
        typeof char.browserRate === "number" ? char.browserRate : 1.0,
    });
  };

  const closeForm = () => {
    setIsAdding(false);
    setEditingId(null);
  };

  const applyArchetype = (archetypeIndex: number) => {
    const preset = CHARACTER_ARCHETYPES[archetypeIndex];
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      voiceName: preset.voiceName,
      toneTag: preset.toneTag,
      voicePersona: preset.voicePersona,
      browserPitch: DEFAULT_PITCH_BY_VOICE[preset.voiceName] ?? 1.0,
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draft.name.trim();
    if (!cleanName) return;

    const existingChar = editingId
      ? characters.find((c) => c.id === editingId)
      : undefined;
    const nextLockedModel =
      draft.ttsModel !== "auto"
        ? draft.ttsModel
        : existingChar?.ttsModel && existingChar.ttsModel !== "auto"
        ? undefined
        : existingChar?.lockedTtsModel;

    const commonFields = {
      name: cleanName,
      role: draft.role,
      ...(draft.gender ? { gender: draft.gender } : {}),
      voiceName: draft.voiceName,
      ttsModel: draft.ttsModel === "auto" ? undefined : draft.ttsModel,
      lockedTtsModel: nextLockedModel,
      regionalAccent: draft.regionalAccent,
      toneTag: draft.toneTag.trim() || "Tự nhiên",
      voicePersona:
        draft.voicePersona.trim() ||
        "Giọng nói tiếng Việt tự nhiên như người thật, rõ chữ và truyền cảm.",
      inkColor: draft.inkColor,
      browserVoiceURI: draft.browserVoiceURI || undefined,
      browserPitch: Number(draft.browserPitch.toFixed(2)),
      browserRate: Number(draft.browserRate.toFixed(2)),
    };

    if (editingId) {
      onUpdateCharacter({
        id: editingId,
        ...commonFields,
      });
    } else {
      onAddCharacter(commonFields);
    }
    closeForm();
  };

  const renderForm = (mode: "add" | "edit") => (
    <form
      onSubmit={handleSave}
      className="animate-dropdown-enter mt-4 space-y-4 border-t border-[#E2DCD2] pt-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-[#1C1917]">
          {mode === "add" ? "Thêm nhân vật mới" : "Chỉnh sửa giọng nhân vật"}
        </h3>
        <button
          type="button"
          onClick={closeForm}
          aria-label="Đóng biểu mẫu"
          className="rounded p-1 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick voice archetype selector */}
      <div>
        <label className="mb-1.5 block text-xs font-medium text-[#57534E]">
          Chọn nhanh mẫu chất giọng
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          {CHARACTER_ARCHETYPES.map((arch, idx) => (
            <button
              key={arch.label}
              type="button"
              onClick={() => applyArchetype(idx)}
              className="rounded-md border border-[#E2DCD2] bg-[#FBF9F5] px-2.5 py-1.5 text-left text-xs text-[#1C1917] transition-colors hover:border-[#1E3A8A]/50 hover:text-[#1E3A8A] truncate"
            >
              {arch.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#57534E]">
            Tên nhân vật
          </label>
          <input
            type="text"
            required
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="Ví dụ: Bà Ngoại, Chàng Lữ Khách..."
            className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#57534E]">
            Vai trò
          </label>
          <select
            value={draft.role}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                role: e.target.value as "narrator" | "character",
              }))
            }
            className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
          >
            <option value="character">Nhân vật đối thoại</option>
            <option value="narrator">Người kể chuyện</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#57534E]">
            Giọng nền
          </label>
          <select
            value={draft.voiceName}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                voiceName: e.target.value as VoiceName,
              }))
            }
            className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#57534E]">
            Sắc thái tóm tắt
          </label>
          <input
            type="text"
            value={draft.toneTag}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, toneTag: e.target.value }))
            }
            placeholder="Trầm ấm, dịu dàng..."
            className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-[#57534E]">
          Mô hình giọng AI (Phân tầng tiết kiệm / Cao cấp)
        </label>
        <select
          value={draft.ttsModel}
          onChange={(e) =>
            setDraft((prev) => ({
              ...prev,
              ttsModel: e.target.value as TtsModelPreference,
            }))
          }
          className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
        >
          {TTS_MODEL_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px] leading-snug text-[#78716C]">
          {draft.ttsModel === "auto"
            ? (() => {
                const draftTotalLines = editingId
                  ? segmentCountByChar[editingId] || 0
                  : 0;
                const autoTier = resolveCharacterTtsTier(
                  { id: editingId || "__new__", role: draft.role },
                  draftTotalLines
                );
                return autoTier === "supporting"
                  ? "Tự động áp dụng: 2.5 / 3.1 TTS tiết kiệm (vai phụ hoặc xuất hiện dưới 3 đoạn)."
                  : "Tự động áp dụng: 3.8 Flash Lite / 3.8 TTS chuẩn (vai chính hoặc người dẫn chuyện).";
              })()
            : getTtsModelOption(draft.ttsModel).description}
        </p>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-[#57534E]">
          Giọng vùng miền / Địa phương
        </label>
        <select
          value={draft.regionalAccent}
          onChange={(e) =>
            setDraft((prev) => ({
              ...prev,
              regionalAccent: e.target.value as RegionalAccent,
            }))
          }
          className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
        >
          {REGIONAL_ACCENT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label} — {opt.description}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px] leading-snug text-[#78716C]">
          Phát âm chuẩn sắc thái vùng miền (Bắc, Trung, Huế, Nghệ Tĩnh, Nam, Miền Tây, Đồng bào vùng cao) khi nghe bằng Giọng AI.
        </p>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-[#57534E]">
          Mô tả chất giọng, nhịp lấy hơi & cách nhấn nhá
        </label>
        <textarea
          rows={3}
          value={draft.voicePersona}
          onChange={(e) =>
            setDraft((prev) => ({ ...prev, voicePersona: e.target.value }))
          }
          placeholder="Mô tả độ tuổi, âm sắc, cách ngắt nghỉ để AI thể hiện tự nhiên như người thật..."
          className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm leading-relaxed text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
        />
      </div>

      <div>
        <span className="mb-1.5 block text-xs font-medium text-[#57534E]">
          Màu mực đánh dấu tên vai
        </span>
        <div className="flex items-center gap-2">
          {CHARACTER_INK_PALETTE.map((hex) => (
            <button
              key={hex}
              type="button"
              aria-label={`Chọn màu mực ${hex}`}
              onClick={() => setDraft((prev) => ({ ...prev, inkColor: hex }))}
              className={`h-6 w-6 rounded-full transition-transform ${
                draft.inkColor === hex
                  ? "scale-110 ring-2 ring-[#1C1917] ring-offset-2 ring-offset-[#F3EFE7]"
                  : "hover:scale-105"
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </div>

      {/* Browser Voice Tuning (applies when listening via unlimited Browser Voice mode) */}
      <div className="space-y-3 rounded-lg border border-[#E2DCD2] bg-[#FBF9F5]/80 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#1C1917]">
            Tinh chỉnh giọng trình duyệt
          </span>
          <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
            {browserVoices.length > 0
              ? `${browserVoices.length} giọng Việt trên máy`
              : "Mặc định hệ thống"}
          </span>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[#57534E]">
            Chọn giọng tiếng Việt có sẵn trên thiết bị
          </label>
          <select
            value={draft.browserVoiceURI}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, browserVoiceURI: e.target.value }))
            }
            className="w-full rounded-md border border-[#D8D1C5] bg-white px-2.5 py-1.5 text-xs text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
          >
            <option value="">Tự động theo giới tính & sắc thái vai</option>
            {browserVoices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
          {browserVoices.length <= 1 && (
            <p className="mt-1 text-[11px] leading-snug text-[#78716C]">
              Trình duyệt này chỉ có 1 giọng Việt. Chỉnh cao độ trầm/bổng bên dưới để phân biệt nhân vật, hoặc mở trên Microsoft Edge để có sẵn giọng Nam Minh & Hoài My.
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px] text-[#57534E] tabular-nums">
              <span>Độ trầm / bổng</span>
              <span className="font-mono text-[#1C1917]">
                {draft.browserPitch.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.65}
              max={1.4}
              step={0.05}
              value={draft.browserPitch}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  browserPitch: Number(e.target.value),
                }))
              }
              className="w-full accent-[#1E3A8A]"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px] text-[#57534E] tabular-nums">
              <span>Tốc độ riêng</span>
              <span className="font-mono text-[#1C1917]">
                {draft.browserRate.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min={0.75}
              max={1.3}
              step={0.05}
              value={draft.browserRate}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  browserRate: Number(e.target.value),
                }))
              }
              className="w-full accent-[#1E3A8A]"
            />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() =>
            onPreviewCharacter({
              id: editingId || "__draft_preview__",
              name: draft.name.trim() || "Nhân vật thử giọng",
              role: draft.role,
              voiceName: draft.voiceName,
              ttsModel: draft.ttsModel === "auto" ? undefined : draft.ttsModel,
              regionalAccent: draft.regionalAccent,
              toneTag: draft.toneTag,
              voicePersona: draft.voicePersona,
              inkColor: draft.inkColor,
              browserVoiceURI: draft.browserVoiceURI || undefined,
              browserPitch: draft.browserPitch,
              browserRate: draft.browserRate,
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-xs font-medium text-[#1C1917] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap shrink-0"
        >
          {previewingCharId === (editingId || "__draft_preview__") ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" />
          )}
          Nghe thử
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={closeForm}
            className="rounded-lg px-3 py-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917] whitespace-nowrap shrink-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            className="rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#172E6E] whitespace-nowrap shrink-0"
          >
            {mode === "add" ? "Thêm vai" : "Lưu giọng"}
          </button>
        </div>
      </div>
    </form>
  );

  const isViewingActiveEp =
    scopeMode === "episode" && effectiveEpisode?.id === activeEpisodeId;

  const isPopover = variant === "popover";

  return (
    <aside
      className={`flex flex-col rounded-2xl ${
        isPopover
          ? "liquid-glass-popover max-h-[76vh]"
          : "secondary-rail lg:max-h-[calc(100vh-11.25rem)]"
      }`}
    >
      {/* Pinned Top Header + Scope Tabs + Optional Chapter Filter / Search */}
      <div className="shrink-0 border-b border-[#DCD4C6]/75 p-5 pb-3.5 sm:px-5 sm:pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#78716C]">
              Bảng phụ · Khóa đồng nhất giọng
            </p>
            <h2 className="mt-0.5 font-serif text-lg font-semibold text-[#1C1917]">
              Sổ Nhân Vật
            </h2>
            <p className="mt-0.5 text-xs text-[#57534E] tabular-nums">
              {scopeMode === "episode"
                ? `${episodeCharacters.length} vai trong ${
                    isViewingActiveEp ? "tập này" : "chương đã chọn"
                  } · Tổng ${characters.length}`
                : `${characters.length} nhân vật toàn dự án · ${episodes.length} tập`}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={openAddForm}
              className="liquid-glass-btn tactile-press inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A8A]/25 px-3 py-1.5 text-xs font-medium text-[#1E3A8A] hover:-translate-y-0.5 hover:bg-[#1E3A8A] hover:text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm vai
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng sổ nhân vật"
                className="liquid-glass-btn tactile-press rounded-xl border border-[#DCD4C6]/80 p-1.5 text-[#57534E] hover:border-[#1C1917]/30 hover:text-[#1C1917]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Segmented Control: Active Chapter vs Full Cast */}
        <div
          role="tablist"
          aria-label="Phạm vi hiển thị nhân vật"
          className="liquid-glass-track mt-3 grid grid-cols-2 gap-1 rounded-xl p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={scopeMode === "episode"}
            onClick={() => setScopeMode("episode")}
            className={`tactile-press rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap tabular-nums ${
              scopeMode === "episode"
                ? "liquid-glass-segment-active text-[#1E3A8A]"
                : "text-[#57534E] hover:bg-white/45 hover:text-[#1C1917]"
            }`}
          >
            Theo chương ({episodeCharacters.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scopeMode === "all"}
            onClick={() => setScopeMode("all")}
            className={`tactile-press rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap tabular-nums ${
              scopeMode === "all"
                ? "bg-[#FBF9F5] text-[#1E3A8A] shadow-xs"
                : "text-[#57534E] hover:bg-[#FBF9F5]/45 hover:text-[#1C1917]"
            }`}
          >
            Nhân vật tổng ({characters.length})
          </button>
        </div>

        {/* Chapter Picker (shown when in Chapter scope & project has multiple episodes) */}
        {scopeMode === "episode" && episodes.length > 1 && (
          <div className="mt-2.5">
            <select
              value={effectiveEpisode?.id || ""}
              onChange={(e) => setSelectedEpisodeId(e.target.value)}
              aria-label="Chọn chương để xem nhân vật"
              className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-2.5 py-1.5 text-xs text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
            >
              {episodes.map((ep, idx) => (
                <option key={ep.id} value={ep.id}>
                  {String(idx + 1).padStart(2, "0")}. {ep.title}
                  {ep.id === activeEpisodeId ? " (Đang đọc)" : ""}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Quick Search when cast is large (> 5 characters) */}
        {characters.length > 5 && (
          <div className="relative mt-2.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#78716C]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên nhân vật hoặc vùng miền..."
              className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] py-1.5 pr-7 pl-8 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Xóa từ khóa tìm nhân vật"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Quick-merge bar for rare 1-segment minor characters */}
        {minorPreview.candidates.length > 0 && (
          <div className="mt-2.5 rounded-lg border border-[#E2DCD2] bg-[#FBF9F5] px-3 py-2 text-xs">
            {!confirmConsolidate ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#57534E] tabular-nums">
                  Có {minorPreview.candidates.length} vai phụ xuất hiện 1 đoạn
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmConsolidate(true)}
                  className="inline-flex items-center gap-1 font-medium text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Gộp nhân vật phụ
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="leading-relaxed text-[#57534E] tabular-nums">
                  Gộp {minorPreview.candidates.length} vai ít thoại về{" "}
                  {[
                    minorPreview.maleCount > 0
                      ? `Phụ Nam (${minorPreview.maleCount})`
                      : null,
                    minorPreview.femaleCount > 0
                      ? `Phụ Nữ (${minorPreview.femaleCount})`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" & ") || "giọng phụ dùng chung"}{" "}
                  để tiết kiệm API? Các vai từ 2 đoạn trở lên hoặc xuất hiện nhiều tập vẫn giữ nguyên.
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmConsolidate(false)}
                    className="rounded-md px-2.5 py-1 text-xs text-[#57534E] hover:text-[#1C1917] whitespace-nowrap shrink-0"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const count = minorPreview.candidates.length;
                      onConsolidateMinorCharacters();
                      setConfirmConsolidate(false);
                      setConsolidateFeedback(
                        `Đã gộp ${count} nhân vật phụ về giọng dùng chung.`
                      );
                    }}
                    className="rounded-md bg-[#1E3A8A] px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-[#172E6E] whitespace-nowrap shrink-0"
                  >
                    Xác nhận gộp
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {minorPreview.candidates.length === 0 && consolidateFeedback && (
          <p className="mt-2.5 text-[11px] font-medium text-[#14532D] tabular-nums">
            {consolidateFeedback}
          </p>
        )}
      </div>

      {/* Independently Scrollable Character List */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overscroll-contain px-5 py-3 sm:px-5 max-h-[62vh] lg:max-h-none"
      >
        {isAdding && renderForm("add")}

        {visibleCharacters.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#78716C]">
            <p>Không tìm thấy nhân vật nào khớp từ khóa.</p>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="mt-2 font-medium text-[#1E3A8A] hover:underline"
              >
                Hiện lại danh sách
              </button>
            )}
          </div>
        ) : (() => {
          const isLeadRole = (char: Character) => {
            if (char.role === "narrator") return true;
            if (isSupportingCharacterId(char.id)) return false;
            const epLines = episodeCountByChar[char.id] || 0;
            const totalLines = segmentCountByChar[char.id] || 0;
            return epLines >= 3 || totalLines >= 3;
          };

          const leadCharacters = visibleCharacters.filter(isLeadRole);
          const supportingCharacters = visibleCharacters.filter(
            (c) => !isLeadRole(c)
          );

          const totalScopeLines = visibleCharacters.reduce((sum, c) => {
            return (
              sum +
              (scopeMode === "episode"
                ? episodeCountByChar[c.id] || 0
                : segmentCountByChar[c.id] || 0)
            );
          }, 0);

          const renderCharActions = (
            char: Character,
            activeEpLines: number,
            effectiveModel: ReturnType<typeof resolveEffectiveTtsModel>,
            isEditingThis: boolean,
            isPreviewing: boolean,
            isSyncingThis: boolean,
            canDelete: boolean
          ) => (
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => onPreviewCharacter(char)}
                title="Nghe thử giọng nhân vật này (tự động lưu đệm — nghe lại không tốn lượt API)"
                aria-label={`Nghe thử giọng ${char.name}`}
                className={`tactile-press rounded-md p-1.5 ${
                  isPreviewing
                    ? "bg-[#1E3A8A] text-white"
                    : "text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1E3A8A]"
                }`}
              >
                {isPreviewing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
              </button>
              {activeEpLines > 0 && (
                <button
                  type="button"
                  disabled={Boolean(syncingCharId)}
                  onClick={() => onRegenerateCharacterAudio(char.id)}
                  title={`Tạo lại đồng bộ ${activeEpLines} đoạn của ${char.name} trong tập đang đọc bằng 1 mô hình duy nhất (${getTtsModelOption(effectiveModel).shortLabel})`}
                  aria-label={`Tạo lại đồng bộ giọng ${char.name}`}
                  className={`tactile-press rounded-md p-1.5 disabled:opacity-50 ${
                    isSyncingThis
                      ? "bg-[#1E3A8A] text-white"
                      : "text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1E3A8A]"
                  }`}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncingThis ? "animate-spin" : ""}`}
                  />
                </button>
              )}
              <button
                type="button"
                onClick={() => (isEditingThis ? closeForm() : openEditForm(char))}
                title="Chỉnh sửa chất giọng & mô hình"
                aria-label={`Chỉnh sửa ${char.name}`}
                className={`tactile-press rounded-md p-1.5 ${
                  isEditingThis
                    ? "bg-[#EAE4D9] text-[#1E3A8A]"
                    : "text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              {canDelete && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDeleteId(
                      confirmDeleteId === char.id ? null : char.id
                    )
                  }
                  title="Xóa nhân vật"
                  aria-label={`Xóa ${char.name}`}
                  className="tactile-press rounded-md p-1.5 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#991B1B]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );

          const renderDeleteConfirm = (char: Character) =>
            confirmDeleteId === char.id ? (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#E2DCD2] bg-[#FBF9F5] px-3 py-2 text-xs">
                <span className="text-[#57534E]">
                  Xóa vai này? Các lời thoại sẽ chuyển về Người kể.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="text-[#57534E] hover:text-[#1C1917]"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteCharacter(char.id);
                      setConfirmDeleteId(null);
                    }}
                    className="font-medium text-[#991B1B] hover:underline"
                  >
                    Xác nhận xóa
                  </button>
                </div>
              </div>
            ) : null;

          return (
            <div className="space-y-5 py-1">
              {/* Tier 1: Narrator & Lead Characters */}
              {leadCharacters.length > 0 && (
                <section aria-label="Dẫn chuyện và vai chính">
                  <div className="mb-2.5 flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#57534E]">
                      Dẫn chuyện & Vai chính
                    </h3>
                    <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                      {leadCharacters.length} vai
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {leadCharacters.map((char) => {
                      const totalLines = segmentCountByChar[char.id] || 0;
                      const epLines = episodeCountByChar[char.id] || 0;
                      const activeEpLines = activeEpisodeCountByChar[char.id] || 0;
                      const epCount = episodeAppearancesByChar[char.id] || 0;
                      const scopeLines =
                        scopeMode === "episode" ? epLines : totalLines;
                      const sharePct =
                        totalScopeLines > 0
                          ? Math.round((scopeLines / totalScopeLines) * 100)
                          : 0;
                      const isEditingThis = editingId === char.id;
                      const isPreviewing = previewingCharId === char.id;
                      const isSyncingThis = syncingCharId === char.id;
                      const canDelete =
                        char.role !== "narrator" && characters.length > 1;
                      const effectiveModel = resolveEffectiveTtsModel(
                        char,
                        totalLines
                      );
                      const isEconomyModel =
                        effectiveModel === "gemini-2.5-flash-preview-tts" ||
                        effectiveModel === "gemini-3.1-flash-tts-preview";
                      const isPinnedOrManual = Boolean(
                        (char.ttsModel && char.ttsModel !== "auto") ||
                          char.lockedTtsModel
                      );

                      return (
                        <div
                          key={char.id}
                          className={`group card-lift rounded-xl border bg-[#FDFCF9] p-3.5 ${
                            isEditingThis || isPreviewing
                              ? "border-[#1E3A8A]/45 shadow-[0_10px_24px_-16px_rgba(30,58,138,0.3)]"
                              : "border-[#DDD5C7] hover:border-[#C7BCAA] hover:shadow-[0_10px_24px_-18px_rgba(28,25,23,0.22)]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex min-w-0 items-start gap-2.5">
                              {/* Character Monogram Avatar */}
                              <div
                                aria-hidden="true"
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-serif text-xs font-semibold tracking-tight transition-transform duration-200 group-hover:scale-105"
                                style={{
                                  backgroundColor: hexToRgba(
                                    char.inkColor,
                                    isPreviewing ? 0.16 : 0.09
                                  ),
                                  borderColor: hexToRgba(
                                    char.inkColor,
                                    isPreviewing ? 0.42 : 0.24
                                  ),
                                  color: char.inkColor,
                                }}
                              >
                                {getCharacterMonogram(char.name)}
                              </div>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                  {isPreviewing && (
                                    <SoundWaveBars
                                      active
                                      color={char.inkColor}
                                      size="sm"
                                    />
                                  )}
                                  <span
                                    className="font-serif text-[15px] font-semibold truncate"
                                    style={{ color: char.inkColor }}
                                  >
                                    {char.name}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="text-[#C8C0B2]"
                                  >
                                    ·
                                  </span>
                                  <span className="text-[11px] font-medium text-[#78716C] whitespace-nowrap shrink-0">
                                    {char.role === "narrator"
                                      ? "Dẫn chuyện"
                                      : "Vai chính"}
                                  </span>
                                </div>

                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#57534E] tabular-nums">
                                  <span>{char.voiceName}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#1E3A8A]">
                                    {
                                      getRegionalAccentOption(char.regionalAccent)
                                        .shortLabel
                                    }
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    title={
                                      isPinnedOrManual
                                        ? `Đang khóa cứng 1 mô hình: ${getTtsModelOption(effectiveModel).label} (chống lệch giọng giữa các đoạn)`
                                        : `Sẽ tự khóa vào ${getTtsModelOption(effectiveModel).label} ngay lần tạo đầu tiên`
                                    }
                                    className={`inline-flex items-center gap-0.5 ${
                                      isEconomyModel
                                        ? "font-medium text-[#14532D]"
                                        : "text-[#57534E]"
                                    }`}
                                  >
                                    <Lock className="h-2.5 w-2.5 opacity-75 shrink-0" />
                                    <span>
                                      {getTtsModelOption(effectiveModel).shortLabel}
                                    </span>
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{char.toneTag}</span>
                                </div>
                              </div>
                            </div>

                            {renderCharActions(
                              char,
                              activeEpLines,
                              effectiveModel,
                              isEditingThis,
                              isPreviewing,
                              isSyncingThis,
                              canDelete
                            )}
                          </div>

                          {/* Proportional Dialogue Share Bar */}
                          <div className="mt-2.5 flex items-center gap-2.5 text-[11px] text-[#78716C] tabular-nums">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#ECE6DA]">
                              <div
                                className="h-full rounded-full transition-[width] duration-300"
                                style={{
                                  width: `${Math.max(4, sharePct)}%`,
                                  backgroundColor: hexToRgba(char.inkColor, 0.72),
                                }}
                              />
                            </div>
                            <span className="font-mono shrink-0">
                              {scopeMode === "episode" ? (
                                <>
                                  {epLines} đoạn
                                  {episodes.length > 1 && totalLines > epLines
                                    ? ` / ${totalLines}`
                                    : ""}
                                </>
                              ) : (
                                <>
                                  {totalLines} đoạn
                                  {episodes.length > 1 ? ` · ${epCount} tập` : ""}
                                </>
                              )}
                              {sharePct > 0 ? ` (${sharePct}%)` : ""}
                            </span>
                          </div>

                          <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
                            {char.voicePersona}
                          </p>

                          {renderDeleteConfirm(char)}
                          {isEditingThis && renderForm("edit")}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Tier 2: Supporting / Minor Characters */}
              {supportingCharacters.length > 0 && (
                <section aria-label="Vai phụ và ít thoại">
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#57534E]">
                      Vai phụ & Ít thoại
                    </h3>
                    <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                      {supportingCharacters.length} vai
                    </span>
                  </div>

                  <div className="divide-y divide-[#E2DCD2] rounded-xl border border-[#DFD7C8] bg-[#FBF9F5]/65">
                    {supportingCharacters.map((char) => {
                      const totalLines = segmentCountByChar[char.id] || 0;
                      const epLines = episodeCountByChar[char.id] || 0;
                      const activeEpLines = activeEpisodeCountByChar[char.id] || 0;
                      const epCount = episodeAppearancesByChar[char.id] || 0;
                      const isEditingThis = editingId === char.id;
                      const isPreviewing = previewingCharId === char.id;
                      const isSyncingThis = syncingCharId === char.id;
                      const canDelete =
                        char.role !== "narrator" && characters.length > 1;
                      const effectiveModel = resolveEffectiveTtsModel(
                        char,
                        totalLines
                      );
                      const isEconomyModel =
                        effectiveModel === "gemini-2.5-flash-preview-tts" ||
                        effectiveModel === "gemini-3.1-flash-tts-preview";
                      const isPinnedOrManual = Boolean(
                        (char.ttsModel && char.ttsModel !== "auto") ||
                          char.lockedTtsModel
                      );

                      return (
                        <div
                          key={char.id}
                          className={`group px-3 py-2.5 transition-colors duration-150 ${
                            isEditingThis || isPreviewing
                              ? "bg-[#FDFCF9]"
                              : "hover:bg-[#FDFCF9]/90"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-start gap-2.5">
                              {/* Compact Character Monogram */}
                              <div
                                aria-hidden="true"
                                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border font-serif text-[11px] font-semibold transition-transform duration-150 group-hover:scale-105"
                                style={{
                                  backgroundColor: hexToRgba(
                                    char.inkColor,
                                    isPreviewing ? 0.15 : 0.08
                                  ),
                                  borderColor: hexToRgba(
                                    char.inkColor,
                                    isPreviewing ? 0.38 : 0.22
                                  ),
                                  color: char.inkColor,
                                }}
                              >
                                {getCharacterMonogram(char.name)}
                              </div>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-1.5">
                                  {isPreviewing && (
                                    <SoundWaveBars
                                      active
                                      color={char.inkColor}
                                      size="sm"
                                    />
                                  )}
                                  <span
                                    className="font-serif text-sm font-semibold truncate"
                                    style={{ color: char.inkColor }}
                                  >
                                    {char.name}
                                  </span>
                                  {isSupportingCharacterId(char.id) && (
                                    <>
                                      <span
                                        aria-hidden="true"
                                        className="text-[#C8C0B2]"
                                      >
                                        ·
                                      </span>
                                      <span className="text-[11px] text-[#78716C] whitespace-nowrap shrink-0">
                                        Vai phụ gộp
                                      </span>
                                    </>
                                  )}
                                  <span
                                    aria-hidden="true"
                                    className="text-[#C8C0B2]"
                                  >
                                    ·
                                  </span>
                                  <span className="font-mono text-[11px] text-[#78716C] tabular-nums whitespace-nowrap shrink-0">
                                    {scopeMode === "episode"
                                      ? `${epLines} đoạn`
                                      : `${totalLines} đoạn${
                                          episodes.length > 1
                                            ? ` · ${epCount} tập`
                                            : ""
                                        }`}
                                  </span>
                                </div>

                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#57534E] tabular-nums">
                                  <span>{char.voiceName}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#1E3A8A]">
                                    {
                                      getRegionalAccentOption(char.regionalAccent)
                                        .shortLabel
                                    }
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    title={
                                      isPinnedOrManual
                                        ? `Đang khóa cứng 1 mô hình: ${getTtsModelOption(effectiveModel).label}`
                                        : `Sẽ tự khóa vào ${getTtsModelOption(effectiveModel).label} ngay lần tạo đầu tiên`
                                    }
                                    className={`inline-flex items-center gap-0.5 ${
                                      isEconomyModel
                                        ? "font-medium text-[#14532D]"
                                        : "text-[#57534E]"
                                    }`}
                                  >
                                    <Lock className="h-2.5 w-2.5 opacity-75 shrink-0" />
                                    <span>
                                      {getTtsModelOption(effectiveModel).shortLabel}
                                    </span>
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{char.toneTag}</span>
                                </div>

                                <p
                                  title={char.voicePersona}
                                  className="mt-1 line-clamp-1 text-[11px] text-[#78716C]"
                                >
                                  {char.voicePersona}
                                </p>
                              </div>
                            </div>

                            {renderCharActions(
                              char,
                              activeEpLines,
                              effectiveModel,
                              isEditingThis,
                              isPreviewing,
                              isSyncingThis,
                              canDelete
                            )}
                          </div>

                          {renderDeleteConfirm(char)}
                          {isEditingThis && renderForm("edit")}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          );
        })()}

        {scopeMode === "episode" && characters.length > episodeCharacters.length && (
          <div className="mt-3 border-t border-[#E2DCD2] pt-3 text-center">
            <button
              type="button"
              onClick={() => setScopeMode("all")}
              className="text-xs font-medium text-[#1E3A8A] hover:underline"
            >
              Xem thêm {characters.length - episodeCharacters.length} nhân vật từ các tập khác
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
