import { useEffect, useMemo, useRef, useState } from "react";
import { FileUp, Layers, Sparkles } from "lucide-react";
import {
  Character,
  Episode,
  PACE_LABELS,
  ReadingPace,
  Story,
} from "../types";
import { analyzeEpisodeWithChunking } from "../utils/api";
import {
  detectChaptersFromText,
  estimateConversion,
  splitTextForAnalysis,
} from "../utils/estimator";
import { rebalanceSegmentsPauses } from "../utils/pacing";
import {
  ConversionEstimateBox,
  LiveAnalyzeProgress,
} from "./ConversionEstimateBox";

interface CreateStoryViewProps {
  onStoryCreated: (story: Story) => void;
  onCancel: () => void;
}

const QUICK_SAMPLE_PASTE = `Chương 1: Cơn Mưa Cuối Hẻm
Mưa phùn bắt đầu rơi nhẹ trên con hẻm nhỏ cuối phố. Bà Tư vừa khép cánh cửa gỗ, vừa gọi vọng vào trong nhà:
— Minh ơi, lấy giúp bà cái áo mưa treo sau cánh cửa với, kẻo bố con về tới ngõ lại ướt hết bây giờ.

Từ trên gác xép, Minh lật đật chạy xuống, tay vẫn cầm cuốn sách đang đọc dở:
— Dạ, con mang ra ngay đây bà! Mà sao hôm nay bố về muộn thế bà nhỉ?

Chương 2: Chiếc Bánh Chưng Nóng
Vừa dứt lời, tiếng chuông xe đạp quen thuộc vang lên ngoài cổng. Ông Hùng dựng xe dưới mái hiên, phủi nhẹ mấy giọt nước trên vai rồi mỉm cười:
— Hôm nay đường ngập một đoạn nên bố đi vòng qua chợ mua thêm bánh chưng nóng cho hai bà cháu đây!

Bà Tư cười hiền hậu, cầm lấy chiếc khăn khô đưa cho con trai:
— Thôi vào nhà lau mặt cho ấm đi con, ngoài hiên gió lạnh lắm rồi.`;

