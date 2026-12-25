import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, Plus, Trash2 } from "lucide-react";
import { PACE_LABELS, Story } from "../types";
import { BREATH_PRESET_OPTIONS } from "../utils/breathSound";
import { OUTRO_MUSIC_OPTIONS } from "../utils/outroMusic";
import {
  SFX_CATALOG,
  SFX_LIBRARY_CHANGED_EVENT,
  listCustomSfxEntries,
} from "../utils/sfxEngine";
import { SoundLibraryTab } from "./SoundLibraryTab";

interface LibraryViewProps {
  stories: Story[];
  activeStoryId: string;
  initialTab?: "stories" | "sfx";
  onSelectStory: (storyId: string) => void;
  onDeleteStory: (storyId: string) => void;
  onCreateNew: () => void;
}

function formatDateVi(ts: number): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

function StoryCover({
  story,
  index,
  compact = false,
}: {
  story: Story;
  index: number;
  compact?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (story.coverImage && !imgFailed) {
    return (
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-[#DDD5C7] bg-[#EAE4D9]">
        <img
          src={story.coverImage}
          alt={`Minh họa bìa truyện ${story.title}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
        />
      </div>
    );
  }

  const romanNumeral = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][
    index % 10
  ];
  return (
    <div
      className={`flex aspect-[3/4] w-full flex-col justify-between rounded-xl border border-[#DDD5C7] bg-[#F4EFE6] text-[#1C1917] ${
        compact ? "p-4" : "p-6"
      }`}
    >
      <div className="flex items-center justify-between border-b border-[#D8D1C5] pb-2.5 text-[11px] text-[#78716C] tabular-nums">
        <span>TẬP {romanNumeral}</span>
        <span>{story.characters.length} VAI</span>
      </div>

      <div className="my-auto py-3">
        <p
          className={`font-serif font-semibold leading-snug text-[#1C1917] line-clamp-3 ${
            compact ? "text-base" : "text-xl"
          }`}
        >
          {story.title}
        </p>
        <p className="mt-1.5 font-serif text-xs italic text-[#57534E]">
          {story.author}
        </p>
      </div>

      <div className="flex items-center justify-between border-t border-[#D8D1C5] pt-2.5 text-[11px] text-[#78716C]">
        <span>Thanh Văn</span>
        <BookOpen className="h-3.5 w-3.5 text-[#1E3A8A]" />
      </div>
    </div>
  );
}

export function LibraryView({
  stories,
  activeStoryId,
  initialTab = "stories",
  onSelectStory,
  onDeleteStory,
  onCreateNew,
}: LibraryViewProps) {
  const [activeTab, setActiveTab] = useState<"stories" | "sfx">(initialTab);
  const [showAddSoundForm, setShowAddSoundForm] = useState<boolean>(false);
  const [customSfxCount, setCustomSfxCount] = useState<number>(
    () => listCustomSfxEntries().length
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const refresh = () => setCustomSfxCount(listCustomSfxEntries().length);
    window.addEventListener(SFX_LIBRARY_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(SFX_LIBRARY_CHANGED_EVENT, refresh);
  }, []);

  const totalSoundCount =
    SFX_CATALOG.length +
    BREATH_PRESET_OPTIONS.length +
    OUTRO_MUSIC_OPTIONS.length +
    customSfxCount;

  const featuredStory =
    stories.find((s) => s.id === activeStoryId) || stories[0] || null;
  const featuredIndex = featuredStory
    ? Math.max(
        0,
        stories.findIndex((s) => s.id === featuredStory.id)
      )
    : 0;
  const otherStories = featuredStory
    ? stories.filter((s) => s.id !== featuredStory.id)
    : [];

  const getStoryCounts = (story: Story) => {
    const episodes = Array.isArray(story.episodes) ? story.episodes : [];
    const totalSegments = episodes.reduce(
      (sum, ep) => sum + (Array.isArray(ep.segments) ? ep.segments.length : 0),
      0
    );
    return { episodeCount: episodes.length, totalSegments };
  };

  return (
    <div className="mx-auto max-w-[1340px] px-5 pt-10 pb-16 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DCD4C6] pb-6">
        <div>
          <p className="text-xs text-[#78716C] tabular-nums">
            {activeTab === "stories"
              ? `Lưu trữ cục bộ trên trình duyệt · ${stories.length} tác phẩm`
              : `Kho âm thanh cục bộ · ${SFX_CATALOG.length} tiếng động · ${BREATH_PRESET_OPTIONS.length} âm nghỉ · ${OUTRO_MUSIC_OPTIONS.length} nhạc kết · ${customSfxCount} tự tải`}
          </p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-[#1C1917] sm:text-4xl">
            {activeTab === "stories" ? "Thư Viện Truyện" : "Thư Viện Âm Thanh"}
          </h1>

          {/* Segmented Library Tab Switch */}
          <div className="mt-4 inline-flex items-center gap-1 rounded-lg border border-[#DCD4C6] bg-[#EAE4D9]/80 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("stories")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === "stories"
                  ? "bg-[#FDFCF9] text-[#1C1917] shadow-xs"
                  : "text-[#57534E] hover:text-[#1C1917]"
              }`}
            >
              Truyện của tôi ({stories.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("sfx")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === "sfx"
                  ? "bg-[#FDFCF9] text-[#1C1917] shadow-xs"
                  : "text-[#57534E] hover:text-[#1C1917]"
              }`}
            >
              Thư viện âm thanh ({totalSoundCount})
            </button>
          </div>
        </div>

        {activeTab === "stories" ? (
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2 text-sm font-medium text-white shadow-[0_2px_10px_-3px_rgba(30,58,138,0.45)] transition-[background-color,transform] duration-150 hover:-translate-y-0.5 hover:bg-[#172E6E] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Nhập truyện mới
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowAddSoundForm((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2 text-sm font-medium text-white shadow-[0_2px_10px_-3px_rgba(30,58,138,0.45)] transition-[background-color,transform] duration-150 hover:-translate-y-0.5 hover:bg-[#172E6E] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Thêm âm thanh mới
          </button>
        )}
      </header>

      {activeTab === "sfx" ? (
        <div className="mt-8 primary-sheet rounded-2xl p-5 sm:p-8">
          <SoundLibraryTab
            showAddForm={showAddSoundForm}
            onOpenAddForm={() => setShowAddSoundForm(true)}
            onCloseAddForm={() => setShowAddSoundForm(false)}
          />
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {/* Tier 2 Primary Featured Story Card */}
          {featuredStory && (() => {
            const { episodeCount, totalSegments } = getStoryCounts(featuredStory);
            const canDelete = stories.length > 1;
            return (
              <section aria-label="Tác phẩm đang mở">
                <p className="mb-3 text-xs font-medium text-[#57534E]">
                  Tác phẩm đang mở · Ưu tiên tiếp tục đọc
                </p>
                <article className="primary-sheet group grid grid-cols-1 items-center gap-6 rounded-2xl p-5 sm:p-7 md:grid-cols-12 md:gap-8">
                  <div className="md:col-span-3 lg:col-span-3">
                    <button
                      type="button"
                      onClick={() => onSelectStory(featuredStory.id)}
                      className="block w-full max-w-[220px] text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E3A8A]"
                    >
                      <StoryCover story={featuredStory} index={featuredIndex} />
                    </button>
                  </div>

                  <div className="flex flex-col md:col-span-9 lg:col-span-9">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#78716C] tabular-nums">
                      <span className="font-semibold text-[#1E3A8A]">
                        Đang mở
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{episodeCount} tập</span>
                      <span aria-hidden="true">·</span>
                      <span>{featuredStory.characters.length} nhân vật</span>
                      <span aria-hidden="true">·</span>
                      <span>{totalSegments} đoạn</span>
                      <span aria-hidden="true">·</span>
                      <span>{PACE_LABELS[featuredStory.readingPace].label}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectStory(featuredStory.id)}
                      className="mt-2.5 text-left font-serif text-2xl font-semibold tracking-tight text-[#1C1917] transition-colors group-hover:text-[#1E3A8A] sm:text-3xl"
                    >
                      {featuredStory.title}
                    </button>

                    <p className="mt-1.5 font-serif text-sm italic text-[#57534E]">
                      {featuredStory.author} · Cập nhật{" "}
                      {formatDateVi(featuredStory.updatedAt)}
                    </p>

                    {featuredStory.summary && (
                      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#57534E] sm:text-[15px]">
                        {featuredStory.summary}
                      </p>
                    )}

                    <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#E6DFD3] pt-5">
                      <button
                        type="button"
                        onClick={() => onSelectStory(featuredStory.id)}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 py-2.5 text-sm font-medium text-white shadow-[0_2px_10px_-3px_rgba(30,58,138,0.45)] transition-[background-color,transform] duration-150 hover:-translate-y-0.5 hover:bg-[#172E6E] whitespace-nowrap shrink-0"
                      >
                        <span>Tiếp tục đọc ngay</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>

                      {canDelete &&
                        (confirmDeleteId === featuredStory.id ? (
                          <div className="flex items-center gap-2.5 text-xs">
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
                                onDeleteStory(featuredStory.id);
                                setConfirmDeleteId(null);
                              }}
                              className="font-medium text-[#991B1B] hover:underline"
                            >
                              Xác nhận xóa
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(featuredStory.id)}
                            aria-label={`Xóa truyện ${featuredStory.title}`}
                            className="inline-flex items-center gap-1 text-xs text-[#78716C] transition-colors hover:text-[#991B1B]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Xóa tác phẩm
                          </button>
                        ))}
                    </div>
                  </div>
                </article>
              </section>
            );
          })()}

          {/* Tier 1 Secondary Shelf for Remaining Stories */}
          {otherStories.length > 0 && (
            <section aria-label="Tủ truyện khác">
              <div className="mb-4 flex items-center justify-between border-b border-[#DCD4C6] pb-2.5">
                <h2 className="font-serif text-lg font-semibold text-[#1C1917]">
                  Tủ truyện khác
                </h2>
                <span className="text-xs text-[#78716C] tabular-nums">
                  {otherStories.length} tác phẩm lưu trữ
                </span>
              </div>

              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {otherStories.map((story, idx) => {
                  const canDelete = stories.length > 1;
                  const { episodeCount, totalSegments } = getStoryCounts(story);

                  return (
                    <article
                      key={story.id}
                      className="secondary-rail group flex flex-col rounded-2xl p-4 transition-[transform,background-color,border-color] duration-200 hover:-translate-y-0.5 hover:border-[#CBC1B0] hover:bg-[#F7F3EC]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectStory(story.id)}
                        className="text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E3A8A]"
                      >
                        <StoryCover story={story} index={idx + 1} compact />
                      </button>

                      <div className="mt-4 flex flex-1 flex-col">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#78716C] tabular-nums">
                          <span>{episodeCount} tập</span>
                          <span aria-hidden="true">·</span>
                          <span>{story.characters.length} vai</span>
                          <span aria-hidden="true">·</span>
                          <span>{totalSegments} đoạn</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectStory(story.id)}
                          className="mt-1.5 text-left font-serif text-lg font-semibold text-[#1C1917] transition-colors group-hover:text-[#1E3A8A]"
                        >
                          {story.title}
                        </button>

                        <p className="mt-1 font-serif text-xs italic text-[#57534E]">
                          {story.author} · {formatDateVi(story.updatedAt)}
                        </p>

                        {story.summary && (
                          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#57534E]">
                            {story.summary}
                          </p>
                        )}

                        <div className="mt-auto flex items-center justify-between border-t border-[#DCD4C6] pt-3">
                          <button
                            type="button"
                            onClick={() => onSelectStory(story.id)}
                            className="text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap"
                          >
                            Mở trang đọc
                          </button>

                          {canDelete &&
                            (confirmDeleteId === story.id ? (
                              <div className="flex items-center gap-2 text-xs">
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
                                    onDeleteStory(story.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="font-medium text-[#991B1B] hover:underline"
                                >
                                  Xác nhận xóa
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(story.id)}
                                aria-label={`Xóa truyện ${story.title}`}
                                className="inline-flex items-center gap-1 text-xs text-[#78716C] transition-colors hover:text-[#991B1B]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Xóa
                              </button>
                            ))}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
