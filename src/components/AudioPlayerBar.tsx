import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Moon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import { Episode, Story, VoiceEngineMode } from "../types";
import {
  ExportProgress,
  PlaybackPhase,
  ReadyAudioDownload,
} from "../hooks/useStoryPlayer";
import {
  estimateTtsForUncachedSegments,
  formatCountdownClock,
} from "../utils/estimator";
import { SoundWaveBars } from "./SoundWaveBars";

interface AudioPlayerBarProps {
  story: Story;
  activeEpisode: Episode;
  activeIndex: number;
  isPlaying: boolean;
  playbackPhase?: PlaybackPhase;
  loadingSegmentId: string | null;
  loadingNote: string | null;
  voiceMode: VoiceEngineMode;
  uncachedBatchCount: number;
  playbackRate: number;
  currentTime: number;
  duration: number;
  exportProgress: ExportProgress;
  readyDownload: ReadyAudioDownload | null;
  errorMessage: string | null;
  onChangeVoiceMode: (mode: VoiceEngineMode) => void;
  onTogglePlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onCyclePlaybackRate: () => void;
  onExportWav: () => void;
  onCancelExport: () => void;
  onClearReadyDownload: () => void;
  onDismissError: () => void;
  onOpenTheaterMode?: () => void;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function stripCuesForPreview(text: string): string {
  return text
    .replace(/<(?:breath|sigh|laugh|gasp)>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function AudioPlayerBar({
  story,
  activeEpisode,
  activeIndex,
  isPlaying,
  playbackPhase = "idle",
  loadingSegmentId,
  loadingNote,
  voiceMode,
  uncachedBatchCount,
  playbackRate,
  currentTime,
  duration,
  exportProgress,
  readyDownload,
  errorMessage,
  onChangeVoiceMode,
  onTogglePlayPause,
  onPrevious,
  onNext,
  onCyclePlaybackRate,
  onExportWav,
  onCancelExport,
  onClearReadyDownload,
  onDismissError,
  onOpenTheaterMode,
}: AudioPlayerBarProps) {
  const safeSegments = Array.isArray(activeEpisode?.segments)
    ? activeEpisode.segments
    : [];
  const safeCharacters = Array.isArray(story.characters) ? story.characters : [];
  const segment = safeSegments[activeIndex] || safeSegments[0];
  const character =
    safeCharacters.find((c) => c.id === segment?.characterId) ||
    safeCharacters[0];
  const isBusy = Boolean(loadingSegmentId);
  const progressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const ttsHint = estimateTtsForUncachedSegments(uncachedBatchCount);

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#D8D1C5] glass-dock shadow-[0_-10px_28px_-16px_rgba(28,25,23,0.18)]">
      {/* Live Export Countdown Strip (shown only while exporting .wav) */}
      {exportProgress.active && (
        <div className="border-b border-[#E2DCD2] bg-[#F3EFE7] px-4 py-2 sm:px-8">
          <div className="mx-auto max-w-[1340px]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A8A] shrink-0" />
                <span className="font-medium text-[#1C1917] truncate">
                  {exportProgress.stageLabel}
                </span>
              </div>
              <div className="flex items-center gap-3 tabular-nums shrink-0">
                <span className="font-mono text-[#57534E]">
                  {exportProgress.percent}%
                </span>
                <span className="text-[#57534E]">
                  {exportProgress.remainingSeconds !== null &&
                  exportProgress.remainingSeconds > 0 ? (
                    <>
                      Còn{" "}
                      <span className="font-mono font-semibold text-[#1E3A8A]">
                        ~{formatCountdownClock(exportProgress.remainingSeconds)}
                      </span>
                    </>
                  ) : (
                    <span className="italic text-[#1E3A8A]">Đang hoàn tất...</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={onCancelExport}
                  aria-label="Hủy xuất âm thanh"
                  className="inline-flex items-center gap-1 rounded border border-[#D8D1C5] bg-[#FBF9F5] px-2 py-0.5 text-[11px] font-medium text-[#57534E] hover:text-[#991B1B]"
                >
                  <X className="h-3 w-3" />
                  Hủy
                </button>
              </div>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E2DCD2]">
              <div
                className="h-full rounded-full bg-[#1E3A8A] transition-[width] duration-200"
                style={{
                  width: `${Math.max(4, Math.min(100, exportProgress.percent))}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Ready-to-download direct link strip (reliable fallback if iframe blocks auto-download) */}
      {!exportProgress.active && readyDownload && (
        <div className="border-b border-[#E2DCD2] bg-[#F3EFE7] px-4 py-2 sm:px-8">
          <div className="mx-auto flex max-w-[1340px] flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 text-[#14532D] shrink-0" />
              <span className="font-medium text-[#1C1917] truncate">
                Tệp âm thanh đã sẵn sàng{" "}
                <span className="font-mono text-[#57534E] tabular-nums">
                  ({readyDownload.sizeLabel})
                </span>
                {readyDownload.usedFallback && (
                  <span className="ml-1.5 font-normal text-[#57534E]">
                    · Giọng đọc miễn phí không giới hạn
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={readyDownload.url}
                download={readyDownload.filename}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A8A] px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-[#172E6E] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Tải tệp ngay
              </a>
              <button
                type="button"
                onClick={onClearReadyDownload}
                aria-label="Đóng thanh tải tệp"
                className="rounded p-1 text-[#57534E] hover:bg-[#E2DCD2] hover:text-[#1C1917]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline error strip directly above controls so errors are never missed while scrolled */}
      {!exportProgress.active && errorMessage && (
        <div className="border-b border-[#991B1B]/20 bg-[#FEF2F2] px-4 py-2 sm:px-8">
          <div className="mx-auto flex max-w-[1340px] items-center justify-between gap-3 text-xs text-[#991B1B]">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Đóng thông báo lỗi"
              className="rounded p-0.5 hover:bg-[#991B1B]/10 shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle 2px playback progress line */}
      {!exportProgress.active && (
        <div className="h-[2px] w-full bg-[#EAE4D9]">
          <div
            className="h-full bg-[#1E3A8A] transition-[width] duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      <div className="mx-auto flex h-16 max-w-[1340px] items-center justify-between gap-3 px-4 sm:h-[68px] sm:gap-4 sm:px-8">
        {/* Left: Active episode, speaker & snippet */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs tabular-nums">
            {isPlaying && !isBusy && (
              <SoundWaveBars
                active
                color={character?.inkColor || "#1E3A8A"}
                size="sm"
              />
            )}
            <span
              className="font-semibold truncate"
              style={{ color: character?.inkColor || "#1E3A8A" }}
            >
              {character?.name || "Người kể chuyện"}
            </span>
            <span aria-hidden="true" className="text-[#D6CEBE]">
              ·
            </span>
            <span className="hidden max-w-[140px] truncate text-[#57534E] md:inline">
              {activeEpisode.title}
            </span>
            <span
              aria-hidden="true"
              className="hidden text-[#D6CEBE] md:inline"
            >
              ·
            </span>
            <span className="font-mono text-[11px] text-[#78716C] whitespace-nowrap shrink-0">
              {playbackPhase === "intro"
                ? "Mở đầu"
                : playbackPhase === "outro"
                  ? "Kết tập"
                  : `${String(activeIndex + 1).padStart(2, "0")}/${String(safeSegments.length).padStart(2, "0")}`}
            </span>
            <span className="hidden font-mono text-[11px] text-[#78716C] sm:inline whitespace-nowrap shrink-0">
              · {formatClock(currentTime)} / {formatClock(duration)}
            </span>
          </div>
          <p className="mt-0.5 truncate font-serif text-sm text-[#57534E]">
            {loadingNote ? (
              <span className="font-sans text-xs font-medium text-[#1E3A8A]">
                {loadingNote}
              </span>
            ) : playbackPhase === "intro" ? (
              activeEpisode.radioWrap?.introText
                ? stripCuesForPreview(activeEpisode.radioWrap.introText)
                : "Mở đầu radio đêm khuya"
            ) : playbackPhase === "outro" ? (
              activeEpisode.radioWrap?.outroText
                ? stripCuesForPreview(activeEpisode.radioWrap.outroText)
                : "Lời kết tập & nhạc nền"
            ) : segment ? (
              stripCuesForPreview(segment.text)
            ) : (
              activeEpisode.title
            )}
          </p>
        </div>

        {/* Center: Transport Controls */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onPrevious}
            disabled={activeIndex <= 0}
            aria-label="Đoạn trước"
            className="tactile-press rounded-xl p-2 text-[#57534E] transition-colors hover:bg-white/65 hover:text-[#1C1917] disabled:opacity-35"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? "Tạm dừng" : "Phát truyện"}
            className="liquid-glass-primary btn-sheen tactile-press flex h-10 w-10 items-center justify-center rounded-full text-white hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A8A]"
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 translate-x-[1px]" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={activeIndex >= safeSegments.length - 1}
            aria-label="Đoạn tiếp theo"
            className="tactile-press rounded-xl p-2 text-[#57534E] transition-colors hover:bg-white/65 hover:text-[#1C1917] disabled:opacity-35"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onCyclePlaybackRate}
            title="Đổi tốc độ phát"
            className="liquid-glass-btn tactile-press ml-1 hidden rounded-lg border border-[#D8D1C5]/80 px-2.5 py-1 font-mono text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A]/50 hover:text-[#1E3A8A] md:inline-block tabular-nums whitespace-nowrap shrink-0"
          >
            {playbackRate.toFixed(2).replace(/\.00$/, ".0")}×
          </button>
        </div>

        {/* Right: Voice Engine Mode Switch + Download WAV */}
        <div className="flex items-center justify-end gap-2 shrink-0">
          <div
            role="group"
            aria-label="Chọn nguồn giọng đọc"
            className="liquid-glass-track flex items-center rounded-xl p-0.5 text-[11px] font-medium"
          >
            <button
              type="button"
              onClick={() => onChangeVoiceMode("ai")}
              title="Giọng AI tự nhiên (tự gộp đoạn cùng nhân vật để tiết kiệm lượt)"
              className={`tactile-press inline-flex items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap shrink-0 ${
                voiceMode === "ai"
                  ? "liquid-glass-segment-active text-[#1E3A8A]"
                  : "text-[#57534E] hover:text-[#1C1917]"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>AI</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeVoiceMode("browser")}
              title="Giọng đọc trình duyệt miễn phí, không giới hạn lượt"
              className={`tactile-press inline-flex items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap shrink-0 ${
                voiceMode === "browser"
                  ? "liquid-glass-segment-active text-[#14532D]"
                  : "text-[#57534E] hover:text-[#1C1917]"
              }`}
            >
              <Volume2 className="h-3 w-3" />
              <span className="hidden sm:inline">Trình duyệt</span>
              <span className="sm:hidden">Máy</span>
            </button>
          </div>

          {onOpenTheaterMode && (
            <button
              type="button"
              onClick={onOpenTheaterMode}
              title="Mở chế độ nghe đêm (sóng âm tối giản nền tối + phụ đề)"
              aria-label="Mở chế độ nghe đêm"
              className="liquid-glass-btn tactile-press inline-flex items-center gap-1.5 rounded-xl border border-[#D8D1C5]/85 px-2.5 py-2 text-xs font-medium text-[#1C1917] hover:-translate-y-0.5 hover:border-[#1E3A8A]/50 hover:text-[#1E3A8A] whitespace-nowrap shrink-0"
            >
              <Moon className="h-3.5 w-3.5 text-[#1E3A8A]" />
              <span className="hidden xl:inline">Nghe đêm</span>
            </button>
          )}

          <button
            type="button"
            disabled={exportProgress.active}
            onClick={onExportWav}
            title={
              uncachedBatchCount === 0
                ? "Tất cả đoạn đã sẵn sàng — ghép nhanh trong ~1 giây"
                : voiceMode === "browser"
                ? "Xuất tệp .wav bằng giọng đọc miễn phí không giới hạn"
                : `Xuất tệp .wav (còn ${uncachedBatchCount} lượt gộp AI · tự chuyển sang giọng miễn phí nếu hết lượt)`
            }
            className="liquid-glass-btn btn-sheen tactile-press inline-flex items-center gap-1.5 rounded-xl border border-[#D8D1C5]/85 px-2.5 py-2 text-xs font-medium text-[#1C1917] hover:-translate-y-0.5 hover:border-[#1E3A8A]/50 hover:text-[#1E3A8A] disabled:opacity-50 sm:px-3 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">
              Tải .wav{" "}
              <span className="font-mono text-[#78716C] tabular-nums">
                {uncachedBatchCount === 0
                  ? "(sẵn sàng)"
                  : voiceMode === "browser"
                  ? "(miễn phí)"
                  : `(${uncachedBatchCount} lượt · ~${ttsHint.midSeconds}s)`}
              </span>
            </span>
            <span className="lg:hidden">.wav</span>
          </button>
        </div>
      </div>
    </div>
  );
}

