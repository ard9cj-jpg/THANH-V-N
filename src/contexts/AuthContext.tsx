import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import {
  Timestamp,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import {
  OWNER_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from "../firebase";

export type UserTier = "free" | "member" | "vip";
export type UserRole = "user" | "admin";
export type UserStatus = "active" | "suspended";

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  tier: UserTier;
  status: UserStatus;
  credits: number;
  totalUsed: number;
  note: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface QuotaSettings {
  id: "quota";
  freeStarterCredits: number;
  memberDefaultCredits: number;
  vipDefaultCredits: number;
  costAnalyze: number;
  costTts: number;
  costTtsBatch: number;
  costSuggestSfx: number;
  costPhoneticDict: number;
  contactNote: string;
}

export const DEFAULT_QUOTA_SETTINGS: QuotaSettings = {
  id: "quota",
  freeStarterCredits: 30,
  memberDefaultCredits: 200,
  vipDefaultCredits: 1000,
  costAnalyze: 2,
  costTts: 1,
  costTtsBatch: 2,
  costSuggestSfx: 1,
  costPhoneticDict: 1,
  contactNote:
    "Liên hệ quản trị viên để nâng hạng Thành viên / VIP hoặc nạp thêm điểm AI.",
};

export const TIER_LABELS: Record<UserTier, string> = {
  free: "Miễn phí",
  member: "Thành viên",
  vip: "VIP",
};

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  quotaSettings: QuotaSettings;
  isAdmin: boolean;
  isSigningIn: boolean;
  authError: string | null;
  clearAuthError: () => void;
  showAccountModal: boolean;
  accountModalHint: string | null;
  openAccountModal: (hint?: string | null) => void;
  closeAccountModal: () => void;
  signInWithGoogle: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
  refreshQuotaSettings: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeQuotaSettings(data: Record<string, unknown> | undefined): QuotaSettings {
  if (!data) return DEFAULT_QUOTA_SETTINGS;
  const num = (k: keyof QuotaSettings, fallback: number) => {
    const v = data[k];
    return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : fallback;
  };
  return {
    id: "quota",
    freeStarterCredits: num("freeStarterCredits", DEFAULT_QUOTA_SETTINGS.freeStarterCredits),
    memberDefaultCredits: num("memberDefaultCredits", DEFAULT_QUOTA_SETTINGS.memberDefaultCredits),
    vipDefaultCredits: num("vipDefaultCredits", DEFAULT_QUOTA_SETTINGS.vipDefaultCredits),
    costAnalyze: num("costAnalyze", DEFAULT_QUOTA_SETTINGS.costAnalyze),
    costTts: num("costTts", DEFAULT_QUOTA_SETTINGS.costTts),
    costTtsBatch: num("costTtsBatch", DEFAULT_QUOTA_SETTINGS.costTtsBatch),
    costSuggestSfx: num("costSuggestSfx", DEFAULT_QUOTA_SETTINGS.costSuggestSfx),
    costPhoneticDict: num("costPhoneticDict", DEFAULT_QUOTA_SETTINGS.costPhoneticDict),
    contactNote:
      typeof data.contactNote === "string" && data.contactNote.trim().length > 0
        ? data.contactNote.trim().slice(0, 240)
        : DEFAULT_QUOTA_SETTINGS.contactNote,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [quotaSettings, setQuotaSettings] = useState<QuotaSettings>(
    DEFAULT_QUOTA_SETTINGS
  );
  const [isExplicitAdminDoc, setIsExplicitAdminDoc] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accountModalHint, setAccountModalHint] = useState<string | null>(null);

  const isBootstrappedOwner = Boolean(
    firebaseUser?.emailVerified &&
      firebaseUser.email?.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase()
  );

  const isAdmin = isBootstrappedOwner || isExplicitAdminDoc || profile?.role === "admin";

  const refreshQuotaSettings = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const snap = await getDoc(doc(db, "settings", "quota"));
      if (snap.exists()) {
        setQuotaSettings(normalizeQuotaSettings(snap.data() as Record<string, unknown>));
      }
    } catch {
      // Keep default settings if not readable yet
    }
  }, []);

  // Track Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setIsExplicitAdminDoc(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Listen to global auth-required events from API calls so guests get a smooth 1-click Google Sign-In prompt
  useEffect(() => {
    const onAuthRequired = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      setAccountModalHint(
        detail?.message ||
          "Đăng nhập Google để nhận 30 điểm AI miễn phí và mở khóa giọng đọc AI đa nhân vật."
      );
      setShowAccountModal(true);
    };
    window.addEventListener("thanhvan:auth-required", onAuthRequired);
    return () => window.removeEventListener("thanhvan:auth-required", onAuthRequired);
  }, []);

  // Bootstrap & live-subscribe to current user's Firestore profile once auth is ready
  const uid = firebaseUser?.uid || null;
  const userEmail = firebaseUser?.email || null;
  const userVerified = Boolean(firebaseUser?.emailVerified);
  const userDisplayName = firebaseUser?.displayName || "";
  const userPhotoURL = firebaseUser?.photoURL || "";

  useEffect(() => {
    if (!authReady || !uid || !userEmail) return;

    let cancelled = false;
    let unsubProfile: (() => void) | null = null;

    const initUserAndSubscribe = async () => {
      try {
        // 1. Load quota settings (initialize default doc if owner admin signs in first time)
        let activeSettings = DEFAULT_QUOTA_SETTINGS;
        const quotaRef = doc(db, "settings", "quota");
        try {
          const quotaSnap = await getDoc(quotaRef);
          if (quotaSnap.exists()) {
            activeSettings = normalizeQuotaSettings(
              quotaSnap.data() as Record<string, unknown>
            );
          } else if (
            userVerified &&
            userEmail.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase()
          ) {
            await setDoc(quotaRef, {
              ...DEFAULT_QUOTA_SETTINGS,
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Fall back to defaults
        }
        if (cancelled) return;
        setQuotaSettings(activeSettings);

        // 2. Check optional secondary admin doc
        try {
          const adminSnap = await getDoc(doc(db, "admins", uid));
          if (!cancelled) {
            setIsExplicitAdminDoc(adminSnap.exists());
          }
        } catch {
          if (!cancelled) setIsExplicitAdminDoc(false);
        }

        // 3. Ensure user profile doc exists (or sync changed Google name/avatar)
        const userRef = doc(db, "users", uid);
        const existingSnap = await getDoc(userRef);
        if (cancelled) return;

        const cleanName = (userDisplayName || userEmail.split("@")[0] || "Người dùng").slice(
          0,
          120
        );
        const cleanPhoto = userPhotoURL.slice(0, 500);

        if (!existingSnap.exists()) {
          if (userVerified) {
            const ownerAdmin =
              userEmail.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase();
            try {
              await setDoc(userRef, {
                uid,
                email: userEmail,
                displayName: cleanName,
                photoURL: cleanPhoto,
                role: ownerAdmin ? "admin" : "user",
                tier: ownerAdmin ? "vip" : "free",
                status: "active",
                credits: ownerAdmin
                  ? activeSettings.vipDefaultCredits
                  : activeSettings.freeStarterCredits,
                totalUsed: 0,
                note: "",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } catch (err) {
              handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
            }
          }
        } else {
          const cur = existingSnap.data() as Partial<UserProfile>;
          if (
            userVerified &&
            (cur.displayName !== cleanName || cur.photoURL !== cleanPhoto)
          ) {
            try {
              await updateDoc(userRef, {
                displayName: cleanName,
                photoURL: cleanPhoto,
                updatedAt: serverTimestamp(),
              });
            } catch {
              // Non-critical metadata sync failure
            }
          }
        }

        if (cancelled) return;

        // 4. Live-subscribe to user's own profile so credit balance & tier update instantly
        unsubProfile = onSnapshot(
          userRef,
          (snap) => {
            if (!snap.exists()) {
              setProfile(null);
              return;
            }
            const d = snap.data() as Record<string, unknown>;
            setProfile({
              uid: String(d.uid || uid),
              email: String(d.email || userEmail),
              displayName: String(d.displayName || cleanName),
              photoURL: String(d.photoURL || ""),
              role: d.role === "admin" ? "admin" : "user",
              tier:
                d.tier === "vip"
                  ? "vip"
                  : d.tier === "member"
                    ? "member"
                    : "free",
              status: d.status === "suspended" ? "suspended" : "active",
              credits:
                typeof d.credits === "number" && Number.isFinite(d.credits)
                  ? Math.max(0, Math.trunc(d.credits))
                  : 0,
              totalUsed:
                typeof d.totalUsed === "number" && Number.isFinite(d.totalUsed)
                  ? Math.max(0, Math.trunc(d.totalUsed))
                  : 0,
              note: typeof d.note === "string" ? d.note : "",
              createdAt: (d.createdAt as Timestamp | null) || null,
              updatedAt: (d.updatedAt as Timestamp | null) || null,
            });
          },
          (error) => {
            handleFirestoreError(error, OperationType.GET, `users/${uid}`);
          }
        );
      } catch (err) {
        if (!cancelled) {
          setAuthError(
            err instanceof Error
              ? err.message
              : "Không thể đồng bộ hồ sơ tài khoản lúc này."
          );
        }
      }
    };

    void initUserAndSubscribe();

    return () => {
      cancelled = true;
      if (unsubProfile) unsubProfile();
    };
  }, [authReady, uid, userEmail, userVerified, userDisplayName, userPhotoURL]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setAccountModalHint(null);
      return true;
    } catch (err) {
      const code = (err as { code?: string })?.code || "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        setAuthError(null);
      } else if (code === "auth/popup-blocked") {
        setAuthError(
          "Trình duyệt đang chặn cửa sổ bật lên. Vui lòng cho phép popup cho trang này rồi bấm đăng nhập lại."
        );
      } else {
        setAuthError("Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại.");
      }
      return false;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    setProfile(null);
    setShowAccountModal(false);
  }, []);

  const openAccountModal = useCallback((hint?: string | null) => {
    setAccountModalHint(hint || null);
    setAuthError(null);
    setShowAccountModal(true);
  }, []);

  const closeAccountModal = useCallback(() => {
    setShowAccountModal(false);
    setAccountModalHint(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        quotaSettings,
        isAdmin,
        isSigningIn,
        authError,
        clearAuthError: () => setAuthError(null),
        showAccountModal,
        accountModalHint,
        openAccountModal,
        closeAccountModal,
        signInWithGoogle,
        signOutUser,
        refreshQuotaSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
