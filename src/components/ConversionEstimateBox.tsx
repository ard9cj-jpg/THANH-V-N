import { Clock, Loader2, X } from "lucide-react";
import {
  ConversionEstimate,
  formatCountdownClock,
  formatDurationVi,
  formatRangeVi,
} from "../utils/estimator";

export interface LiveAnalyzeProgress {
  active: boolean;
  currentEpisode: number;
  totalEpisodes: number;
  stageLabel: string;
  percent: number;
  elapsedSeconds: number;
  remainingSeconds: number;
}

interface ConversionEstimateBoxProps {
  estimate: ConversionEstimate;
  liveProgress?: LiveAnalyzeProgress | null;
  onCancelLive?: () => void;
}

export function ConversionEstimateBox({
  estimate,
  liveProgress,
  onCancelLive,
}: ConversionEstimateBoxProps) {
  if (liveProgress?.active) {
    const isWrappingUp = liveProgress.remainingSeconds <= 0;
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-xl border border-[#1E3A8A]/30 bg-[#F3EFE7] px-5 py-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-[#1C1917]">
            <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A] shrink-0" />
            <span>{liveProgress.stageLabel}</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-[#57534E] tabular-nums whitespace-nowrap">
              {liveProgress.percent}%
            </span>
            {onCancelLive && (
              <button
                type="button"
                onClick={onCancelLive}
                className="inline-flex items-center gap-1 rounded-md border border-[#D8D1C5] bg-[#FBF9F5] px-2.5 py-1 text-xs font-medium text-[#57534E] transition-colors hover:border-[#991B1B]/40 hover:text-[#991B1B] whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                Hủy
              </button>
            )}
          </div>
        </div>

        {/* Smooth horizontal progress track */}
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#E2DCD2]">
          <div
            className="h-full rounded-full bg-[#1E3A8A] transition-[width] duration-300 ease-out"
            style={{ width: `${Math.max(4, Math.min(100, liveProgress.percent))}%` }}
          />
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534E] tabular-nums">
          <span>
            Đã chạy{" "}
            <span className="font-mono font-medium text-[#1C1917]">
              {formatCountdownClock(liveProgress.elapsedSeconds)}
            </span>
          </span>
          <span>
            {isWrappingUp ? (
              <span className="italic text-[#1E3A8A]">
                Đang hoàn tất những bước cuối...
              </span>
            ) : (
              <>
                Dự kiến còn{" "}
                <span className="font-mono font-semibold text-[#1E3A8A]">
                  ~{formatCountdownClock(liveProgress.remainingSeconds)}
                </span>
              </>
            )}
          </span>
        </div>
      </div>
    );
  }

  if (estimate.wordCount === 0) {
    return null;
  }

  // Visual intensity scale (0–100%) based on estimated TTS conversion time up to 3 minutes
  const workloadPct = Math.min(
    100,
    Math.max(10, Math.round((estimate.ttsMidSeconds / 150) * 100))
  );

  return (
    <div className="rounded-xl border border-[#E2DCD2] bg-[#F3EFE7]/75 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
          <Clock className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
          <span>Dự kiến thời gian chuyển đổi</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#57534E] tabular-nums">
          <span>{estimate.wordCount} từ</span>
          <span aria-hidden="true">·</span>
          <span>{estimate.episodeCount} tập</span>
          <span aria-hidden="true">·</span>
          <span>~{estimate.estimatedSegments} đoạn thoại</span>
        </div>
      </div>

      {/* Subtle gauge showing relative conversion length */}
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#E2DCD2]">
        <div
          className="h-full rounded-full bg-[#1E3A8A]/75 transition-[width] duration-200"
          style={{ width: `${workloadPct}%` }}
        />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <div className="text-[11px] text-[#78716C]">Thời lượng đọc dự kiến</div>
          <div className="mt-0.5 font-mono text-sm font-medium text-[#1C1917] tabular-nums">
            ~{formatDurationVi(estimate.estimatedAudioSeconds)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#78716C]">Phân vai & chèn hơi thở</div>
          <div className="mt-0.5 font-mono text-sm font-medium text-[#1E3A8A] tabular-nums">
            {formatRangeVi(estimate.analyzeMinSeconds, estimate.analyzeMaxSeconds)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#78716C]">Tạo toàn bộ giọng (.wav)</div>
          <div className="mt-0.5 font-mono text-sm font-medium text-[#1C1917] tabular-nums">
            {formatRangeVi(estimate.ttsMinSeconds, estimate.ttsMaxSeconds)}
          </div>
        </div>
      </div>
    </div>
  );
}
