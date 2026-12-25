import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Loader2,
  Moon,
  Music,
  Play,
  Radio,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import {
  Episode,
  EpisodeRadioWrap,
  RADIO_WRAP_TONE_OPTIONS,
  RadioWrapTone,
  Story,
  getRegionalAccentOption,
} from "../types";
import { generateRadioWrapApi } from "../utils/api";
import {
  OUTRO_MUSIC_OPTIONS,
  OutroPresetId,
  getOutroPresetLabel,
} from "../utils/outroMusic";
import {
  countRadioWords,
  estimateRadioSpeechSeconds,
  getEffectiveRadioWrap,
  getProjectNarrator,
  resolveIntroMusicPreset,
} from "../utils/radioWrap";

interface RadioWrapDrawerProps {
  open: boolean;
  story: Story;
  activeEpisode: Episode;
  outroPreset: OutroPresetId;
  customOutroName: string | null;
  isPlaying: boolean;
  playbackPhase: "idle" | "intro" | "story" | "outro";
  loadingSegmentId: string | null;
  onClose: () => void;
  onUpdateRadioWrap: (next: EpisodeRadioWrap) => void;
  onPreviewWrap: (kind: "intro" | "outro") => void;
  onStopAudio: () => void;
  onOpenTheaterMode: () => void;
}

