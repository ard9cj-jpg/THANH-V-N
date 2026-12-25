import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Coins,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Shield,
  Unlock,
  Users,
} from "lucide-react";
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { OperationType, db, handleFirestoreError } from "../firebase";
import {
  QuotaSettings,
  TIER_LABELS,
  UserProfile,
  UserTier,
  useAuth,
} from "../contexts/AuthContext";

type FilterTab = "all" | UserTier | "suspended";
type AdminSubTab = "users" | "settings";

function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.trunc(val)));
}

export function AdminPanel() {
  const { isAdmin, firebaseUser, quotaSettings, refreshQuotaSettings } = useAuth();
  const [subTab, setSubTab] = useState<AdminSubTab>("users");
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [customCreditsDraft, setCustomCreditsDraft] = useState<Record<string, string>>({});
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<QuotaSettings>(quotaSettings);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setSettingsForm(quotaSettings);
  }, [quotaSettings]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin || !firebaseUser) return;
    setLoadingUsers(true);
    setErrorBanner(null);
    const path = "users";
    try {
      const q = query(
        collection(db, path),
        orderBy("createdAt", "desc"),
        limit(100)
      );
      const snap = await getDocs(q);
      const loaded: UserProfile[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          uid: String(raw.uid || d.id),
          email: String(raw.email || ""),
          displayName: String(raw.displayName || "Người dùng"),
          photoURL: String(raw.photoURL || ""),
          role: raw.role === "admin" ? "admin" : "user",
          tier:
            raw.tier === "vip"
              ? "vip"
              : raw.tier === "member"
                ? "member"
                : "free",
          status: raw.status === "suspended" ? "suspended" : "active",
          credits:
            typeof raw.credits === "number" && Number.isFinite(raw.credits)
              ? Math.max(0, Math.trunc(raw.credits))
              : 0,
          totalUsed:
            typeof raw.totalUsed === "number" && Number.isFinite(raw.totalUsed)
              ? Math.max(0, Math.trunc(raw.totalUsed))
              : 0,
          note: typeof raw.note === "string" ? raw.note : "",
          createdAt: (raw.createdAt as Timestamp | null) || null,
          updatedAt: (raw.updatedAt as Timestamp | null) || null,
        };
      });
      setUsers(loaded);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("Missing or insufficient permissions")) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
      setErrorBanner("Không thể tải danh sách tài khoản lúc này. Vui lòng thử lại.");
    } finally {
      setLoadingUsers(false);
    }
  }, [isAdmin, firebaseUser]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const showToast = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  const stats = useMemo(() => {
    let free = 0;
    let member = 0;
    let vip = 0;
    let suspended = 0;
    let totalUsedAll = 0;
    users.forEach((u) => {
      if (u.tier === "vip") vip += 1;
      else if (u.tier === "member") member += 1;
      else free += 1;
      if (u.status === "suspended") suspended += 1;
      totalUsedAll += u.totalUsed || 0;
    });
    return { total: users.length, free, member, vip, suspended, totalUsedAll };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = normalizeSearch(searchQuery);
    return users.filter((u) => {
      if (filterTab === "suspended" && u.status !== "suspended") return false;
      if (
        (filterTab === "free" || filterTab === "member" || filterTab === "vip") &&
        u.tier !== filterTab
      ) {
        return false;
      }
      if (!q) return true;
      return normalizeSearch(`${u.displayName} ${u.email} ${u.note}`).includes(q);
    });
  }, [users, filterTab, searchQuery]);

  const handleAdjustCredits = async (
    target: UserProfile,
    nextCreditsRaw: number,
    reason: string
  ) => {
    const nextCredits = clampInt(nextCreditsRaw, 0, 1000000);
    const delta = nextCredits - target.credits;
    if (delta === 0) return;

    setBusyUid(target.uid);
    setErrorBanner(null);
    const userPath = `users/${target.uid}`;
    try {
      const batch = writeBatch(db);
      const userRef = doc(db, "users", target.uid);
      batch.update(userRef, {
        credits: nextCredits,
        updatedAt: serverTimestamp(),
      });

      const logId = `adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const logRef = doc(db, "users", target.uid, "usageLogs", logId);
      batch.set(logRef, {
        id: logId,
        uid: target.uid,
        action: "admin_adjust",
        // Convention: positive cost = deducted, negative cost = credited/topped up
        cost: -delta,
        balanceAfter: nextCredits,
        detail: reason.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === target.uid ? { ...u, credits: nextCredits } : u
        )
      );
      setCustomCreditsDraft((prev) => ({ ...prev, [target.uid]: "" }));
      showToast(
        delta > 0
          ? `Đã nạp +${delta} điểm cho ${target.displayName} (số dư mới: ${nextCredits} điểm).`
          : `Đã điều chỉnh số dư của ${target.displayName} thành ${nextCredits} điểm.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    } finally {
      setBusyUid(null);
    }
  };

  const handleChangeTier = async (target: UserProfile, nextTier: UserTier) => {
    if (nextTier === target.tier) return;
    setBusyUid(target.uid);
    setErrorBanner(null);
    const userPath = `users/${target.uid}`;
    try {
      await updateDoc(doc(db, "users", target.uid), {
        tier: nextTier,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, tier: nextTier } : u))
      );
      showToast(
        `Đã chuyển ${target.displayName} sang hạng ${TIER_LABELS[nextTier]}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleSuspend = async (target: UserProfile) => {
    if (target.role === "admin") return;
    const nextStatus = target.status === "suspended" ? "active" : "suspended";
    setBusyUid(target.uid);
    setErrorBanner(null);
    const userPath = `users/${target.uid}`;
    try {
      await updateDoc(doc(db, "users", target.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === target.uid ? { ...u, status: nextStatus } : u
        )
      );
      showToast(
        nextStatus === "suspended"
          ? `Đã tạm khóa quyền AI của ${target.displayName}.`
          : `Đã mở khóa quyền AI cho ${target.displayName}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    } finally {
      setBusyUid(null);
    }
  };

  const handleSaveNote = async (target: UserProfile) => {
    const cleanNote = (noteDraft[target.uid] ?? target.note).trim().slice(0, 300);
    setBusyUid(target.uid);
    setErrorBanner(null);
    const userPath = `users/${target.uid}`;
    try {
      await updateDoc(doc(db, "users", target.uid), {
        note: cleanNote,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, note: cleanNote } : u))
      );
      showToast(`Đã lưu ghi chú cho ${target.displayName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    } finally {
      setBusyUid(null);
    }
  };

  const handleSaveQuotaSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setErrorBanner(null);
    const path = "settings/quota";
    try {
      const payload = {
        id: "quota" as const,
        freeStarterCredits: clampInt(settingsForm.freeStarterCredits, 0, 10000),
        memberDefaultCredits: clampInt(settingsForm.memberDefaultCredits, 0, 100000),
        vipDefaultCredits: clampInt(settingsForm.vipDefaultCredits, 0, 1000000),
        costAnalyze: clampInt(settingsForm.costAnalyze, 0, 100),
        costTts: clampInt(settingsForm.costTts, 0, 100),
        costTtsBatch: clampInt(settingsForm.costTtsBatch, 0, 100),
        costSuggestSfx: clampInt(settingsForm.costSuggestSfx, 0, 100),
        costPhoneticDict: clampInt(settingsForm.costPhoneticDict, 0, 100),
        contactNote: settingsForm.contactNote.trim().slice(0, 240),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, "settings", "quota"), payload);
      await refreshQuotaSettings();
      showToast("Đã cập nhật bảng cấu hình hạng và mức trừ điểm AI.");
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setSavingSettings(false);
    }
  };

  const getTierDefaultCredits = (tier: UserTier): number => {
    if (tier === "vip") return quotaSettings.vipDefaultCredits;
    if (tier === "member") return quotaSettings.memberDefaultCredits;
    return quotaSettings.freeStarterCredits;
  };

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-16 text-center">
        <p className="font-serif text-xl text-[#1C1917]">
          Khu vực dành riêng cho quản trị viên
        </p>
        <p className="mt-2 text-sm text-[#57534E]">
          Vui lòng đăng nhập bằng tài khoản chủ ứng dụng để truy cập bảng quản trị tài khoản và ví điểm.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1160px] px-5 py-8 pb-24 sm:px-8 space-y-6">
      {/* Page Title & Archival Ledger Summary */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2DCD2] pb-5">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-[#1E3A8A]">
            <Shield className="h-3.5 w-3.5" />
            Quản trị hệ thống Thanh Văn
          </p>
          <h1 className="mt-1 font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917]">
            Tài khoản, Cấp bậc & Ví điểm AI
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-[#57534E] tabular-nums">
            <span>
              <strong className="text-[#1C1917]">{stats.total}</strong> tài khoản
            </span>
            <span className="text-[#C7BFAF]">·</span>
            <span>Miễn phí {stats.free}</span>
            <span className="text-[#C7BFAF]">·</span>
            <span>Thành viên {stats.member}</span>
            <span className="text-[#C7BFAF]">·</span>
            <span>VIP {stats.vip}</span>
            {stats.suspended > 0 && (
              <>
                <span className="text-[#C7BFAF]">·</span>
                <span className="text-[#991B1B]">Đang khóa {stats.suspended}</span>
              </>
            )}
            <span className="text-[#C7BFAF]">·</span>
            <span>
              Tổng AI đã dùng: <strong className="text-[#1C1917]">{stats.totalUsedAll}</strong> điểm
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab("users")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              subTab === "users"
                ? "bg-[#1E3A8A] text-white"
                : "border border-[#D8D1C5] bg-[#FBF9F5] text-[#57534E] hover:text-[#1C1917]"
            }`}
          >
            <Users className="h-4 w-4" />
            Danh sách tài khoản
          </button>
          <button
            type="button"
            onClick={() => setSubTab("settings")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              subTab === "settings"
                ? "bg-[#1E3A8A] text-white"
                : "border border-[#D8D1C5] bg-[#FBF9F5] text-[#57534E] hover:text-[#1C1917]"
            }`}
          >
            <Settings2 className="h-4 w-4" />
            Cấu hình bảng điểm
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-[#1E3A8A]/25 bg-[#1E3A8A]/[0.06] px-4 py-2.5 text-xs sm:text-sm text-[#1E3A8A]"
        >
          <Check className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="rounded-lg border border-[#991B1B]/25 bg-[#FEF2F2] px-4 py-2.5 text-xs sm:text-sm text-[#991B1B]"
        >
          {errorBanner}
        </div>
      )}

      {subTab === "users" ? (
        <section className="space-y-4">
          {/* Search + Filter Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên, email hoặc ghi chú..."
                className="w-full rounded-lg border border-[#D8D1C5] bg-white py-2 pl-9 pr-3 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: `Tất cả (${stats.total})` },
                  { id: "free", label: `Miễn phí (${stats.free})` },
                  { id: "member", label: `Thành viên (${stats.member})` },
                  { id: "vip", label: `VIP (${stats.vip})` },
                  { id: "suspended", label: `Đang khóa (${stats.suspended})` },
                ] as Array<{ id: FilterTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                    filterTab === tab.id
                      ? "bg-[#1C1917] text-white"
                      : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => void loadUsers()}
                disabled={loadingUsers}
                className="inline-flex items-center gap-1 rounded-md border border-[#D8D1C5] bg-[#FBF9F5] px-2.5 py-1.5 text-xs font-medium text-[#57534E] hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingUsers ? "animate-spin" : ""}`}
                />
                Làm mới
              </button>
            </div>
          </div>

          {/* Account Ledger List */}
          <div className="divide-y divide-[#E2DCD2] rounded-xl border border-[#E2DCD2] bg-white">
            {loadingUsers ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#78716C]">
                <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                Đang tải danh sách tài khoản...
              </div>
            ) : filteredUsers.length === 0 ? (
              <p className="py-12 text-center text-sm text-[#78716C]">
                Không tìm thấy tài khoản nào phù hợp với bộ lọc hiện tại.
              </p>
            ) : (
              filteredUsers.map((u) => {
                const isBusy = busyUid === u.uid;
                const isExpanded = expandedUid === u.uid;
                const tierStd = getTierDefaultCredits(u.tier);

                return (
                  <div key={u.uid} className="p-4 sm:px-5 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                      {/* Identity */}
                      <div className="flex items-center gap-3 min-w-0">
                        {u.photoURL && u.photoURL.startsWith("https://") ? (
                          <img
                            src={u.photoURL}
                            alt={u.displayName}
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 rounded-full border border-[#D8D1C5] object-cover shrink-0"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D8D1C5] bg-[#F3EFE7] font-serif text-sm font-semibold text-[#1E3A8A] shrink-0">
                            {u.displayName.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-sm text-[#1C1917] truncate">
                              {u.displayName}
                            </p>
                            {u.role === "admin" && (
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#1E3A8A] whitespace-nowrap">
                                · Admin
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#78716C] truncate">{u.email}</p>
                          <p className="mt-0.5 text-xs text-[#57534E] tabular-nums">
                            <span>Hạng {TIER_LABELS[u.tier]}</span>
                            <span className="mx-1.5 text-[#C7BFAF]">·</span>
                            <span>Đã dùng {u.totalUsed} điểm</span>
                            {u.status === "suspended" && (
                              <>
                                <span className="mx-1.5 text-[#C7BFAF]">·</span>
                                <span className="font-medium text-[#991B1B]">
                                  Đang khóa AI
                                </span>
                              </>
                            )}
                            {u.note && (
                              <>
                                <span className="mx-1.5 text-[#C7BFAF]">·</span>
                                <span className="italic text-[#78716C]">{u.note}</span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Controls: Balance + Quick Top-ups + Tier + Lock */}
                      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                        <div className="min-w-[92px] text-left lg:text-right tabular-nums">
                          <p className="text-[11px] text-[#78716C]">Số dư</p>
                          <p className="text-sm font-semibold text-[#1C1917]">
                            {u.role === "admin" ? "Không giới hạn" : `${u.credits} điểm`}
                          </p>
                        </div>

                        {u.role !== "admin" && (
                          <div className="flex items-center gap-1">
                            {[30, 100, 500].map((amt) => (
                              <button
                                key={amt}
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleAdjustCredits(
                                    u,
                                    u.credits + amt,
                                    `Quản trị viên nạp thêm +${amt} điểm`
                                  )
                                }
                                className="rounded-md border border-[#D8D1C5] bg-[#FBF9F5] px-2 py-1 text-xs font-medium text-[#1E3A8A] transition-colors hover:border-[#1E3A8A] hover:bg-[#1E3A8A]/[0.05] disabled:opacity-50 tabular-nums whitespace-nowrap"
                              >
                                +{amt}
                              </button>
                            ))}
                          </div>
                        )}

                        <select
                          aria-label={`Chọn hạng cho ${u.displayName}`}
                          value={u.tier}
                          disabled={isBusy || u.role === "admin"}
                          onChange={(e) =>
                            void handleChangeTier(u, e.target.value as UserTier)
                          }
                          className="rounded-md border border-[#D8D1C5] bg-[#FBF9F5] px-2.5 py-1.5 text-xs font-medium text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none disabled:opacity-50"
                        >
                          <option value="free">Miễn phí</option>
                          <option value="member">Thành viên</option>
                          <option value="vip">VIP</option>
                        </select>

                        {u.role !== "admin" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleSuspend(u)}
                            title={
                              u.status === "suspended"
                                ? "Mở khóa quyền AI"
                                : "Tạm khóa quyền AI"
                            }
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                              u.status === "suspended"
                                ? "border-[#1E3A8A]/35 bg-[#1E3A8A]/[0.06] text-[#1E3A8A] hover:border-[#1E3A8A]"
                                : "border-[#D8D1C5] bg-[#FBF9F5] text-[#57534E] hover:border-[#991B1B]/40 hover:text-[#991B1B]"
                            }`}
                          >
                            {u.status === "suspended" ? (
                              <>
                                <Unlock className="h-3.5 w-3.5" />
                                Mở khóa
                              </>
                            ) : (
                              <>
                                <Lock className="h-3.5 w-3.5" />
                                Khóa AI
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setExpandedUid(isExpanded ? null : u.uid);
                            setNoteDraft((prev) => ({
                              ...prev,
                              [u.uid]: prev[u.uid] ?? u.note,
                            }));
                          }}
                          className="rounded-md px-2 py-1.5 text-xs font-medium text-[#57534E] hover:bg-[#F3EFE7] hover:text-[#1C1917] whitespace-nowrap"
                        >
                          {isExpanded ? "Thu gọn" : "Tùy chỉnh"}
                        </button>
                      </div>
                    </div>

                    {/* Expanded Fine-Tuning Row (Custom Balance + Tier Standard Top-Up + Admin Note) */}
                    {isExpanded && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-lg border border-[#E2DCD2] bg-[#FBF9F5] p-3.5">
                        {u.role !== "admin" && (
                          <div className="space-y-2">
                            <label className="block text-xs font-medium text-[#1C1917]">
                              Đặt lại số dư tùy chỉnh hoặc cấp đúng mức chuẩn hạng
                            </label>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                max={1000000}
                                value={customCreditsDraft[u.uid] ?? ""}
                                onChange={(e) =>
                                  setCustomCreditsDraft((prev) => ({
                                    ...prev,
                                    [u.uid]: e.target.value,
                                  }))
                                }
                                placeholder={`Hiện tại: ${u.credits}`}
                                className="w-36 rounded-md border border-[#D8D1C5] bg-white px-2.5 py-1.5 text-xs text-[#1C1917] tabular-nums focus:border-[#1E3A8A] focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={
                                  isBusy ||
                                  !customCreditsDraft[u.uid] ||
                                  Number.isNaN(Number(customCreditsDraft[u.uid]))
                                }
                                onClick={() =>
                                  void handleAdjustCredits(
                                    u,
                                    Number(customCreditsDraft[u.uid]),
                                    `Quản trị viên đặt số dư mới: ${Number(customCreditsDraft[u.uid])} điểm`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#172E6E] disabled:opacity-50 whitespace-nowrap"
                              >
                                <Coins className="h-3.5 w-3.5" />
                                Đặt số dư
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleAdjustCredits(
                                    u,
                                    u.credits + tierStd,
                                    `Nạp gói chuẩn hạng ${TIER_LABELS[u.tier]} (+${tierStd} điểm)`
                                  )
                                }
                                className="rounded-md border border-[#D8D1C5] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 tabular-nums whitespace-nowrap"
                              >
                                +Nạp gói {TIER_LABELS[u.tier]} ({tierStd})
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="space-y-2">
                          <label className="block text-xs font-medium text-[#1C1917]">
                            Ghi chú quản trị (chỉ Admin thấy)
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              maxLength={300}
                              value={noteDraft[u.uid] ?? u.note}
                              onChange={(e) =>
                                setNoteDraft((prev) => ({
                                  ...prev,
                                  [u.uid]: e.target.value,
                                }))
                              }
                              placeholder="Ví dụ: Bạn thân, đã chuyển khoản gói VIP tháng 12..."
                              className="flex-1 rounded-md border border-[#D8D1C5] bg-white px-2.5 py-1.5 text-xs text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveNote(u)}
                              className="rounded-md border border-[#D8D1C5] bg-white px-3 py-1.5 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                            >
                              Lưu ghi chú
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      ) : (
        /* Global Quota Settings Form */
        <form
          onSubmit={handleSaveQuotaSettings}
          className="rounded-xl border border-[#E2DCD2] bg-white p-5 sm:p-6 space-y-6"
        >
          <div className="space-y-1">
            <h2 className="font-serif text-lg font-semibold text-[#1C1917]">
              Định mức điểm theo hạng tài khoản
            </h2>
            <p className="text-xs text-[#78716C]">
              Người mới đăng nhập tự động nhận mức điểm của hạng Miễn phí. Hạng Thành viên và VIP
              dùng làm mốc nạp nhanh khi bạn nâng hạng.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1.5">
              <span className="block text-xs font-medium text-[#1C1917]">
                Miễn phí (tặng khi đăng ký)
              </span>
              <input
                type="number"
                min={0}
                max={10000}
                value={settingsForm.freeStarterCredits}
                onChange={(e) =>
                  setSettingsForm((s) => ({
                    ...s,
                    freeStarterCredits: Number(e.target.value),
                  }))
                }
                className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] tabular-nums focus:border-[#1E3A8A] focus:outline-none"
              />
            </label>
            <label className="space-y-1.5">
              <span className="block text-xs font-medium text-[#1C1917]">
                Thành viên (gói chuẩn)
              </span>
              <input
                type="number"
                min={0}
                max={100000}
                value={settingsForm.memberDefaultCredits}
                onChange={(e) =>
                  setSettingsForm((s) => ({
                    ...s,
                    memberDefaultCredits: Number(e.target.value),
                  }))
                }
                className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] tabular-nums focus:border-[#1E3A8A] focus:outline-none"
              />
            </label>
            <label className="space-y-1.5">
              <span className="block text-xs font-medium text-[#1C1917]">
                VIP (gói chuẩn)
              </span>
              <input
                type="number"
                min={0}
                max={1000000}
                value={settingsForm.vipDefaultCredits}
                onChange={(e) =>
                  setSettingsForm((s) => ({
                    ...s,
                    vipDefaultCredits: Number(e.target.value),
                  }))
                }
                className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] tabular-nums focus:border-[#1E3A8A] focus:outline-none"
              />
            </label>
          </div>

          <div className="border-t border-[#E2DCD2] pt-5 space-y-4">
            <div className="space-y-1">
              <h2 className="font-serif text-lg font-semibold text-[#1C1917]">
                Mức trừ điểm mỗi tác vụ AI
              </h2>
              <p className="text-xs text-[#78716C]">
                Điểm chỉ bị trừ khi máy chủ gọi Gemini thành công (đặt 0 nếu muốn miễn phí tính năng đó).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {(
                [
                  { key: "costAnalyze", label: "Phân tích chia thoại & nhân vật" },
                  { key: "costTtsBatch", label: "Tạo giọng AI gom theo nhân vật" },
                  { key: "costTts", label: "Tạo giọng AI đơn lẻ / nghe thử" },
                  { key: "costSuggestSfx", label: "AI gợi ý hiệu ứng tiếng động" },
                  { key: "costPhoneticDict", label: "AI tạo từ điển phiên âm Anh–Việt" },
                ] as Array<{ key: keyof QuotaSettings; label: string }>
              ).map(({ key, label }) => (
                <label key={key} className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#1C1917]">
                    {label}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Number(settingsForm[key])}
                    onChange={(e) =>
                      setSettingsForm((s) => ({
                        ...s,
                        [key]: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] tabular-nums focus:border-[#1E3A8A] focus:outline-none"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="border-t border-[#E2DCD2] pt-5 space-y-2">
            <label className="block text-xs font-medium text-[#1C1917]">
              Lời nhắn hướng dẫn nạp điểm hiển thị trong Ví điểm của người dùng
            </label>
            <input
              type="text"
              maxLength={240}
              value={settingsForm.contactNote}
              onChange={(e) =>
                setSettingsForm((s) => ({ ...s, contactNote: e.target.value }))
              }
              className="w-full rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
            />
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#172E6E] disabled:opacity-60 whitespace-nowrap"
            >
              {savingSettings ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Lưu cấu hình bảng điểm
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
