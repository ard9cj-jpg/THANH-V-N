import { useEffect, useState } from "react";
import { BookOpen, Coins, LogIn, Plus, Shield } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

export type AppView = "reader" | "create" | "library" | "admin";

interface TopBarProps {
  activeView: AppView;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onNavigate: (view: AppView) => void;
  onCreateNew: () => void;
}

export function TopBar({
  activeView,
  focusMode = false,
  onToggleFocusMode,
  onNavigate,
  onCreateNew,
}: TopBarProps) {
  const { authReady, firebaseUser, profile, isAdmin, openAccountModal } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;
    const updateScroll = () => {
      rafId = 0;
      const y = window.scrollY || 0;
      setScrolled(y > 8);
      if (activeView === "reader") {
        const docHeight =
          document.documentElement.scrollHeight - window.innerHeight;
        const pct = docHeight > 40 ? Math.min(1, Math.max(0, y / docHeight)) : 0;
        setScrollProgress(pct);
      } else {
        setScrollProgress(0);
      }
    };

    const handleScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateScroll);
      }
    };

    updateScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeView]);

  const navItems: Array<{ id: AppView; label: string }> = [
    { id: "reader", label: "Trang đọc" },
    { id: "create", label: "Nhập truyện" },
    { id: "library", label: "Thư viện" },
    ...(isAdmin ? [{ id: "admin" as AppView, label: "Quản trị" }] : []),
  ];

  return (
    <header
      className={`sticky top-0 z-30 isolate overflow-hidden border-b glass-paper transition-[border-color,box-shadow] duration-200 ${
        scrolled
          ? "border-[#D5CCB9] shadow-[0_10px_28px_-16px_rgba(28,25,23,0.18)]"
          : "border-[#DDD5C7]"
      }`}
    >
      {/* Slow-drifting ambient blurred light wash (Deep Lapis + Warm Amber) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div
          className="animate-header-orb-lapis absolute -top-14 left-[8%] h-40 w-[26rem] rounded-full blur-2xl"
          style={{
            background:
              "radial-gradient(circle, rgba(30, 58, 138, 0.16) 0%, rgba(30, 58, 138, 0.05) 55%, transparent 78%)",
          }}
        />
        <div
          className="animate-header-orb-amber absolute -bottom-16 right-[10%] h-44 w-[28rem] rounded-full blur-2xl"
          style={{
            background:
              "radial-gradient(circle, rgba(217, 119, 6, 0.15) 0%, rgba(217, 119, 6, 0.04) 55%, transparent 78%)",
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#1E3A8A]/12 to-transparent" />
      </div>

      <div className="relative mx-auto flex h-16 max-w-[1340px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-8">
        {/* Zone 1: Minimal Acoustic Book Monogram + Single-line Editorial Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate("reader")}
          className="group inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E3A8A]"
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D8D1C5] bg-[#FDFCF9]/90 text-[#1E3A8A] shadow-xs transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:border-[#1E3A8A]/40"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-4 w-4"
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
          <span className="font-serif text-xl font-semibold tracking-tight text-[#1C1917] transition-colors group-hover:text-[#1E3A8A]">
            Thanh Văn
          </span>
        </button>

        {/* Zone 2: Clean single-line navigation links with refined animated underline */}
        <nav
          aria-label="Điều hướng chính"
          className="flex items-center gap-4 overflow-x-auto sm:gap-7"
        >
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`group relative inline-flex items-center gap-1.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E3A8A] ${
                  isActive
                    ? "text-[#1E3A8A]"
                    : "text-[#57534E] hover:text-[#1C1917]"
                }`}
              >
                {item.id === "admin" && <Shield className="h-3.5 w-3.5" />}
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 -bottom-[17px] h-[2px] origin-center rounded-full bg-[#1E3A8A] transition-transform duration-200 ${
                    isActive
                      ? "scale-x-100 opacity-100"
                      : "scale-x-0 opacity-0 group-hover:scale-x-50 group-hover:opacity-40"
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Focus Reading + Account / Wallet + Primary CTA */}
        <div className="flex items-center gap-2 shrink-0 sm:gap-2.5">
          {activeView === "reader" && onToggleFocusMode && (
            <button
              type="button"
              onClick={onToggleFocusMode}
              aria-pressed={focusMode}
              title={
                focusMode
                  ? "Hiện lại ảnh bìa và thanh điều khiển đầy đủ"
                  : "Thu gọn phần đầu trang để tập trung đọc kịch bản"
              }
              className={`hidden md:inline-flex chip-spring items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                focusMode
                  ? "liquid-glass-btn border border-[#1E3A8A]/30 text-[#1E3A8A]"
                  : "text-[#57534E] hover:bg-white/60 hover:text-[#1C1917]"
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>{focusMode ? "Thoát tập trung" : "Đọc tập trung"}</span>
            </button>
          )}

          {authReady &&
            (firebaseUser ? (
              <button
                type="button"
                onClick={() => openAccountModal()}
                title="Mở tài khoản và ví điểm AI"
                className="liquid-glass-btn chip-spring inline-flex items-center gap-1.5 rounded-xl border border-[#D8D1C5]/80 px-2.5 py-1.5 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A]/50 hover:text-[#1E3A8A] whitespace-nowrap shrink-0 tabular-nums sm:px-3"
              >
                <Coins className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                <span>
                  {isAdmin ? "Admin" : `${profile?.credits ?? 0} điểm`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAccountModal()}
                className="liquid-glass-btn chip-spring inline-flex items-center gap-1.5 rounded-xl border border-[#D8D1C5]/80 px-2.5 py-1.5 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A]/50 hover:text-[#1E3A8A] whitespace-nowrap shrink-0 sm:px-3"
              >
                <LogIn className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                <span>Đăng nhập</span>
              </button>
            ))}

          <button
            type="button"
            onClick={onCreateNew}
            className="liquid-glass-btn btn-sheen tactile-press inline-flex items-center gap-1.5 rounded-xl border border-[#D8D1C5]/85 px-3 py-1.5 text-xs font-medium text-[#1C1917] hover:-translate-y-0.5 hover:border-[#1E3A8A]/50 hover:text-[#1E3A8A] whitespace-nowrap shrink-0 sm:px-3.5 sm:py-1.5 sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A8A]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Truyện mới</span>
          </button>
        </div>
      </div>

      {/* Subtle compositor-only reading scroll progress hairline on Reader view */}
      {activeView === "reader" && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-transparent"
        >
          <div
            className="h-full w-full origin-left bg-[#1E3A8A]/70 transition-transform duration-100 ease-out"
            style={{ transform: `scaleX(${scrollProgress})` }}
          />
        </div>
      )}
    </header>
  );
}