export function RadioWrapDrawer({
  open,
  story,
  activeEpisode,
  outroPreset,
  customOutroName,
  isPlaying,
  playbackPhase,
  loadingSegmentId,
  onClose,
  onUpdateRadioWrap,
  onPreviewWrap,
  onStopAudio,
  onOpenTheaterMode,
}: RadioWrapDrawerProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [moodTag, setMoodTag] = useState<string | null>(null);

  const wrap = useMemo(
    () => getEffectiveRadioWrap(activeEpisode.radioWrap),
    [activeEpisode.radioWrap]
  );

  const narrator = useMemo(() => getProjectNarrator(story), [story]);
  const narratorAccent = getRegionalAccentOption(narrator.regionalAccent);

  const introWords = countRadioWords(wrap.introText);
  const outroWords = countRadioWords(wrap.outroText);
  const introSec = estimateRadioSpeechSeconds(wrap.introText);
  const outroSec = estimateRadioSpeechSeconds(wrap.outroText);

  const resolvedIntroMusic = resolveIntroMusicPreset(wrap, outroPreset);
  const isPreviewingIntro =
    isPlaying && (playbackPhase === "intro" || loadingSegmentId === "__radio_intro__");
  const isPreviewingOutro =
    isPlaying && (playbackPhase === "outro" || loadingSegmentId === "__radio_outro__");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    setErrorMsg(null);
    setMoodTag(null);
  }, [activeEpisode.id, open]);

  if (!open) return null;

  const patchWrap = (patch: Partial<EpisodeRadioWrap>) => {
    onUpdateRadioWrap({
      ...wrap,
      ...patch,
      updatedAt: Date.now(),
    });
  };

  const handleGenerateScripts = async () => {
    setErrorMsg(null);
    setIsGenerating(true);
    try {
      const openingExcerpt = (activeEpisode.segments || [])
        .slice(0, 14)
        .map((s) => s.text.replace(/<(?:breath|sigh|laugh|gasp)>/gi, ""))
        .join(" ")
        .slice(0, 2400);

      const res = await generateRadioWrapApi({
        storyTitle: story.title,
        episodeTitle: activeEpisode.title,
        author: story.author,
        summary: story.summary,
        openingExcerpt: openingExcerpt || activeEpisode.rawText.slice(0, 2400),
        tone: wrap.tone,
        narratorName: narrator.name,
      });

      setMoodTag(res.moodTag || null);
      patchWrap({
        introText: res.introText,
        outroText: res.outroText,
        introEnabled: true,
        outroEnabled: true,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể tạo lời dẫn radio lúc này. Vui lòng thử lại."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const getMusicLabel = (preset: OutroPresetId) => {
    if (preset === "custom" && customOutroName) {
      return customOutroName.replace(/\.[^.]+$/, "").slice(0, 18);
    }
    return getOutroPresetLabel(preset);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D14]/45 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Mở đầu & Kết tập kiểu radio đêm khuya"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="liquid-glass-popover animate-dropdown-enter flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E2DCD2]/80 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-[#1E3A8A] shrink-0" />
              <h2 className="font-serif text-lg font-semibold text-[#1C1917] sm:text-xl">
                Mở đầu & Kết tập
              </h2>
              {moodTag && (
                <span className="hidden text-xs text-[#78716C] sm:inline">
                  · {moodTag}
                </span>
              )}
            </div>
            <p className="mt-1 truncate text-xs text-[#57534E]">
              {activeEpisode.title} · Giọng đọc:{" "}
              <span className="font-medium text-[#1C1917]">{narrator.name}</span>{" "}
              ({narratorAccent.shortLabel})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ mở đầu và kết tập"
            className="tactile-press rounded-xl p-1.5 text-[#57534E] hover:bg-white/70 hover:text-[#1C1917] shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Quick switches */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#E2DCD2]/90 bg-white/55 px-3.5 py-2.5 text-xs font-medium text-[#1C1917]">
              <span>Lời mở đầu</span>
              <input
                type="checkbox"
                checked={wrap.introEnabled}
                onChange={(e) => patchWrap({ introEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#1E3A8A]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#E2DCD2]/90 bg-white/55 px-3.5 py-2.5 text-xs font-medium text-[#1C1917]">
              <span>Lời kết tập</span>
              <input
                type="checkbox"
                checked={wrap.outroEnabled}
                onChange={(e) => patchWrap({ outroEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#1E3A8A]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#E2DCD2]/90 bg-white/55 px-3.5 py-2.5 text-xs font-medium text-[#1C1917]">
              <span>Ghép vào .wav</span>
              <input
                type="checkbox"
                checked={wrap.includeInExport}
                onChange={(e) => patchWrap({ includeInExport: e.target.checked })}
                className="h-4 w-4 accent-[#1E3A8A]"
              />
            </label>
          </div>

          {/* Tone & AI generator */}
          <div className="rounded-xl border border-[#E2DCD2]/90 bg-[#FBF9F5]/75 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#1C1917]">
                  Phong cách lời dẫn radio
                </p>
                <p className="mt-0.5 text-[11px] text-[#78716C]">
                  AI viết từ nội dung tập hiện tại và tránh tiết lộ tình tiết chính.
                </p>
              </div>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void handleGenerateScripts()}
                className="liquid-glass-primary btn-sheen tactile-press inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-white disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {wrap.introText || wrap.outroText
                    ? "AI viết lại lời dẫn"
                    : "AI viết lời dẫn"}
                </span>
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {RADIO_WRAP_TONE_OPTIONS.map((opt) => {
                const active = wrap.tone === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    title={opt.description}
                    onClick={() => patchWrap({ tone: opt.value as RadioWrapTone })}
                    className={`chip-spring rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                      active
                        ? "border-[#1E3A8A]/45 bg-[#1E3A8A]/10 text-[#1E3A8A]"
                        : "border-[#E2DCD2] bg-white/60 text-[#57534E] hover:border-[#C7BFA9] hover:text-[#1C1917]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-lg border border-[#991B1B]/20 bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Intro Music Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DCD2]/85 bg-white/50 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-[#57534E]">
              <Music className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
              <span className="font-medium text-[#1C1917]">Nhạc nền mở đầu:</span>
              <span className="text-[#78716C]">
                tự hạ nhỏ khi đọc lời chào
              </span>
            </div>
            <select
              value={wrap.introMusicPreset || "__inherit__"}
              onChange={(e) => {
                const val = e.target.value;
                patchWrap({
                  introMusicPreset: val === "__inherit__" ? undefined : val,
                });
              }}
              aria-label="Chọn nhạc nền mở đầu"
              className="rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-2.5 py-1.5 text-xs font-medium text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
            >
              <option value="__inherit__">
                Theo nhạc kết ({getMusicLabel(outroPreset)})
              </option>
              {OUTRO_MUSIC_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.shortLabel}
                </option>
              ))}
              {customOutroName && (
                <option value="custom">
                  Nhạc riêng ({getMusicLabel("custom")})
                </option>
              )}
              <option value="off">Chỉ giọng đọc (không nhạc)</option>
            </select>
          </div>

          {/* Intro Script Editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="radio-intro-script"
                  className="text-xs font-semibold text-[#1C1917]"
                >
                  Lời mở đầu
                </label>
                <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                  {introWords > 0
                    ? `${introWords} từ · ~${introSec}s`
                    : "Chưa có nội dung"}
                </span>
              </div>
              <button
                type="button"
                disabled={!wrap.introText.trim()}
                onClick={() =>
                  isPreviewingIntro ? onStopAudio() : onPreviewWrap("intro")
                }
                className="liquid-glass-btn tactile-press inline-flex items-center gap-1 rounded-lg border border-[#D8D1C5] px-2.5 py-1 text-[11px] font-medium text-[#1E3A8A] disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {isPreviewingIntro ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    <span>Dừng</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3 fill-current" />
                    <span>Nghe thử mở đầu</span>
                  </>
                )}
              </button>
            </div>
            <textarea
              id="radio-intro-script"
              rows={4}
              value={wrap.introText}
              onChange={(e) => patchWrap({ introText: e.target.value })}
              placeholder="Bấm 'AI viết lời dẫn' hoặc tự nhập lời chào đêm khuya giới thiệu tập truyện..."
              className="w-full resize-y rounded-xl border border-[#D8D1C5] bg-[#FBF9F5]/95 px-3.5 py-2.5 font-serif text-sm leading-relaxed text-[#1C1917] placeholder:font-sans placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
            />
            <p className="text-[11px] text-[#78716C]">
              Nhạc nền ({getMusicLabel(resolvedIntroMusic)}) dạo 2.5s rồi tự hạ nhỏ dưới giọng {narrator.name} trước khi vào đoạn 01.
            </p>
          </div>

          {/* Outro Script Editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="radio-outro-script"
                  className="text-xs font-semibold text-[#1C1917]"
                >
                  Lời kết tập
                </label>
                <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                  {outroWords > 0
                    ? `${outroWords} từ · ~${outroSec}s`
                    : "Chưa có nội dung"}
                </span>
              </div>
              <button
                type="button"
                disabled={!wrap.outroText.trim()}
                onClick={() =>
                  isPreviewingOutro ? onStopAudio() : onPreviewWrap("outro")
                }
                className="liquid-glass-btn tactile-press inline-flex items-center gap-1 rounded-lg border border-[#D8D1C5] px-2.5 py-1 text-[11px] font-medium text-[#1E3A8A] disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {isPreviewingOutro ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    <span>Dừng</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3 fill-current" />
                    <span>Nghe thử kết tập</span>
                  </>
                )}
              </button>
            </div>
            <textarea
              id="radio-outro-script"
              rows={3}
              value={wrap.outroText}
              onChange={(e) => patchWrap({ outroText: e.target.value })}
              placeholder="Bấm 'AI viết lời dẫn' hoặc tự nhập lời cảm ơn và chúc ngủ ngon cuối tập..."
              className="w-full resize-y rounded-xl border border-[#D8D1C5] bg-[#FBF9F5]/95 px-3.5 py-2.5 font-serif text-sm leading-relaxed text-[#1C1917] placeholder:font-sans placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
            />
            <p className="text-[11px] text-[#78716C]">
              Nhạc kết ({getMusicLabel(outroPreset)}) trỗi nhẹ khi đọc lời chào tạm biệt, sau đó ngân lên và tắt dần êm ái.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DCD2]/80 bg-[#F3EFE7]/65 px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenTheaterMode();
            }}
            className="liquid-glass-btn tactile-press inline-flex items-center gap-1.5 rounded-xl border border-[#D8D1C5] px-3.5 py-2 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A]/50 hover:text-[#1E3A8A] whitespace-nowrap shrink-0"
          >
            <Moon className="h-3.5 w-3.5" />
            <span>Mở chế độ nghe đêm</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="liquid-glass-primary tactile-press rounded-xl px-4 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
}
