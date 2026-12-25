import { ArrowUp, BookOpen, Headphones, Music, Plus } from "lucide-react";
import { AppView } from "./TopBar";

interface SiteFooterProps {
  activeView: AppView;
  storyCount: number;
  onNavigate: (view: AppView) => void;
  onOpenSoundLibrary: () => void;
}

export function SiteFooter({
  activeView,
  storyCount,
  onNavigate,
  onOpenSoundLibrary,
}: SiteFooterProps) {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer
      className={`border-t border-[#DCD4C6] bg-[#EAE4D9]/80 ${
        activeView === "reader" ? "pb-24 sm:pb-28" : "pb-10"
      }`}
    >
      <div className="mx-auto max-w-[1340px] px-5 pt-10 sm:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12 md:gap-10">
          {/* Column 1: Editorial Brand Statement */}
          <div className="md:col-span-5">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 items-center justify-center rounded-md border border-[#D8D1C5] bg-[#FBF9F5] text-[#1E3A8A]"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  className="h-3.5 w-3.5"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 12v3" />
                  <path d="M8 7v10" />
                  <path d="M12 4v16" />
                  <path d="M16 8v8" />
                  <path d="M20 11v2" />
                </svg>
              </span>
              <span className="font-serif text-lg font-semibold tracking-tight text-[#1C1917]">
                Thanh Văn
              </span>
            </div>
            <p className="mt-3 max-w-md text-xs leading-relaxed text-[#57534E] sm:text-sm">
              Phòng thu truyện nói đa vai tiếng Việt — phân tách lời thoại, giữ
              trọn sắc thái vùng miền và hòa âm tiếng động, nhịp thở cùng nhạc
              kết chương tự nhiên như sách nói phòng thu.
            </p>
            <p className="mt-4 text-xs text-[#78716C] tabular-nums">
              © 2026 Thanh Văn · {storyCount} tác phẩm trong tủ sách hiện tại
            </p>
          </div>

          {/* Column 2: Quick Working Navigation */}
          <div className="md:col-span-3">
            <h2 className="font-serif text-sm font-semibold text-[#1C1917]">
              Không gian làm việc
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-[#57534E] sm:text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("reader")}
                  className="inline-flex items-center gap-2 transition-colors hover:text-[#1E3A8A]"
                >
                  <BookOpen className="h-3.5 w-3.5 text-[#78716C]" />
                  <span>Trang đọc kịch bản</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("create")}
                  className="inline-flex items-center gap-2 transition-colors hover:text-[#1E3A8A]"
                >
                  <Plus className="h-3.5 w-3.5 text-[#78716C]" />
                  <span>Nhập truyện & phân vai mới</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("library")}
                  className="inline-flex items-center gap-2 transition-colors hover:text-[#1E3A8A]"
                >
                  <Headphones className="h-3.5 w-3.5 text-[#78716C]" />
                  <span>Thư viện truyện đã lưu</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenSoundLibrary}
                  className="inline-flex items-center gap-2 transition-colors hover:text-[#1E3A8A]"
                >
                  <Music className="h-3.5 w-3.5 text-[#78716C]" />
                  <span>Kho hiệu ứng & nhạc kết</span>
                </button>
              </li>
            </ul>
          </div>

          {/* Column 3: Studio Capabilities & Back to Top */}
          <div className="md:col-span-4">
            <h2 className="font-serif text-sm font-semibold text-[#1C1917]">
              Tối ưu phòng thu
            </h2>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#57534E]">
              <li>
                <span className="font-medium text-[#1C1917]">
                  Giọng AI đa tầng:
                </span>{" "}
                Gemini 3.8 TTS cho vai chính · 3.1 & 2.5 TTS tiết kiệm cho vai
                phụ ít thoại.
              </li>
              <li>
                <span className="font-medium text-[#1C1917]">
                  Âm thanh chân thực:
                </span>{" "}
                56 tiếng động nền, 4 âm nghỉ tự nhiên và 6 bản nhạc kết chương.
              </li>
              <li>
                <span className="font-medium text-[#1C1917]">Phím tắt:</span>{" "}
                Nhấn{" "}
                <kbd className="rounded border border-[#D8D1C5] bg-[#FBF9F5] px-1.5 py-0.5 font-mono text-[10px] text-[#1C1917]">
                  Space
                </kbd>{" "}
                để phát hoặc tạm dừng nhanh khi đang đọc.
              </li>
            </ul>

            <div className="mt-5">
              <button
                type="button"
                onClick={scrollToTop}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-1.5 text-xs font-medium text-[#1C1917] transition-[border-color,color,transform] duration-150 hover:-translate-y-0.5 hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                <span>Lên đầu trang</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
