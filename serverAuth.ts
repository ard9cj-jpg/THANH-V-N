import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { Request, Response } from "express";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const OWNER_ADMIN_EMAIL = "ard9cj@gmail.com";

export type AiQuotaAction =
  | "analyze"
  | "tts"
  | "tts_batch"
  | "suggest_sfx"
  | "phonetic_dict";

export interface QuotaSettingsDoc {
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

export const DEFAULT_QUOTA_SETTINGS: QuotaSettingsDoc = {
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

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string;
}

export interface ServerUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: "user" | "admin";
  tier: "free" | "member" | "vip";
  status: "active" | "suspended";
  credits: number;
  totalUsed: number;
  note: string;
  updateTime?: string;
}

export interface AiCreditLease {
  uid: string;
  idToken: string;
  isAdmin: boolean;
  action: AiQuotaAction;
  cost: number;
  profile: ServerUserProfile;
  settings: QuotaSettingsDoc;
}

export class AiAuthError extends Error {
  status: number;
  code: string;
  credits?: number;
  requiredCredits?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    extra?: { credits?: number; requiredCredits?: number }
  ) {
    super(message);
    this.name = "AiAuthError";
    this.status = status;
    this.code = code;
    this.credits = extra?.credits;
    this.requiredCredits = extra?.requiredCredits;
  }
}

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

let cachedFirebaseConfig: FirebaseAppletConfig | null = null;

function getFirebaseConfig(): FirebaseAppletConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  const configPath = path.join(__dirname, "firebase-applet-config.json");
  const raw = fs.readFileSync(configPath, "utf-8");
  const parsed = JSON.parse(raw) as FirebaseAppletConfig;
  if (!parsed.projectId) {
    throw new Error("Missing projectId in firebase-applet-config.json");
  }
  cachedFirebaseConfig = parsed;
  return parsed;
}

function getFirestoreBaseUrl(): {
  docsBaseUrl: string;
  docPathPrefix: string;
  commitUrl: string;
} {
  const cfg = getFirebaseConfig();
  const dbId =
    cfg.firestoreDatabaseId && cfg.firestoreDatabaseId.trim().length > 0
      ? cfg.firestoreDatabaseId.trim()
      : "(default)";
  const docPathPrefix = `projects/${cfg.projectId}/databases/${dbId}/documents`;
  const docsBaseUrl = `https://firestore.googleapis.com/v1/${docPathPrefix}`;
  const commitUrl = `https://firestore.googleapis.com/v1/${docPathPrefix}:commit`;
  return { docsBaseUrl, docPathPrefix, commitUrl };
}

