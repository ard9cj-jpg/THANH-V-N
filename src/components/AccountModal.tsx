import { useEffect, useState } from "react";
import {
  Clock,
  Coins,
  Loader2,
  LogOut,
  Shield,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import {
  Timestamp,
  collection,
  getDocs,
  limit,
  query,
  where,
} from "firebase/firestore";
import { OperationType, db, handleFirestoreError } from "../firebase";
import { TIER_LABELS, useAuth } from "../contexts/AuthContext";

interface UsageLogEntry {
  id: string;
  action: string;
  cost: number;
  balanceAfter: number;
  detail: string;
  createdAt?: Timestamp | null;
}

const ACTION_LABELS: Record<string, string> = {
  analyze: "Phân tích truyện",
  tts: "Tạo giọng AI lẻ",
  tts_batch: "Tạo giọng gom nhân vật",
  suggest_sfx: "Gợi ý tiếng động",
  phonetic_dict: "Từ điển Anh–Việt",
  admin_adjust: "Quản trị điều chỉnh điểm",
};

function formatTimeVi(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== "function") return "Vừa xong";
  const d = ts.toDate();
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface AccountModalProps {
  onOpenAdmin?: () => void;
}

export function AccountModal({ onOpenAdmin }: AccountModalProps) {
  const {
    firebaseUser,
    profile,
    quotaSettings,
    isAdmin,
    isSigningIn,
    authError,
    showAccountModal,
    accountModalHint,
    closeAccountModal,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  const [logs, setLogs] = useState<UsageLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const uid = firebaseUser?.uid || null;

  useEffect(() => {
    if (!showAccountModal || !uid) {
      setLogs([]);
      return;
    }
    let cancelled = false;
    const loadLogs = async () => {
      setLoadingLogs(true);
      const path = `users/${uid}/usageLogs`;
      try {
        const q = query(
          collection(db, path),
          where("uid", "==", uid),
          limit(30)
        );
        const snap = await getDocs(q);
        if (cancelled) return;
        const rows: UsageLogEntry[] = snap.docs
          .map((docSnap) => {
            const d = docSnap.data() as Record<string, unknown>;
            return {
              id: docSnap.id,
              action: String(d.action || "tts"),
              cost: typeof d.cost === "number" ? d.cost : 0,
              balanceAfter:
                typeof d.balanceAfter === "number" ? d.balanceAfter : 0,
              detail: String(d.detail || ""),
              createdAt: (d.createdAt as Timestamp | null) || null,
            };
          })
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() ?? 0;
            const tb = b.createdAt?.toMillis?.() ?? 0;
            return tb - ta;
          })
          .slice(0, 15);
        setLogs(rows);
      } catch (err) {
        if (!cancelled) {
          // If composite index is still building or empty, keep modal usable without crashing
          const msg = err instanceof Error ? err.message : "";
          if (msg.includes("Missing or insufficient permissions")) {
            handleFirestoreError(err, OperationType.LIST, path);
          }
          setLogs([]);
        }
      } finally {
        if (!cancelled) setLoadingLogs(false);
      }
    };
    void loadLogs();
    return () => {
      cancelled = true;
    };
  }, [showAccountModal, uid]);

  if (!showAccountModal) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Tài khoản và ví điểm Thanh Văn"
      onClick={closeAccountModal}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-[#D8D1C5] bg-[#FBF9F5] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#E2DCD2] bg-[#F3EFE7]/80 px-5 py-4">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-[#1E3A8A]" />
            <h2 className="font-serif text-lg font-semibold text-[#1C1917]">
              {firebaseUser ? "Tài khoản & Ví điểm AI" : "Đăng nhập Thanh Văn"}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeAccountModal}
            aria-label="Đóng cửa sổ tài khoản"
            className="rounded-md p-1 text-[#57534E] transition-colors hover:bg-[#EAE4D9] hover:text-[#1C1917]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[78vh] overflow-y-auto p-5 space-y-5">
          {!firebaseUser ? (
            <>
              {accountModalHint && (
                <div className="rounded-lg border border-[#1E3A8A]/20 bg-[#1E3A8A]/[0.05] px-3.5 py-2.5 text-xs leading-relaxed text-[#1E3A8A]">
                  {accountModalHint}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-sm leading-relaxed text-[#1C1917]">
                  Đăng nhập nhanh bằng tài khoản Google để sử dụng giọng đọc AI biểu cảm,
                  phân tích chia thoại nhân vật và gợi ý tiếng động tự động.
                </p>
                <div className="rounded-lg border border-[#E2DCD2] bg-[#F3EFE7]/60 px-4 py-3 text-xs text-[#57534E] space-y-1.5">
                  <p className="flex items-center gap-2 text-[#1C1917] font-medium">
                    <Sparkles className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
                    <span>
                      Tài khoản mới tự động vào hạng Miễn phí và nhận ngay{" "}
                      <strong className="tabular-nums text-[#1E3A8A]">
                        {quotaSettings.freeStarterCredits} điểm AI
                      </strong>
                    </span>
                  </p>
                  <p>
                    Khi hết điểm, bạn vẫn có thể nghe truyện không giới hạn bằng{" "}
                    <strong className="text-[#1C1917]">Giọng trình duyệt miễn phí</strong>{" "}
                    hoặc liên hệ quản trị viên để nâng hạng Thành viên / VIP.
                  </p>
                </div>
              </div>

              {authError && (
                <p className="rounded-lg border border-[#991B1B]/25 bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                  {authError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeAccountModal}
                  className="rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-4 py-2 text-xs sm:text-sm font-medium text-[#57534E] hover:text-[#1C1917]"
                >
                  Để sau (Dùng giọng trình duyệt)
                </button>
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={async () => {
                    const ok = await signInWithGoogle();
                    if (ok && accountModalHint) {
                      closeAccountModal();
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs sm:text-sm font-medium text-white transition-colors hover:bg-[#172E6E] disabled:opacity-60 whitespace-nowrap"
                >
                  {isSigningIn ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserCheck className="h-4 w-4" />
                  )}
                  Đăng nhập bằng Google
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Profile Summary */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {profile?.photoURL && profile.photoURL.startsWith("https://") ? (
                    <img
                      src={profile.photoURL}
                      alt={profile.displayName}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 rounded-full border border-[#D8D1C5] object-cover shrink-0"
                    />
                  ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#D8D1C5] bg-[#F3EFE7] font-serif text-base font-semibold text-[#1E3A8A] shrink-0">
                      {(profile?.displayName || firebaseUser.email || "U")
                        .slice(0, 1)
                        .toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-serif text-base font-semibold text-[#1C1917] truncate">
                      {profile?.displayName || firebaseUser.displayName || "Thành viên"}
                    </p>
                    <p className="text-xs text-[#78716C] truncate">
                      {profile?.email || firebaseUser.email}
                    </p>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      <span className="font-medium text-[#1E3A8A]">
                        {isAdmin
                          ? "Quản trị viên"
                          : `Hạng ${TIER_LABELS[profile?.tier || "free"]}`}
                      </span>
                      <span className="mx-1.5 text-[#C7BFAF]">·</span>
                      <span
                        className={
                          profile?.status === "suspended"
                            ? "font-medium text-[#991B1B]"
                            : "text-[#57534E]"
                        }
                      >
                        {profile?.status === "suspended" ? "Đang tạm khóa AI" : "Đang hoạt động"}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Credit Wallet Balance */}
              <div className="rounded-lg border border-[#E2DCD2] bg-[#F3EFE7]/75 p-4 space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#78716C]">
                      Số dư ví điểm AI
                    </p>
                    <p className="mt-0.5 font-serif text-2xl font-semibold text-[#1C1917] tabular-nums">
                      {isAdmin ? "Không giới hạn" : `${profile?.credits ?? 0} điểm`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[#78716C]">Tổng đã dùng</p>
                    <p className="text-sm font-medium text-[#57534E] tabular-nums">
                      {profile?.totalUsed ?? 0} điểm
                    </p>
                  </div>
                </div>
                {!isAdmin && (
                  <p className="border-t border-[#E2DCD2] pt-2 text-xs text-[#57534E] leading-relaxed">
                    {quotaSettings.contactNote}
                  </p>
                )}
              </div>

              {/* Transparent Credit Cost Table */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                  Mức trừ điểm từng tính năng
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border border-[#E2DCD2] bg-white px-3.5 py-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#57534E]">Phân tích chia vai</span>
                    <span className="font-medium text-[#1C1917] tabular-nums">
                      {quotaSettings.costAnalyze} điểm / phần
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#57534E]">Tạo giọng gom nhân vật</span>
                    <span className="font-medium text-[#1C1917] tabular-nums">
                      {quotaSettings.costTtsBatch} điểm / lượt
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#57534E]">Tạo giọng AI lẻ / thử</span>
                    <span className="font-medium text-[#1C1917] tabular-nums">
                      {quotaSettings.costTts} điểm / lượt
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#57534E]">Gợi ý tiếng động AI</span>
                    <span className="font-medium text-[#1C1917] tabular-nums">
                      {quotaSettings.costSuggestSfx} điểm / tập
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#57534E]">Từ điển phiên âm Anh–Việt</span>
                    <span className="font-medium text-[#1C1917] tabular-nums">
                      {quotaSettings.costPhoneticDict} điểm / tập
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#57534E]">Giọng trình duyệt</span>
                    <span className="font-medium text-[#1E3A8A] tabular-nums">
                      0 điểm (Miễn phí)
                    </span>
                  </div>
                </div>
              </div>

              {/* Recent Usage History */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                    Lịch sử dùng AI gần đây
                  </h3>
                  {loadingLogs && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#78716C]" />
                  )}
                </div>

                <div className="max-h-44 overflow-y-auto divide-y divide-[#EDE8DF] rounded-lg border border-[#E2DCD2] bg-white">
                  {logs.length === 0 ? (
                    <p className="px-3.5 py-4 text-center text-xs text-[#78716C]">
                      {loadingLogs
                        ? "Đang tải lịch sử..."
                        : "Chưa có lượt sử dụng AI nào được ghi nhận."}
                    </p>
                  ) : (
                    logs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#1C1917] truncate">
                            {log.detail || ACTION_LABELS[log.action] || log.action}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#78716C]">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>{formatTimeVi(log.createdAt)}</span>
                          </p>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <p
                            className={`font-medium ${
                              log.cost < 0
                                ? "text-[#1E3A8A]"
                                : log.cost > 0
                                  ? "text-[#991B1B]"
                                  : "text-[#57534E]"
                            }`}
                          >
                            {log.cost < 0
                              ? `+${Math.abs(log.cost)} điểm`
                              : log.cost > 0
                                ? `-${log.cost} điểm`
                                : "0 điểm"}
                          </p>
                          <p className="text-[11px] text-[#78716C]">
                            Còn {log.balanceAfter}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DCD2] pt-3">
                {isAdmin && onOpenAdmin ? (
                  <button
                    type="button"
                    onClick={() => {
                      closeAccountModal();
                      onOpenAdmin();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#172E6E] whitespace-nowrap"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    Mở trang Quản trị
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3.5 py-2 text-xs font-medium text-[#57534E] hover:border-[#991B1B]/40 hover:text-[#991B1B] whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Đăng xuất
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
