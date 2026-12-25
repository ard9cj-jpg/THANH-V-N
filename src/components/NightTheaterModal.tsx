import { useEffect, useMemo, useRef } from "react";
import {
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { Episode, Story, VoiceEngineMode } from "../types";
import { PlaybackPhase } from "../hooks/useStoryPlayer";
import { getEffectiveRadioWrap, getProjectNarrator } from "../utils/radioWrap";

interface NightTheaterModalProps {
  open: boolean;
  story: Story;
  activeEpisode: Episode;
  activeIndex: number;
  isPlaying: boolean;
  playbackPhase: PlaybackPhase;
  voiceMode: VoiceEngineMode;
  loadingSegmentId: string | null;
  loadingNote: string | null;
  playbackRate: number;
  currentTime: number;
  duration: number;
  isExporting: boolean;
  readAudioEnergy: () => number;
  onClose: () => void;
  onTogglePlayPause: () => void;
  onPlayFromStart: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onCyclePlaybackRate: () => void;
  onExportWav: () => void;
  onOpenRadioEditor: () => void;
}

function stripSpeechCues(text: string): string {
  return text
    .replace(/<(?:breath|sigh|laugh|gasp)>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function NightTheaterModal({
  open,
  story,
  activeEpisode,
  activeIndex,
  isPlaying,
  playbackPhase,
  voiceMode,
  loadingSegmentId,
  loadingNote,
  playbackRate,
  currentTime,
  duration,
  isExporting,
  readAudioEnergy,
  onClose,
  onTogglePlayPause,
  onPlayFromStart,
  onPrevious,
  onNext,
  onCyclePlaybackRate,
  onExportWav,
  onOpenRadioEditor,
}: NightTheaterModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    isPlaying,
    voiceMode,
    playbackPhase,
    readAudioEnergy,
  });
  stateRef.current = { isPlaying, voiceMode, playbackPhase, readAudioEnergy };

  const safeSegments = Array.isArray(activeEpisode.segments)
    ? activeEpisode.segments
    : [];
  const safeCharacters = Array.isArray(story.characters) ? story.characters : [];
  const wrap = useMemo(
    () => getEffectiveRadioWrap(activeEpisode.radioWrap),
    [activeEpisode.radioWrap]
  );
  const narrator = useMemo(() => getProjectNarrator(story), [story]);
  const segment = safeSegments[activeIndex] || safeSegments[0];
  const activeSpeaker =
    playbackPhase === "intro" || playbackPhase === "outro"
      ? narrator
      : safeCharacters.find((c) => c.id === segment?.characterId) || narrator;

  const isBusy = Boolean(loadingSegmentId);
  const progressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const phaseLabel =
    playbackPhase === "intro"
      ? "Mở đầu"
      : playbackPhase === "outro"
        ? "Kết tập"
        : `Đoạn ${String(activeIndex + 1).padStart(2, "0")}/${String(safeSegments.length).padStart(2, "0")}`;

  const subtitleText = useMemo(() => {
    if (playbackPhase === "intro") {
      return stripSpeechCues(wrap.introText) || "Đang mở đầu tập truyện đêm nay...";
    }
    if (playbackPhase === "outro") {
      return (
        stripSpeechCues(wrap.outroText) ||
        "Cảm ơn bạn đã lắng nghe. Chúc bạn một giấc ngủ thật dịu dàng."
      );
    }
    return segment ? stripSpeechCues(segment.text) : activeEpisode.title;
  }, [activeEpisode.title, playbackPhase, segment, wrap.introText, wrap.outroText]);

  // ESC to close & Space to toggle play/pause while theater mode is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === " " && e.target === document.body) {
        e.preventDefault();
        onTogglePlayPause();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, onTogglePlayPause]);

  // Minimalist luminous horizontal waveform visualizer (60fps, reduced-motion safe)
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let rafId = 0;
    let phase = 0;
    let smoothEnergy = 0.04;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(320, rect.width);
      height = Math.max(140, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (staticOnly: boolean) => {
      const st = stateRef.current;
      let targetEnergy = 0.03;

      if (st.isPlaying && !staticOnly) {
        const real = st.readAudioEnergy();
        if (real > 0.015) {
          targetEnergy = 0.14 + real * 0.92;
        } else if (st.voiceMode === "browser") {
          // Gentle synthetic speech contour when Web Audio cannot tap SpeechSynthesis
          targetEnergy =
            0.26 +
            0.22 * Math.sin(phase * 1.9) * Math.sin(phase * 0.73) +
            0.12 * Math.sin(phase * 3.1);
        } else {
          // Calm ambient music breathe
          targetEnergy = 0.18 + 0.1 * Math.sin(phase * 1.4);
        }
      } else if (st.isPlaying && staticOnly) {
        targetEnergy = 0.24;
      }

      smoothEnergy += (targetEnergy - smoothEnergy) * 0.12;
      phase += staticOnly ? 0 : st.isPlaying ? 0.042 : 0.008;

      ctx.clearRect(0, 0, width, height);
      const midY = height / 2;

      // Soft ambient horizon glow behind active wave
      const glowRadius = Math.max(width * 0.36, 220);
      const glow = ctx.createRadialGradient(
        width / 2,
        midY,
        4,
        width / 2,
        midY,
        glowRadius
      );
      const glowAlpha = 0.06 + smoothEnergy * 0.18;
      glow.addColorStop(
        0,
        st.playbackPhase === "intro" || st.playbackPhase === "outro"
          ? `rgba(167, 139, 250, ${glowAlpha.toFixed(3)})`
          : `rgba(96, 165, 250, ${glowAlpha.toFixed(3)})`
      );
      glow.addColorStop(0.55, `rgba(129, 140, 248, ${(glowAlpha * 0.38).toFixed(3)})`);
      glow.addColorStop(1, "rgba(5, 6, 11, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Center faint baseline rule
      const baseGrad = ctx.createLinearGradient(0, midY, width, midY);
      baseGrad.addColorStop(0, "rgba(148, 163, 184, 0)");
      baseGrad.addColorStop(0.2, "rgba(148, 163, 184, 0.16)");
      baseGrad.addColorStop(0.5, "rgba(191, 219, 254, 0.34)");
      baseGrad.addColorStop(0.8, "rgba(148, 163, 184, 0.16)");
      baseGrad.addColorStop(1, "rgba(148, 163, 184, 0)");
      ctx.strokeStyle = baseGrad;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      // Draw 3 delicate harmonic ribbons mirroring the minimalist late-night visualizer
      const ribbons = [
        { amp: 1.0, freq: 1.8, speed: 1.0, width: 2.2, alpha: 0.92, c1: "#60A5FA", c2: "#A78BFA" },
        { amp: 0.68, freq: 2.7, speed: -1.35, width: 1.5, alpha: 0.56, c1: "#818CF8", c2: "#38BDF8" },
        { amp: 0.44, freq: 3.6, speed: 0.72, width: 1.1, alpha: 0.38, c1: "#C4B5FD", c2: "#60A5FA" },
      ];

      const maxAmp = Math.min(height * 0.42, 68);
      const step = 4;

      ribbons.forEach((ribbon, rIdx) => {
        const grad = ctx.createLinearGradient(width * 0.1, midY, width * 0.9, midY);
        grad.addColorStop(0, "rgba(96, 165, 250, 0)");
        grad.addColorStop(0.28, ribbon.c1);
        grad.addColorStop(0.52, rIdx === 0 && smoothEnergy > 0.36 ? "#C4B5FD" : ribbon.c2);
        grad.addColorStop(0.74, ribbon.c1);
        grad.addColorStop(1, "rgba(129, 140, 248, 0)");

        ctx.save();
        ctx.globalAlpha = ribbon.alpha * (0.45 + Math.min(0.55, smoothEnergy * 0.75));
        ctx.strokeStyle = grad;
        ctx.lineWidth = ribbon.width;
        ctx.lineCap = "round";
        ctx.beginPath();

        for (let x = 0; x <= width; x += step) {
          const norm = x / width;
          // Smooth bell taper so wave blooms in the center and vanishes cleanly at edges
          const envelope = Math.pow(Math.sin(Math.PI * norm), 1.85);
          const wave =
            Math.sin(norm * Math.PI * 2 * ribbon.freq + phase * ribbon.speed) * 0.65 +
            Math.sin(norm * Math.PI * 2 * (ribbon.freq * 1.9 + 0.5) - phase * (ribbon.speed * 0.8)) *
              0.35;
          const y = midY + wave * envelope * maxAmp * ribbon.amp * smoothEnergy;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      });

      if (!staticOnly) {
        rafId = window.requestAnimationFrame(() => drawFrame(false));
      }
    };

    resize();
    window.addEventListener("resize", resize);
    drawFrame(prefersReduced);

    return () => {
      window.removeEventListener("resize", resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chế độ nghe đêm sóng âm tối giản"
      className="fixed inset-0 z-50 flex flex-col justify-between bg-[#05060B] text-[#F1F5F9]"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 75% 48% at 50% 46%, rgba(30, 58, 138, 0.16) 0%, rgba(15, 23, 42, 0.08) 52%, rgba(5, 6, 11, 0) 100%)",
      }}
    >
      {/* Top Minimal 1-Line Header */}
      <header className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8 sm:py-5">
        <div className="flex min-w-0 items-center gap-2.5 text-xs sm:text-sm">
          <span className="truncate font-serif font-medium text-[#E2E8F0]">
            {story.title}
          </span>
          <span aria-hidden="true" className="text-white/25">
            ·
          </span>
          <span className="hidden truncate text-[#94A3B8] sm:inline">
            {activeEpisode.title}
          </span>
          <span
            aria-hidden="true"
            className="hidden text-white/25 sm:inline"
          >
            ·
          </span>
          <span className="font-mono text-[11px] text-[#93C5FD] tabular-nums whitespace-nowrap shrink-0">
            {phaseLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenRadioEditor}
            className="liquid-glass-dark rounded-xl px-3 py-1.5 text-xs font-medium text-[#E2E8F0] whitespace-nowrap shrink-0"
          >
            Lời dẫn
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Thoát chế độ nghe đêm"
            className="liquid-glass-dark inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#E2E8F0] whitespace-nowrap shrink-0"
          >
            <X className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Đóng</span>
          </button>
        </div>
      </header>

      {/* Center Stage: Acoustic Horizon Wave + Centered Luminous Subtitles */}
      <main className="flex flex-1 flex-col items-center justify-center px-5 sm:px-10">
        <div className="w-full max-w-5xl">
          <canvas
            ref={canvasRef}
            className="h-36 w-full sm:h-44 md:h-52"
            aria-hidden="true"
          />
        </div>

        <div className="mt-4 flex max-w-3xl flex-col items-center text-center sm:mt-6">
          <p className="text-xs font-medium tracking-wide text-[#93C5FD]/90">
            {playbackPhase === "intro"
              ? `${activeSpeaker.name} · Mở đầu radio đêm`
              : playbackPhase === "outro"
                ? `${activeSpeaker.name} · Kết tập`
                : activeSpeaker.name}
          </p>

          <p
            key={`${playbackPhase}-${activeIndex}`}
            className="animate-page-enter mt-3 font-serif text-xl leading-[1.6] text-[#F1F5F9] sm:text-2xl md:text-[26px]"
            style={{
              textShadow:
                "0 0 28px rgba(96, 165, 250, 0.22), 0 0 12px rgba(167, 139, 250, 0.14)",
            }}
          >
            {loadingNote ? (
              <span className="font-sans text-base text-[#BFDBFE]">
                {loadingNote}
              </span>
            ) : (
              subtitleText
            )}
          </p>

          <div className="mt-6 flex items-center gap-3 text-[11px] font-mono text-[#94A3B8] tabular-nums">
            <span>{formatClock(currentTime)}</span>
            <div className="h-[2px] w-40 overflow-hidden rounded-full bg-white/15 sm:w-56">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#60A5FA] via-[#818CF8] to-[#A78BFA] transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span>{formatClock(duration)}</span>
          </div>
        </div>
      </main>

      {/* Bottom Dark Liquid Glass Transport Dock */}
      <footer className="flex justify-center px-4 pb-6 pt-3 sm:px-8 sm:pb-8">
        <div className="liquid-glass-dark flex flex-nowrap items-center gap-1.5 rounded-2xl px-3 py-2 sm:gap-2.5 sm:px-4">
          <button
            type="button"
            onClick={onPlayFromStart}
            title={
              wrap.introEnabled && wrap.introText.trim()
                ? "Phát lại từ phần mở đầu"
                : "Phát lại từ đầu tập"
            }
            className="tactile-press inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium text-[#CBD5E1] hover:bg-white/10 hover:text-white whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Từ đầu</span>
          </button>

          <button
            type="button"
            onClick={onPrevious}
            disabled={activeIndex <= 0 && playbackPhase === "story"}
            aria-label="Đoạn trước"
            className="tactile-press rounded-xl p-2 text-[#CBD5E1] hover:bg-white/10 hover:text-white disabled:opacity-35 shrink-0"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? "Tạm dừng" : "Phát truyện"}
            className="tactile-press flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#60A5FA] via-[#6366F1] to-[#8B5CF6] text-white shadow-[0_0_24px_-4px_rgba(99,102,241,0.75)] hover:brightness-110 active:scale-95 shrink-0"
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
            className="tactile-press rounded-xl p-2 text-[#CBD5E1] hover:bg-white/10 hover:text-white disabled:opacity-35 shrink-0"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onCyclePlaybackRate}
            title="Đổi tốc độ đọc"
            className="tactile-press rounded-xl px-2.5 py-1.5 font-mono text-xs text-[#CBD5E1] hover:bg-white/10 hover:text-white tabular-nums whitespace-nowrap shrink-0"
          >
            {playbackRate.toFixed(2).replace(/\.00$/, ".0")}×
          </button>

          <button
            type="button"
            disabled={isExporting}
            onClick={onExportWav}
            className="tactile-press inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-[#F1F5F9] hover:bg-white/18 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tải .wav</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