// ===== Google Public Cert Verification for Firebase ID Tokens (Zero IAM) =====
const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && Object.keys(cachedCerts).length > 0 && now < certsExpiresAt) {
    return cachedCerts;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Unable to fetch Google public certs (HTTP ${resp.status})`);
  }
  const cacheControl = resp.headers.get("cache-control") || "";
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Math.max(300, Number(match[1])) : 3600;
  const json = (await resp.json()) as Record<string, string>;
  cachedCerts = json;
  certsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<VerifiedFirebaseUser> {
  const cfg = getFirebaseConfig();
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new AiAuthError(
      401,
      "AUTH_INVALID",
      "Mã xác thực không hợp lệ. Vui lòng đăng nhập lại."
    );
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlToBuffer(headerB64).toString("utf-8"));
    payload = JSON.parse(base64UrlToBuffer(payloadB64).toString("utf-8"));
  } catch {
    throw new AiAuthError(
      401,
      "AUTH_INVALID",
      "Không thể đọc mã xác thực. Vui lòng đăng nhập lại."
    );
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new AiAuthError(
      401,
      "AUTH_INVALID",
      "Thuật toán xác thực không hợp lệ."
    );
  }

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new AiAuthError(
      401,
      "AUTH_INVALID",
      "Không tìm thấy chứng thư xác thực cho phiên đăng nhập này."
    );
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf-8");
  const signature = base64UrlToBuffer(sigB64);
  const validSig = crypto.verify("RSA-SHA256", signingInput, pem, signature);
  if (!validSig) {
    throw new AiAuthError(
      401,
      "AUTH_INVALID",
      "Chữ ký xác thực không hợp lệ. Vui lòng đăng nhập lại."
    );
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  const iat = typeof payload.iat === "number" ? payload.iat : 0;
  const aud = typeof payload.aud === "string" ? payload.aud : "";
  const iss = typeof payload.iss === "string" ? payload.iss : "";
  const sub = typeof payload.sub === "string" ? payload.sub : "";
  const email = typeof payload.email === "string" ? payload.email : "";
  const emailVerified = payload.email_verified === true;

  if (exp <= nowSec - 30) {
    throw new AiAuthError(
      401,
      "AUTH_EXPIRED",
      "Phiên đăng nhập đã hết hạn. Vui lòng tải lại hoặc đăng nhập lại."
    );
  }
  if (iat > nowSec + 300) {
    throw new AiAuthError(401, "AUTH_INVALID", "Thời điểm xác thực không hợp lệ.");
  }
  if (aud !== cfg.projectId || iss !== `https://securetoken.google.com/${cfg.projectId}`) {
    throw new AiAuthError(
      401,
      "AUTH_INVALID",
      "Phiên đăng nhập không thuộc dự án Thanh Văn."
    );
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(sub) || !email) {
    throw new AiAuthError(401, "AUTH_INVALID", "Thông tin tài khoản không hợp lệ.");
  }
  if (!emailVerified) {
    throw new AiAuthError(
      403,
      "EMAIL_UNVERIFIED",
      "Tài khoản Google chưa xác minh email."
    );
  }

  return {
    uid: sub,
    email,
    emailVerified,
    name: typeof payload.name === "string" ? payload.name.slice(0, 120) : "",
    picture: typeof payload.picture === "string" ? payload.picture.slice(0, 500) : "",
  };
}

// ===== Firestore REST Value Parsers =====
type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null };

interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
  updateTime?: string;
}

function readStr(fields: Record<string, FsValue> | undefined, key: string, fallback = ""): string {
  const v = fields?.[key];
  if (v && "stringValue" in v) return v.stringValue;
  return fallback;
}

function readInt(fields: Record<string, FsValue> | undefined, key: string, fallback = 0): number {
  const v = fields?.[key];
  if (!v) return fallback;
  if ("integerValue" in v) {
    const n = Number(v.integerValue);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
  }
  if ("doubleValue" in v && Number.isFinite(v.doubleValue)) {
    return Math.trunc(v.doubleValue);
  }
  return fallback;
}

let cachedQuotaSettings: QuotaSettingsDoc | null = null;
let quotaSettingsCachedAt = 0;

async function fetchQuotaSettingsRest(idToken: string): Promise<QuotaSettingsDoc> {
  const now = Date.now();
  if (cachedQuotaSettings && now - quotaSettingsCachedAt < 25000) {
    return cachedQuotaSettings;
  }
  const { docsBaseUrl } = getFirestoreBaseUrl();
  try {
    const resp = await fetch(`${docsBaseUrl}/settings/quota`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) {
      return DEFAULT_QUOTA_SETTINGS;
    }
    const doc = (await resp.json()) as FsDocument;
    const f = doc.fields;
    const parsed: QuotaSettingsDoc = {
      id: "quota",
      freeStarterCredits: readInt(f, "freeStarterCredits", DEFAULT_QUOTA_SETTINGS.freeStarterCredits),
      memberDefaultCredits: readInt(f, "memberDefaultCredits", DEFAULT_QUOTA_SETTINGS.memberDefaultCredits),
      vipDefaultCredits: readInt(f, "vipDefaultCredits", DEFAULT_QUOTA_SETTINGS.vipDefaultCredits),
      costAnalyze: readInt(f, "costAnalyze", DEFAULT_QUOTA_SETTINGS.costAnalyze),
      costTts: readInt(f, "costTts", DEFAULT_QUOTA_SETTINGS.costTts),
      costTtsBatch: readInt(f, "costTtsBatch", DEFAULT_QUOTA_SETTINGS.costTtsBatch),
      costSuggestSfx: readInt(f, "costSuggestSfx", DEFAULT_QUOTA_SETTINGS.costSuggestSfx),
      costPhoneticDict: readInt(f, "costPhoneticDict", DEFAULT_QUOTA_SETTINGS.costPhoneticDict),
      contactNote: readStr(f, "contactNote", DEFAULT_QUOTA_SETTINGS.contactNote),
    };
    cachedQuotaSettings = parsed;
    quotaSettingsCachedAt = now;
    return parsed;
  } catch {
    return DEFAULT_QUOTA_SETTINGS;
  }
}