export function CreateStoryView({
  onStoryCreated,
  onCancel,
}: CreateStoryViewProps) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [rawText, setRawText] = useState("");
  const [readingPace, setReadingPace] = useState<ReadingPace>("natural");
  const [splitByChapters, setSplitByChapters] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [liveProgress, setLiveProgress] = useState<LiveAnalyzeProgress | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timingRef = useRef<{ startedAt: number; estimatedEndAt: number } | null>(
    null
  );

  const detectedChapters = useMemo(
    () => detectChaptersFromText(rawText),
    [rawText]
  );

  const hasMultipleChapters = detectedChapters.length >= 2;
  const effectiveEpisodeList = useMemo(() => {
    if (hasMultipleChapters && splitByChapters) {
      return detectedChapters;
    }
    const trimmed = rawText.trim();
    if (!trimmed) return [];
    return [
      {
        title: "Tập 1",
        rawText: trimmed,
        wordCount: trimmed.split(/\s+/).length,
      },
    ];
  }, [detectedChapters, hasMultipleChapters, rawText, splitByChapters]);

  const estimate = useMemo(
    () =>
      estimateConversion({
        rawText,
        episodeCount: Math.max(1, effectiveEpisodeList.length),
        readingPace,
      }),
    [rawText, effectiveEpisodeList.length, readingPace]
  );

  // Smooth countdown ticker while AI casting is running
  useEffect(() => {
    if (!liveProgress?.active) return;
    const interval = window.setInterval(() => {
      const meta = timingRef.current;
      if (!meta) return;
      const now = Date.now();
      const elapsedSeconds = Math.max(0, Math.floor((now - meta.startedAt) / 1000));
      const remainingSeconds = Math.max(
        0,
        Math.ceil((meta.estimatedEndAt - now) / 1000)
      );
      setLiveProgress((prev) => {
        if (!prev?.active) return prev;
        // Gently creep progress bar up to 92% within the active episode slice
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
  }, [liveProgress?.active]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      if (content.trim()) {
        setRawText(content.trim());
        if (!title.trim()) {
          setTitle(file.name.replace(/\.(txt|md)$/i, ""));
        }
        setError(null);
      }
    };
    reader.readAsText(file, "utf-8");
    e.target.value = "";
  };

  const handleCancelAnalyze = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    timingRef.current = null;
    setLiveProgress(null);
  };

  const handleAnalyzeWithAI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rawText.trim().length < 10 || effectiveEpisodeList.length === 0) {
      setError("Vui lòng dán nội dung truyện dài tối thiểu 10 ký tự.");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);

    const totalEpisodes = effectiveEpisodeList.length;
    const startedAt = Date.now();
    const initialEstimateMs = Math.max(4000, estimate.analyzeMidSeconds * 1000);
    timingRef.current = {
      startedAt,
      estimatedEndAt: startedAt + initialEstimateMs,
    };

    setLiveProgress({
      active: true,
      currentEpisode: 1,
      totalEpisodes,
      stageLabel:
        totalEpisodes > 1
          ? `Đang phân vai Tập 1/${totalEpisodes} (${effectiveEpisodeList[0].title})...`
          : "Đang phân vai nhân vật & thêm nhịp lấy hơi...",
      percent: 6,
      elapsedSeconds: 0,
      remainingSeconds: Math.ceil(initialEstimateMs / 1000),
    });

    try {
      let sharedCharacters: Character[] = [];
      let projectTitle = title.trim();
      let projectAuthor = author.trim();
      let projectSummary = "";
      const builtEpisodes: Episode[] = [];

      const totalChunksAcrossAll = effectiveEpisodeList.reduce(
        (sum, ch) => sum + splitTextForAnalysis(ch.rawText).length,
        0
      );
      let completedChunks = 0;
      let measuredChunkMsTotal = 0;

      for (let i = 0; i < totalEpisodes; i++) {
        if (controller.signal.aborted) return;
        const chapter = effectiveEpisodeList[i];

        const result = await analyzeEpisodeWithChunking({
          rawText: chapter.rawText,
          title: projectTitle || undefined,
          author: projectAuthor || undefined,
          readingPace,
          episodeTitle: chapter.title,
          existingCharacters:
            sharedCharacters.length > 0 ? sharedCharacters : undefined,
          signal: controller.signal,
          onChunkStart: (chunkIdx, epChunks) => {
            const basePct =
              Math.round((completedChunks / Math.max(1, totalChunksAcrossAll)) * 90) + 5;
            const chunkSuffix =
              epChunks > 1 ? ` · Phần ${chunkIdx + 1}/${epChunks}` : "";
            setLiveProgress((prev) =>
              prev
                ? {
                    ...prev,
                    currentEpisode: i + 1,
                    percent: Math.max(prev.percent, basePct),
                    stageLabel:
                      totalEpisodes > 1
                        ? `Đang phân vai Tập ${i + 1}/${totalEpisodes} (${chapter.title})${chunkSuffix}...`
                        : `Đang phân vai nhân vật & thêm nhịp thở${chunkSuffix}...`,
                  }
                : prev
            );
          },
          onChunkComplete: (_chunkIdx, _epChunks, durationMs) => {
            completedChunks += 1;
            measuredChunkMsTotal += durationMs;
            const remainingChunks = Math.max(0, totalChunksAcrossAll - completedChunks);
            if (remainingChunks > 0) {
              const avgChunkMs = measuredChunkMsTotal / completedChunks;
              timingRef.current = {
                startedAt,
                estimatedEndAt: Date.now() + Math.round(remainingChunks * avgChunkMs),
              };
            }
          },
        });

        sharedCharacters = result.characters;
        if (!projectTitle) {
          projectTitle = totalEpisodes > 1 ? title.trim() || result.title : result.title;
        }
        if (!projectAuthor) {
          projectAuthor = result.author;
        }
        if (!projectSummary && result.summary) {
          projectSummary = result.summary;
        }

        const now = Date.now();
        builtEpisodes.push({
          id: `ep_${now}_${i + 1}`,
          title: chapter.title || `Tập ${i + 1}`,
          rawText: chapter.rawText,
          segments: result.segments,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (controller.signal.aborted) return;

      const now = Date.now();
      const newStory: Story = {
        id: `story_${now}_${Math.random().toString(36).slice(2, 6)}`,
        title: projectTitle || "Dự án truyện mới",
        author: projectAuthor || "Bản thảo cá nhân",
        summary: projectSummary,
        readingPace,
        characters: sharedCharacters,
        episodes: builtEpisodes,
        activeEpisodeId: builtEpisodes[0].id,
        createdAt: now,
        updatedAt: now,
      };

      timingRef.current = null;
      setLiveProgress(null);
      onStoryCreated(newStory);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        setLiveProgress(null);
        return;
      }
      timingRef.current = null;
      setLiveProgress(null);
      setError(
        err instanceof Error
          ? err.message
          : "Không thể phân vai tự động lúc này. Vui lòng thử lại."
      );
    } finally {
      abortRef.current = null;
    }
  };

  const handleCreateManual = () => {
    const trimmed = rawText.trim();
    if (trimmed.length < 5 || effectiveEpisodeList.length === 0) {
      setError("Vui lòng nhập ít nhất một đoạn văn bản trước khi tạo bản thảo.");
      return;
    }

    const now = Date.now();
    const episodes: Episode[] = effectiveEpisodeList.map((ch, epIdx) => {
      const paragraphs = ch.rawText
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
      return {
        id: `ep_${now}_${epIdx + 1}`,
        title: ch.title || `Tập ${epIdx + 1}`,
        rawText: ch.rawText,
        segments: rebalanceSegmentsPauses(
          paragraphs.map((p, idx) => ({
            id: `seg_${now}_${epIdx}_${idx}`,
            characterId: "narrator",
            text: p,
            emotion: "Tự nhiên, truyền cảm",
            pauseAfterMs: 120,
          })),
          readingPace
        ),
        createdAt: now,
        updatedAt: now,
      };
    });

    const manualStory: Story = {
      id: `story_${now}_${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim() || "Dự án truyện mới",
      author: author.trim() || "Bản thảo cá nhân",
      summary: episodes[0]?.segments[0]?.text.slice(0, 140) || "",
      readingPace,
      characters: [
        {
          id: "narrator",
          name: "Người kể chuyện",
          role: "narrator",
          voiceName: "Kore",
          toneTag: "Dịu dàng, tự nhiên",
          voicePersona:
            "Giọng kể chuyện tiếng Việt tự nhiên như người bình thường, biết lấy hơi nhẹ và nhấn nhá theo dấu câu.",
          inkColor: "#1E3A8A",
        },
      ],
      episodes,
      activeEpisodeId: episodes[0].id,
      createdAt: now,
      updatedAt: now,
    };

    onStoryCreated(manualStory);
  };

  const isAnalyzing = Boolean(liveProgress?.active);

  return (
    <div className="mx-auto max-w-[1340px] px-5 pt-8 pb-20 sm:px-8">
      <form
        onSubmit={handleAnalyzeWithAI}
        className="grid grid-cols-1 items-start gap-7 lg:grid-cols-12 lg:gap-8"
      >
        {/* Left 8-Col Primary Manuscript Authoring Sheet */}
        <section className="primary-sheet rounded-2xl p-5 sm:p-8 lg:col-span-8">
          <header className="border-b border-[#E5DFD3] pb-5">
            <p className="text-xs text-[#78716C]">
              Khu vực soạn thảo chính · Hỗ trợ chia nhiều tập & tự tách theo chương
            </p>
            <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-[#1C1917] sm:text-4xl text-balance">
              Tạo dự án truyện mới
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#57534E]">
              Dán trực tiếp văn bản truyện hoặc tải tệp{" "}
              <span className="font-mono text-xs">.txt</span>. Khi văn bản có nhiều chương (
              <span className="font-serif italic">Chương 1, Tập 2, Phần 3...</span>
              ), hệ thống tự động tách thành nhiều tập dùng chung Sổ Nhân Vật.
            </p>
          </header>

          <div className="mt-6 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="story-title"
                  className="mb-1.5 block text-xs font-medium text-[#57534E]"
                >
                  Tên dự án truyện (tùy chọn — AI tự gợi ý nếu bỏ trống)
                </label>
                <input
                  id="story-title"
                  type="text"
                  disabled={isAnalyzing}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ví dụ: Đêm mưa cuối hẻm..."
                  className="w-full rounded-lg border border-[#D8D1C5] bg-white px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="story-author"
                  className="mb-1.5 block text-xs font-medium text-[#57534E]"
                >
                  Tác giả (tùy chọn)
                </label>
                <input
                  id="story-author"
                  type="text"
                  disabled={isAnalyzing}
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="Ví dụ: Thạch Lam, Bản thảo cá nhân..."
                  className="w-full rounded-lg border border-[#D8D1C5] bg-white px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            {/* Story Textarea */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="story-raw-text"
                  className="text-xs font-medium text-[#57534E]"
                >
                  Nội dung văn bản truyện
                </label>

                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => {
                      setRawText(QUICK_SAMPLE_PASTE);
                      if (!title.trim()) setTitle("Chiếc Áo Mưa Cuối Hẻm");
                      setSplitByChapters(true);
                      setError(null);
                    }}
                    className="text-[#1E3A8A] underline decoration-[#1E3A8A]/30 underline-offset-2 hover:decoration-[#1E3A8A] disabled:opacity-50"
                  >
                    Dán thử truyện mẫu 2 chương
                  </button>

                  <span aria-hidden="true" className="text-[#D6CEBE]">
                    ·
                  </span>

                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[#57534E] hover:text-[#1C1917] disabled:opacity-50"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    Tải tệp .txt
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.md,text/plain"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
              </div>

              <textarea
                id="story-raw-text"
                rows={13}
                disabled={isAnalyzing}
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Dán nội dung truyện vào đây... Mẹo: đặt tiêu đề như 'Chương 1: ...', 'Chương 2: ...' (hoặc ngăn bằng '---') để hệ thống tự động tách thành nhiều tập."
                className="w-full rounded-xl border border-[#D8D1C5] bg-white px-5 py-4 font-serif text-[17px] leading-[1.8] text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none disabled:opacity-65"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-[#991B1B]/25 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
              >
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5DFD3] pt-5">
              <button
                type="button"
                onClick={onCancel}
                disabled={isAnalyzing}
                className="rounded-lg px-4 py-2.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917] disabled:opacity-50 whitespace-nowrap"
              >
                Quay lại
              </button>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleCreateManual}
                  disabled={isAnalyzing || rawText.trim().length < 5}
                  className="rounded-lg border border-[#D8D1C5] bg-[#FDFCF9] px-4 py-2.5 text-sm font-medium text-[#1C1917] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                >
                  Tạo bản thảo thủ công
                </button>

                <button
                  type="submit"
                  disabled={isAnalyzing || rawText.trim().length < 10}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 py-2.5 text-sm font-medium text-white shadow-[0_2px_10px_-3px_rgba(30,58,138,0.45)] transition-[background-color,transform] duration-150 hover:-translate-y-0.5 hover:bg-[#172E6E] disabled:opacity-50 whitespace-nowrap"
                >
                  <Sparkles className="h-4 w-4" />
                  {effectiveEpisodeList.length > 1
                    ? `Phân vai ${effectiveEpisodeList.length} tập & Thêm nhịp thở`
                    : "Phân vai & Thêm nhịp thở"}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Right 4-Col Recessed Secondary Configuration & Estimate Rail */}
        <aside className="secondary-rail rounded-2xl p-5 sm:p-6 lg:col-span-4 lg:sticky lg:top-20 space-y-6">
          <div className="border-b border-[#DCD4C6] pb-3.5">
            <p className="text-[11px] font-medium text-[#78716C]">
              Bảng phụ · Cấu hình & ước tính
            </p>
            <h2 className="mt-1 font-serif text-lg font-semibold text-[#1C1917]">
              Thiết lập chuyển đổi
            </h2>
          </div>

          {/* Reading Pace Selector */}
          <div>
            <span className="mb-2.5 block text-xs font-medium text-[#57534E]">
              Nhịp kể chuyện mặc định toàn dự án
            </span>
            <div className="space-y-2">
              {(Object.keys(PACE_LABELS) as ReadingPace[]).map((pace) => {
                const selected = readingPace === pace;
                return (
                  <button
                    key={pace}
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => setReadingPace(pace)}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition-colors disabled:opacity-60 ${
                      selected
                        ? "border-[#1E3A8A] bg-[#FDFCF9] text-[#1C1917] shadow-xs"
                        : "border-[#DCD4C6] bg-[#F5F0E7]/80 text-[#57534E] hover:border-[#C5BBA9] hover:bg-[#FDFCF9]/70"
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#1C1917]">
                      {PACE_LABELS[pace].label}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#57534E]">
                      {PACE_LABELS[pace].desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Auto-detected Chapter Split Strip */}
          {hasMultipleChapters && (
            <div className="rounded-xl border border-[#DCD4C6] bg-[#FDFCF9]/85 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
                  <Layers className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                  <span>Phát hiện {detectedChapters.length} chương</span>
                </div>

                <div
                  role="group"
                  aria-label="Cách chia tập"
                  className="flex items-center gap-1 rounded-lg bg-[#EAE4D9] p-0.5"
                >
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => setSplitByChapters(true)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      splitByChapters
                        ? "bg-[#FDFCF9] text-[#1E3A8A] shadow-xs"
                        : "text-[#57534E] hover:text-[#1C1917]"
                    }`}
                  >
                    Tách {detectedChapters.length} tập
                  </button>
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => setSplitByChapters(false)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      !splitByChapters
                        ? "bg-[#FDFCF9] text-[#1E3A8A] shadow-xs"
                        : "text-[#57534E] hover:text-[#1C1917]"
                    }`}
                  >
                    Gộp 1 tập
                  </button>
                </div>
              </div>

              {splitByChapters && (
                <div className="mt-3 max-h-44 divide-y divide-[#E5DFD3] overflow-y-auto border-t border-[#E5DFD3] pt-2">
                  {detectedChapters.map((ch, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[11px] text-[#78716C] tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="font-serif text-xs text-[#1C1917] truncate">
                          {ch.title}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#78716C] tabular-nums shrink-0">
                        {ch.wordCount} từ
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Pre-action Estimate & Live Countdown Progress Bar */}
          <ConversionEstimateBox
            estimate={estimate}
            liveProgress={liveProgress}
            onCancelLive={handleCancelAnalyze}
          />
        </aside>
      </form>
    </div>
  );
}