async function fetchUserProfileRest(
  uid: string,
  idToken: string
): Promise<ServerUserProfile | null> {
  const { docsBaseUrl } = getFirestoreBaseUrl();
  const resp = await fetch(`${docsBaseUrl}/users/${encodeURIComponent(uid)}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) {
    throw new AiAuthError(
      503,
      "PROFILE_READ_FAILED",
      "Không thể kiểm tra số dư điểm tài khoản lúc này. Vui lòng thử lại sau giây lát."
    );
  }
  const doc = (await resp.json()) as FsDocument;
  const f = doc.fields;
  const roleRaw = readStr(f, "role", "user");
  const tierRaw = readStr(f, "tier", "free");
  const statusRaw = readStr(f, "status", "active");
  return {
    uid: readStr(f, "uid", uid),
    email: readStr(f, "email", ""),
    displayName: readStr(f, "displayName", ""),
    photoURL: readStr(f, "photoURL", ""),
    role: roleRaw === "admin" ? "admin" : "user",
    tier: tierRaw === "vip" ? "vip" : tierRaw === "member" ? "member" : "free",
    status: statusRaw === "suspended" ? "suspended" : "active",
    credits: Math.max(0, readInt(f, "credits", 0)),
    totalUsed: Math.max(0, readInt(f, "totalUsed", 0)),
    note: readStr(f, "note", ""),
    updateTime: doc.updateTime,
  };
}

async function createInitialProfileRest(
  user: VerifiedFirebaseUser,
  idToken: string,
  settings: QuotaSettingsDoc
): Promise<ServerUserProfile> {
  const { docPathPrefix, commitUrl } = getFirestoreBaseUrl();
  const isOwnerAdmin = user.email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase();
  const role: "admin" | "user" = isOwnerAdmin ? "admin" : "user";
  const tier: "vip" | "free" = isOwnerAdmin ? "vip" : "free";
  const credits = isOwnerAdmin
    ? settings.vipDefaultCredits
    : settings.freeStarterCredits;

  const docName = `${docPathPrefix}/users/${user.uid}`;
  const commitResp = await fetch(commitUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: {
              uid: { stringValue: user.uid },
              email: { stringValue: user.email },
              displayName: { stringValue: user.name || user.email.split("@")[0] || "Người dùng" },
              photoURL: { stringValue: user.picture || "" },
              role: { stringValue: role },
              tier: { stringValue: tier },
              status: { stringValue: "active" },
              credits: { integerValue: String(credits) },
              totalUsed: { integerValue: "0" },
              note: { stringValue: "" },
            },
          },
          updateTransforms: [
            { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
            { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
          ],
          currentDocument: { exists: false },
        },
      ],
    }),
  });

  if (!commitResp.ok) {
    // Another request may have just created the profile concurrently
    const existing = await fetchUserProfileRest(user.uid, idToken);
    if (existing) return existing;
    throw new AiAuthError(
      503,
      "PROFILE_INIT_FAILED",
      "Không thể khởi tạo hồ sơ ví điểm. Vui lòng tải lại trang và thử lại."
    );
  }

  const fresh = await fetchUserProfileRest(user.uid, idToken);
  if (fresh) return fresh;

  return {
    uid: user.uid,
    email: user.email,
    displayName: user.name || user.email.split("@")[0] || "Người dùng",
    photoURL: user.picture || "",
    role,
    tier,
    status: "active",
    credits,
    totalUsed: 0,
    note: "",
  };
}

async function checkIsAdminRest(
  user: VerifiedFirebaseUser,
  idToken: string
): Promise<boolean> {
  if (
    user.emailVerified &&
    user.email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase()
  ) {
    return true;
  }
  const { docsBaseUrl } = getFirestoreBaseUrl();
  try {
    const resp = await fetch(`${docsBaseUrl}/admins/${encodeURIComponent(user.uid)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export function getCostForAction(
  settings: QuotaSettingsDoc,
  action: AiQuotaAction
): number {
  switch (action) {
    case "analyze":
      return settings.costAnalyze;
    case "tts":
      return settings.costTts;
    case "tts_batch":
      return settings.costTtsBatch;
    case "suggest_sfx":
      return settings.costSuggestSfx;
    case "phonetic_dict":
      return settings.costPhoneticDict;
  }
}

/**
 * Verifies the caller's Firebase ID token, loads their Firestore account & credit
 * wallet using their own Bearer token (no Admin SDK IAM needed), and checks that
 * the account is active and has enough credits for the requested AI action.
 */
export async function precheckAiCredits(
  req: Request,
  action: AiQuotaAction
): Promise<AiCreditLease> {
  const authHeader = req.headers.authorization || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]?.trim()) {
    throw new AiAuthError(
      401,
      "AUTH_REQUIRED",
      "Vui lòng đăng nhập bằng tài khoản Google để dùng tính năng AI (hoặc chọn Giọng trình duyệt miễn phí)."
    );
  }

  const idToken = match[1].trim();
  const verifiedUser = await verifyFirebaseIdToken(idToken);

  const [settings, existingProfile, isAdmin] = await Promise.all([
    fetchQuotaSettingsRest(idToken),
    fetchUserProfileRest(verifiedUser.uid, idToken),
    checkIsAdminRest(verifiedUser, idToken),
  ]);

  const profile =
    existingProfile || (await createInitialProfileRest(verifiedUser, idToken, settings));

  if (!isAdmin && profile.status === "suspended") {
    throw new AiAuthError(
      403,
      "ACCOUNT_SUSPENDED",
      "Tài khoản của bạn đang bị tạm khóa quyền dùng AI. Bạn vẫn có thể nghe bằng Giọng trình duyệt miễn phí hoặc liên hệ quản trị viên."
    );
  }

  const cost = Math.max(0, getCostForAction(settings, action));

  if (!isAdmin && profile.credits < cost) {
    throw new AiAuthError(
      402,
      "INSUFFICIENT_CREDITS",
      `Số điểm AI của bạn hiện còn ${profile.credits} điểm (cần ${cost} điểm). Bạn có thể chuyển sang Giọng trình duyệt miễn phí hoặc liên hệ quản trị viên để nạp thêm điểm.`,
      { credits: profile.credits, requiredCredits: cost }
    );
  }

  return {
    uid: verifiedUser.uid,
    idToken,
    isAdmin,
    action,
    cost,
    profile,
    settings,
  };
}

/**
 * Atomically deducts credits and appends an immutable audit log entry ONLY AFTER
 * the Gemini API call succeeds. Uses optimistic concurrency with one retry on race.
 */
export async function commitAiCreditDeduction(
  lease: AiCreditLease,
  detail: string,
  res?: Response
): Promise<number> {
  const cleanDetail = detail.replace(/\s+/g, " ").trim().slice(0, 200);
  const { docPathPrefix, commitUrl } = getFirestoreBaseUrl();

  // Admin usage is unlimited — record 0-cost audit log and track totalUsed optionally without deducting credits
  if (lease.isAdmin) {
    const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const logDocName = `${docPathPrefix}/users/${lease.uid}/usageLogs/${logId}`;
    const userDocName = `${docPathPrefix}/users/${lease.uid}`;
    void fetch(commitUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lease.idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: userDocName,
              fields: {
                totalUsed: { integerValue: String(lease.profile.totalUsed + lease.cost) },
              },
            },
            updateMask: { fieldPaths: ["totalUsed"] },
            updateTransforms: [
              { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
            ],
          },
          {
            update: {
              name: logDocName,
              fields: {
                id: { stringValue: logId },
                uid: { stringValue: lease.uid },
                action: { stringValue: lease.action },
                cost: { integerValue: "0" },
                balanceAfter: { integerValue: String(lease.profile.credits) },
                detail: { stringValue: `${cleanDetail} (Admin miễn trừ)`.slice(0, 200) },
              },
            },
            updateTransforms: [
              { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
            ],
            currentDocument: { exists: false },
          },
        ],
      }),
    }).catch(() => {});
    if (res) {
      res.setHeader("X-Credits-Remaining", String(lease.profile.credits));
      res.setHeader("X-Credits-Charged", "0");
    }
    return lease.profile.credits;
  }

  if (lease.cost <= 0) {
    if (res) {
      res.setHeader("X-Credits-Remaining", String(lease.profile.credits));
      res.setHeader("X-Credits-Charged", "0");
    }
    return lease.profile.credits;
  }

  let currentProfile = lease.profile;
  for (let attempt = 0; attempt < 2; attempt++) {
    const nextCredits = Math.max(0, currentProfile.credits - lease.cost);
    const actualDeducted = currentProfile.credits - nextCredits;
    if (actualDeducted <= 0) {
      return currentProfile.credits;
    }
    const nextTotalUsed = currentProfile.totalUsed + actualDeducted;
    const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const userDocName = `${docPathPrefix}/users/${lease.uid}`;
    const logDocName = `${docPathPrefix}/users/${lease.uid}/usageLogs/${logId}`;

    const userWrite: Record<string, unknown> = {
      update: {
        name: userDocName,
        fields: {
          credits: { integerValue: String(nextCredits) },
          totalUsed: { integerValue: String(nextTotalUsed) },
        },
      },
      updateMask: { fieldPaths: ["credits", "totalUsed"] },
      updateTransforms: [
        { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
      ],
    };
    if (currentProfile.updateTime) {
      userWrite.currentDocument = { updateTime: currentProfile.updateTime };
    }

    const commitResp = await fetch(commitUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lease.idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        writes: [
          userWrite,
          {
            update: {
              name: logDocName,
              fields: {
                id: { stringValue: logId },
                uid: { stringValue: lease.uid },
                action: { stringValue: lease.action },
                cost: { integerValue: String(actualDeducted) },
                balanceAfter: { integerValue: String(nextCredits) },
                detail: { stringValue: cleanDetail },
              },
            },
            updateTransforms: [
              { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
            ],
            currentDocument: { exists: false },
          },
        ],
      }),
    });

    if (commitResp.ok) {
      if (res) {
        res.setHeader("X-Credits-Remaining", String(nextCredits));
        res.setHeader("X-Credits-Charged", String(actualDeducted));
      }
      return nextCredits;
    }

    // Retry once with fresh snapshot if concurrent write shifted updateTime
    const refreshed = await fetchUserProfileRest(lease.uid, lease.idToken);
    if (!refreshed) break;
    currentProfile = refreshed;
  }

  return currentProfile.credits;
}

export function handleAiAuthOrGeminiError(
  error: unknown,
  res: Response,
  mapGeminiError: (err: unknown) => { status: number; message: string; code?: string }
) {
  if (error instanceof AiAuthError) {
    return res.status(error.status).json({
      error: error.message,
      code: error.code,
      credits: error.credits,
      requiredCredits: error.requiredCredits,
    });
  }
  const mapped = mapGeminiError(error);
  return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
}
