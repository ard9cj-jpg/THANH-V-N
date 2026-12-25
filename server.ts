import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import {
  commitAiCreditDeduction,
  handleAiAuthOrGeminiError,
  precheckAiCredits,
} from "./serverAuth.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const VALID_VOICES = ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"] as const;
type ValidVoiceName = (typeof VALID_VOICES)[number];

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta client for Gemini 3.8 TTS (speechMetadata & speechConfig require v1beta)
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function normalizeVoice(voice: unknown): ValidVoiceName {
  if (typeof voice === "string" && (VALID_VOICES as readonly string[]).includes(voice)) {
    return voice as ValidVoiceName;
  }
  return "Kore";
}

function mapGeminiError(error: unknown): { status: number; message: string; code?: string } {
  const err = error as { status?: number; code?: number; message?: string };
  const rawMessage = err?.message || String(error);
  const statusCode = err?.status || err?.code || 500;

  if (
    statusCode === 403 ||
    rawMessage.includes("PERMISSION_DENIED") ||
    rawMessage.includes("API_KEY_INVALID") ||
    rawMessage.includes("API key")
  ) {
    return {
      status: 403,
      code: "AUTH_ERROR",
      message:
        "Không thể xác thực khóa Gemini API. Vui lòng kiểm tra khóa trong mục Settings > Secrets.",
    };
  }

  if (
    statusCode === 402 ||
    rawMessage.toLowerCase().includes("prepayment") ||
    rawMessage.toLowerCase().includes("credits are depleted")
  ) {
    return {
      status: 429,
      code: "QUOTA_EXCEEDED",
      message:
        "Hạn mức hoặc tín dụng Gemini API hiện đã hết. Vui lòng kiểm tra mục Settings > Secrets / Billing trên AI Studio hoặc dùng Giọng trình duyệt miễn phí.",
    };
  }

  if (statusCode === 429 || rawMessage.includes("RESOURCE_EXHAUSTED") || rawMessage.toLowerCase().includes("quota")) {
    return {
      status: 429,
      code: "QUOTA_EXCEEDED",
      message:
        "Hạn mức gọi Google AI tạm thời đã hết. Bạn có thể chờ vài phút hoặc dùng Giọng trình duyệt miễn phí.",
    };
  }

  if (statusCode === 503 || rawMessage.includes("UNAVAILABLE") || rawMessage.includes("high demand")) {
    return {
      status: 503,
      code: "UPSTREAM_BUSY",
      message:
        "Máy chủ AI đang có lượng truy cập cao tạm thời. Vui lòng thử lại sau vài giây.",
    };
  }

  if (statusCode === 504 || rawMessage.toLowerCase().includes("timeout")) {
    return {
      status: 504,
      code: "TIMEOUT",
      message:
        "Yêu cầu xử lý quá thời gian chờ. Hệ thống sẽ tự động chia nhỏ đoạn hoặc bạn có thể thử lại ngay.",
    };
  }

  if (rawMessage.includes("EMPTY_AUDIO_RESPONSE")) {
    return {
      status: 502,
      code: "EMPTY_AUDIO",
      message:
        "Mô hình giọng AI không xuất ra âm thanh cho đoạn này (thường gặp trên 2.5 TTS với câu quá ngắn hoặc câu cảm thán mạnh). Bạn hãy thử bấm lại hoặc đổi nhân vật sang 3.1 TTS.",
    };
  }

  if (statusCode === 404 || rawMessage.includes("NOT_FOUND")) {
    return {
      status: 404,
      code: "MODEL_NOT_FOUND",
      message:
        "Mô hình AI đang chọn hiện không khả dụng (404). Vui lòng đổi sang mô hình TTS khác trong Sổ Nhân Vật.",
    };
  }

  if (statusCode === 400 || rawMessage.includes("INVALID_ARGUMENT")) {
    return {
      status: 400,
      code: "INVALID_ARGUMENT",
      message: `Yêu cầu không hợp lệ khi xử lý nội dung: ${rawMessage.slice(0, 180)}`,
    };
  }

  const isUpstream500 =
    err?.status === 500 ||
    err?.code === 500 ||
    rawMessage.includes('"code":500') ||
    rawMessage.includes("INTERNAL");

  if (isUpstream500) {
    console.error("[ThanhVan Upstream 500]", rawMessage.slice(0, 360));
    return {
      status: 500,
      code: "UPSTREAM_INTERNAL",
      message:
        "Máy chủ Google AI gặp lỗi nội bộ tạm thời (HTTP 500) khi xử lý yêu cầu này. Vui lòng thử lại sau vài giây.",
    };
  }

  const safeStatus =
    typeof statusCode === "number" && statusCode >= 400 && statusCode < 600
      ? statusCode
      : 500;
  console.error("[ThanhVan API Error]", safeStatus, rawMessage.slice(0, 360));
  return {
    status: safeStatus,
    code: "SERVER_ERROR",
    message: `Dịch vụ xử lý gặp gián đoạn tạm thời (mã ${safeStatus}). Vui lòng thử lại sau vài giây.`,
  };
}

function parseJsonSafely<T = Record<string, unknown>>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(cleaned) as T;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const timeoutErr = new Error(`${label} timeout after ${timeoutMs}ms`);
      (timeoutErr as { status?: number }).status = 504;
      reject(timeoutErr);
    }, timeoutMs);

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isTransientUpstreamError(error: unknown): boolean {
  const err = error as { status?: number; code?: number; message?: string };
  const status = err?.status || err?.code;
  const msg = (err?.message || String(error)).toLowerCase();
  return (
    status === 402 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes("internal") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("resource_exhausted") ||
    msg.includes("prepayment") ||
    msg.includes("quota") ||
    msg.includes("timeout") ||
    msg.includes("fetch failed")
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const mapped = mapGeminiError(err);
      // Never waste retries on auth, bad request, or exhausted quota/billing (402/429)
      if (
        mapped.status === 400 ||
        mapped.status === 402 ||
        mapped.status === 403 ||
        mapped.status === 429
      ) {
        throw err;
      }
      if (attempt < maxRetries) {
        const delayMs = 600 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}

const PACE_DIRECTIVES: Record<string, string> = {
  slow: "Đọc chậm rãi, lắng đọng, thư thả như kể chuyện đêm khuya, kéo dài nhẹ các khoảng ngắt nghỉ giữa câu.",
  natural: "Đọc với nhịp điệu tự nhiên như người bình thường trò chuyện và kể chuyện gần gũi, không gấp gáp cũng không rời rạc.",
  lively: "Đọc có tiết tấu sinh động, linh hoạt, bắt nhịp thoại nhanh nhẹn nhưng vẫn giữ độ tròn vành rõ chữ và tự nhiên.",
};

// Default text-model failover order: Helium primary, Hydrogen secondary, 3.5 Flash Lite fallback
const TEXT_MODEL_ORDER = [
  "gemini-helium",
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
] as const;
type TextModelId = (typeof TEXT_MODEL_ORDER)[number];

// Track temporary quota/demand cooldowns per model so we skip exhausted models immediately
const modelCooldownUntil = new Map<string, { until: number; reason: "not_found" | "quota" | "transient" }>();

function getModelCooldown(model: string): { until: number; reason: "not_found" | "quota" | "transient" } | null {
  const entry = modelCooldownUntil.get(model);
  if (!entry) return null;
  if (Date.now() < entry.until) return entry;
  modelCooldownUntil.delete(model);
  return null;
}

function isModelInCooldown(model: string): boolean {
  return getModelCooldown(model) !== null;
}

function markModelCooldown(model: string, error: unknown) {
  const err = error as { status?: number; code?: number; message?: string };
  const status = err?.status || err?.code;
  const msg = (err?.message || String(error)).toLowerCase();
  const isNotFound404 =
    status === 404 || msg.includes("not found") || msg.includes("not supported");
  const isQuota429 =
    status === 402 ||
    status === 429 ||
    msg.includes("resource_exhausted") ||
    msg.includes("prepayment") ||
    msg.includes("quota");
  const isInternal500 =
    status === 500 || msg.includes('"code":500') || msg.includes("internal");

  // Do not lock out a model for 30s after a single prompt-specific HTTP 500 INTERNAL error
  if (isInternal500 && !isNotFound404 && !isQuota429) {
    return;
  }

  // Cooldown 15m if preview model slug is unavailable, 2m on 429/402 quota, 25s on 503/timeout
  const cooldownMs = isNotFound404 ? 900_000 : isQuota429 ? 120_000 : 25_000;
  const reason = isNotFound404 ? "not_found" : isQuota429 ? "quota" : "transient";
  modelCooldownUntil.set(model, { until: Date.now() + cooldownMs, reason });
}

function buildCooldownExhaustedError(models: string[], featureLabel: string): Error {
  const reasons = models
    .map((m) => getModelCooldown(m)?.reason)
    .filter((r): r is "not_found" | "quota" | "transient" => Boolean(r));
  const isQuota = reasons.includes("quota");
  const err = new Error(
    isQuota
      ? `RESOURCE_EXHAUSTED: Hạn mức AI cho tính năng ${featureLabel} tạm thời đã hết.`
      : `UNAVAILABLE: Máy chủ AI cho tính năng ${featureLabel} đang bận tạm thời.`
  );
  (err as { status?: number }).status = isQuota ? 429 : 503;
  return err;
}

function softenEmotionDirective(rawEmotion: string | undefined): string {
  if (!rawEmotion || typeof rawEmotion !== "string") return "";
  const cleaned = rawEmotion
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);
  if (!cleaned) return "";
  return cleaned;
}

const REGIONAL_ACCENT_DIRECTIVES: Record<string, string> = {
  bac_hanoi:
    "GIỌNG VÙNG MIỀN CỐ ĐỊNH — CHUẨN BẮC (HÀ NỘI): Phát âm tiếng Việt giọng Hà Nội chuẩn mực, thanh điệu sắc nét, dịu nhẹ, rõ chữ và tự nhiên.",
  bac_bo:
    "GIỌNG VÙNG MIỀN CỐ ĐỊNH — BẮC BỘ ĐỜI THƯỜNG: Nói giọng đồng bằng Bắc Bộ mộc mạc, gần gũi, ngữ điệu tự nhiên như người dân quê Bắc Bộ trò chuyện hằng ngày.",
  trung_hue:
    "GIỌNG VÙNG MIỀN CỐ ĐỊNH — MIỀN TRUNG (HUẾ): Nói giọng Huế chuẩn tự nhiên, trầm ngọt, hơi ngân nhẹ ở các thanh hỏi/ngã/nặng, nhịp điệu khoan thai dịu dàng đặc trưng xứ Huế.",
  trung_nghe:
    "GIỌNG VÙNG MIỀN CỐ ĐỊNH — BẮC TRUNG BỘ (NGHỆ AN – HÀ TĨNH): Nói giọng Nghệ–Tĩnh rắn rỏi, chân chất, thanh điệu trầm nặng và nhấn rõ đặc trưng miền Bắc Trung Bộ nhưng vẫn dễ nghe.",
  trung_quang:
    "GIỌNG VÙNG MIỀN CỐ ĐỊNH — NAM TRUNG BỘ (QUẢNG NAM – ĐÀ NẴNG): Nói giọng Quảng–Đà phóng khoáng, chắc tiếng, nhấn vần mở và ngữ điệu dứt khoát đặc trưng người xứ Quảng.",
  nam_saigon:
    "GIỌNG VÙNG MIỀN CỐ ĐỊNH — MIỀN NAM (SÀI GÒN): Nói giọng Sài Gòn Nam Bộ mềm mại, cởi mở, thanh điệu tự nhiên (hòa nhẹ thanh hỏi–ngã, phụ âm đầu mềm đặc trưng miền Nam).",
  nam_mientay:
    "GIỌNG VÙNG MIỀN CỐ ĐỊNH — MIỀN TÂY NAM BỘ: Nói giọng miền Tây chân chất, ngọt ngào, thân tình, kéo nhẹ âm điệu cuối câu đặc trưng người miền Tây sông nước.",
  dong_bao:
    "GIỌNG VÙNG MIỀN CỐ ĐỊNH — ĐỒNG BÀO ĐỊA PHƯƠNG (TÂY BẮC / TÂY NGUYÊN): Nói tiếng Việt phổ thông với ngữ điệu mộc mạc, chân thật của người đồng bào vùng cao, nhịp ngắt đều đặn, hơi nhấn mạnh từng tiếng, thanh điệu giản dị tự nhiên và đầy tôn trọng.",
};

function buildLockedVoiceStylePrompt(params: {
  characterName?: string;
  characterRole?: string;
  voicePersona?: string;
  regionalAccent?: string;
  emotion?: string;
  readingPace?: string;
  englishMode?: string;
  batchLineCount?: number;
}): string {
  const paceInstruction =
    PACE_DIRECTIVES[params.readingPace || "natural"] || PACE_DIRECTIVES.natural;
  const charLabel = String(params.characterName || "Nhân vật").trim();
  const roleDirective =
    params.characterRole === "narrator"
      ? `Vai trò cố định: Người kể chuyện văn học ("${charLabel}").`
      : `Vai trò cố định: Nhân vật "${charLabel}".`;

  const voiceLockDirective =
    "KHÓA CỐ ĐỊNH NHÂN DẠNG GIỌNG NÓI: Giữ đồng nhất tuyệt đối cùng một chất giọng, giới tính, độ tuổi, cao độ nền, vùng miền và âm sắc của nhân vật này từ đầu đến cuối. Tuyệt đối không tự đổi sang giọng người khác dù câu văn có cảm xúc mạnh hay đổi sắc thái.";

  const regionalDirective =
    REGIONAL_ACCENT_DIRECTIVES[params.regionalAccent || "bac_hanoi"] ||
    REGIONAL_ACCENT_DIRECTIVES.bac_hanoi;

  const bilingualDirective =
    params.englishMode === "bilingual"
      ? "ĐỒNG NHẤT TÔNG GIỌNG ANH–VIỆT: Khi gặp từ tiếng Anh, tên riêng nước ngoài hoặc từ viết tắt xen trong câu tiếng Việt, hãy phát âm tiếng Anh chuẩn xác và tự nhiên NHƯNG giữ nguyên 100% cùng một chất giọng, cao độ, âm lượng và nhịp nói như người Việt nói song ngữ thành thạo — tuyệt đối không đổi sang giọng phát thanh viên khác, không đột ngột nâng tông hay tách nhịp ở từ tiếng Anh."
      : "";

  const personaLine = params.voicePersona
    ? `Hồ sơ chất giọng cố định của nhân vật: ${String(params.voicePersona).trim()}.`
    : "";

  const softEmotion = softenEmotionDirective(params.emotion);
  const emotionDirective = softEmotion
    ? `Sắc thái cảm xúc nhẹ (chỉ nhấn nhá tinh tế ở ngữ điệu, KHÔNG làm thay đổi chất giọng gốc): ${softEmotion}.`
    : "Diễn đạt cảm xúc nhẹ nhàng, tự nhiên theo ngữ cảnh và dấu câu mà không làm biến đổi chất giọng gốc.";

  const batchDirective =
    params.batchLineCount && params.batchLineCount > 1
      ? `QUY TẮC ĐỌC NHIỀU ĐOẠN CÙNG NHÂN VẬT: Văn bản gồm ${params.batchLineCount} đoạn riêng biệt của CÙNG MỘT nhân vật, ngăn cách bởi dòng trống. Đọc lần lượt từng đoạn theo đúng thứ tự với CÙNG MỘT giọng ổn định xuyên suốt. Sau khi kết thúc mỗi đoạn, dừng im lặng rõ ràng khoảng 0.9 đến 1.1 giây rồi mới đọc đoạn tiếp theo để tách câu rõ ràng. Tuyệt đối không đọc số thứ tự, không chèn lời dẫn hay từ thừa.`
      : "";

  return [
    "Đọc tiếng Việt thật tự nhiên như con người ngoài đời đang kể chuyện và đối thoại, tránh giọng đọc máy móc đều đều.",
    voiceLockDirective,
    regionalDirective,
    roleDirective,
    personaLine,
    emotionDirective,
    paceInstruction,
    bilingualDirective,
    batchDirective,
  ]
    .filter(Boolean)
    .join(" ");
}

function ensureLineTerminalPunctuation(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";
  if (/[.!?…:"”»'’)]$/.test(trimmed)) return trimmed;
  return `${trimmed}.`;
}

const VALID_TTS_MODELS = [
  "gemini-3.8-flash-lite-tts",
  "gemini-3.8-flash-tts",
  "gemini-3.1-flash-tts-preview",
  "gemini-2.5-flash-preview-tts",
] as const;

type ServerTtsModelId = (typeof VALID_TTS_MODELS)[number];
type ServerTtsPreference = "auto" | ServerTtsModelId;
type ServerCharacterTier = "main" | "supporting";

function normalizeTtsModelPreference(val: unknown): ServerTtsPreference {
  if (
    typeof val === "string" &&
    (VALID_TTS_MODELS as readonly string[]).includes(val)
  ) {
    return val as ServerTtsModelId;
  }
  return "auto";
}

function normalizeCharacterTier(val: unknown): ServerCharacterTier {
  return val === "supporting" ? "supporting" : "main";
}

function isModelNotFoundTtsError(error: unknown): boolean {
  const err = error as { status?: number; code?: number; message?: string };
  const status = err?.status || err?.code;
  const msg = (err?.message || String(error)).toLowerCase();
  return (
    status === 404 ||
    msg.includes("not found") ||
    msg.includes("not supported") ||
    msg.includes("unsupported") ||
    (msg.includes("model") && msg.includes("invalid"))
  );
}

function isFailoverEligibleTtsError(error: unknown): boolean {
  if (isTransientUpstreamError(error)) return true;
  return isModelNotFoundTtsError(error);
}

function sanitizeTextForPreviewTts(text: string): string {
  return text
    .replace(/<breath>/gi, ", ")
    .replace(/<sigh>/gi, "... ")
    .replace(/<laugh>/gi, " ")
    .replace(/<gasp>/gi, "! ")
    .replace(/\s+([,.;!?…])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function buildCompactPreviewTtsPrompt(params: {
  text: string;
  regionalAccent?: string;
  emotion?: string;
  readingPace?: string;
  batchLineCount?: number;
  plainOnly?: boolean;
}): string {
  const cleanText = sanitizeTextForPreviewTts(params.text);
  if (params.plainOnly) {
    return cleanText;
  }
  const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
  // Very short 1–3 word utterances can cause gemini-2.5-flash-preview-tts to return finishReason=OTHER
  // if wrapped in a verbose Vietnamese meta-prompt; keep the prompt ultra-direct for short lines.
  if (wordCount <= 3 && (!params.batchLineCount || params.batchLineCount <= 1)) {
    return `Read aloud in Vietnamese: ${cleanText}`;
  }

  const accentMap: Record<string, string> = {
    bac_hanoi: "giọng Hà Nội chuẩn",
    bac_bo: "giọng Bắc Bộ mộc mạc",
    trung_hue: "giọng Huế ngọt trầm",
    trung_nghe: "giọng Nghệ Tĩnh",
    trung_quang: "giọng Quảng Đà",
    nam_saigon: "giọng Sài Gòn mềm mại",
    nam_mientay: "giọng Miền Tây chân tình",
    dong_bao: "giọng đồng bào vùng cao chân thật",
  };
  const paceMap: Record<string, string> = {
    slow: "chậm rãi lắng đọng",
    natural: "nhịp tự nhiên",
    lively: "nhịp sinh động",
  };
  const hints = [
    accentMap[params.regionalAccent || "bac_hanoi"] || "giọng tiếng Việt tự nhiên",
    paceMap[params.readingPace || "natural"] || "nhịp tự nhiên",
    softenEmotionDirective(params.emotion),
    params.batchLineCount && params.batchLineCount > 1
      ? "ngắt im lặng rõ khoảng 1 giây giữa các đoạn cách dòng trống"
      : "",
  ]
    .filter(Boolean)
    .join(", ");

  return `Hãy đọc tự nhiên bằng tiếng Việt (${hints}):\n${cleanText}`;
}

function extractInlineAudioData(response: {
  candidates?: Array<{
    content?: {
      parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
    };
  }>;
}): { data: string; mimeType?: string } | null {
  const parts = response.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    if (part?.inlineData?.data) {
      return { data: part.inlineData.data, mimeType: part.inlineData.mimeType };
    }
  }
  return null;
}

/**
 * Ensures any returned TTS audio payload (including raw 24kHz L16 PCM from
 * gemini-2.5-flash-preview-tts) is wrapped as a valid 44-byte RIFF/WAVE file
 * so browser playback, silence-valley splitting, and chapter WAV stitching work identically.
 */
function normalizeTtsAudioToWav(
  base64Data: string,
  mimeType?: string
): { audioBase64: string; mimeType: "audio/wav" } {
  const rawBuf = Buffer.from(base64Data, "base64");
  const isAlreadyWav =
    rawBuf.length >= 12 &&
    rawBuf.toString("ascii", 0, 4) === "RIFF" &&
    rawBuf.toString("ascii", 8, 12) === "WAVE";

  if (isAlreadyWav) {
    return { audioBase64: base64Data, mimeType: "audio/wav" };
  }

  // Parse sample rate from mimeType such as "audio/L16;codec=pcm;rate=24000"
  const rateMatch = typeof mimeType === "string" ? mimeType.match(/rate=(\d+)/i) : null;
  const sampleRate = rateMatch ? Math.max(8000, Math.min(96000, Number(rateMatch[1]))) : 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = rawBuf.length;

  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format = 1
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataSize, 40);

  const wavBuf = Buffer.concat([header, rawBuf]);
  return {
    audioBase64: wavBuf.toString("base64"),
    mimeType: "audio/wav",
  };
}

function resolveTtsModelOrder(
  preferredModel: ServerTtsPreference,
  characterTier: ServerCharacterTier
): ServerTtsModelId[] {
  const mainOrder: ServerTtsModelId[] = [
    "gemini-3.8-flash-lite-tts",
    "gemini-3.8-flash-tts",
    "gemini-3.1-flash-tts-preview",
    "gemini-2.5-flash-preview-tts",
  ];
  const supportingOrder: ServerTtsModelId[] = [
    "gemini-3.1-flash-tts-preview",
    "gemini-2.5-flash-preview-tts",
    "gemini-3.8-flash-lite-tts",
    "gemini-3.8-flash-tts",
  ];

  if (preferredModel === "auto") {
    return characterTier === "supporting" ? supportingOrder : mainOrder;
  }

  const fallbackPool =
    preferredModel === "gemini-2.5-flash-preview-tts" ||
    preferredModel === "gemini-3.1-flash-tts-preview"
      ? supportingOrder
      : mainOrder;

  return [preferredModel, ...fallbackPool.filter((m) => m !== preferredModel)];
}

async function generateTtsWithFailover(params: {
  text: string;
  stylePrompt: string;
  voiceName: ValidVoiceName;
  timeoutMs?: number;
  preferredModel?: ServerTtsPreference;
  characterTier?: ServerCharacterTier;
  strictModelLock?: boolean;
  regionalAccent?: string;
  emotion?: string;
  readingPace?: string;
  batchLineCount?: number;
}) {
  const effectiveTimeoutMs = params.timeoutMs ?? 28000;
  const preferredModel = normalizeTtsModelPreference(params.preferredModel);
  const characterTier = normalizeCharacterTier(params.characterTier);
  const strictLock = Boolean(params.strictModelLock);

  const callTtsModel = (
    model: ServerTtsModelId,
    timeoutMs: number,
    plainFallback = false
  ) => {
    const is38Family =
      model === "gemini-3.8-flash-lite-tts" || model === "gemini-3.8-flash-tts";

    if (is38Family) {
      const partPayload = plainFallback
        ? { text: sanitizeTextForPreviewTts(params.text) }
        : {
            text: params.text,
            speechMetadata: {
              style: params.stylePrompt,
            },
          };

      return withTimeout(
        ttsAi.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [partPayload],
            },
          ],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: params.voiceName },
              },
            },
          },
        }),
        timeoutMs,
        model
      );
    }

    // Gemini 3.1 / 2.5 preview TTS require v1beta (speechConfig is rejected on v1)
    // and do not accept speechMetadata; pass concise natural prompt text via ttsAi (v1beta).
    const previewPrompt = buildCompactPreviewTtsPrompt({
      text: params.text,
      regionalAccent: params.regionalAccent,
      emotion: params.emotion,
      readingPace: params.readingPace,
      batchLineCount: params.batchLineCount,
      plainOnly: plainFallback,
    });

    return withTimeout(
      ttsAi.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [{ text: previewPrompt }],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: params.voiceName },
            },
          },
        },
      }),
      timeoutMs,
      model
    );
  };

  const order = resolveTtsModelOrder(preferredModel, characterTier);

  const isInternal500Error = (err: unknown): boolean => {
    const e = err as { status?: number; code?: number; message?: string };
    const status = e?.status || e?.code;
    const msg = String(e?.message || err).toLowerCase();
    return status === 500 || msg.includes('"code":500') || msg.includes("internal");
  };

  let lastError: unknown;
  for (let i = 0; i < order.length; i++) {
    const model = order[i];
    const cooldown = getModelCooldown(model);
    if (cooldown) {
      // Under strictModelLock, if the locked model is in 429 quota cooldown, fail cleanly
      // instead of silently switching to a different model family that would shift voice timbre.
      if (strictLock && cooldown.reason !== "not_found") {
        const lockErr = new Error(
          cooldown.reason === "quota"
            ? `RESOURCE_EXHAUSTED: Mô hình ${model} đã tạm hết hạn mức (khóa cứng giữ đồng nhất giọng).`
            : `UNAVAILABLE: Mô hình ${model} đang bận tạm thời.`
        );
        (lockErr as { status?: number }).status = cooldown.reason === "quota" ? 429 : 503;
        throw lockErr;
      }
      continue;
    }
    try {
      let response;
      try {
        response = await withRetry(
          () => callTtsModel(model, effectiveTimeoutMs, false),
          strictLock ? 2 : 1
        );
      } catch (primaryErr) {
        // On Google AI HTTP 500 INTERNAL, retry once on the EXACT SAME model using a clean
        // simplified prompt (stripping vocal tags & heavy style wrappers) to preserve voice lock.
        if (isInternal500Error(primaryErr)) {
          await new Promise((resolve) => setTimeout(resolve, 900));
          response = await callTtsModel(model, effectiveTimeoutMs, true);
        } else {
          throw primaryErr;
        }
      }

      let inlineData = extractInlineAudioData(response);
      // If TTS returned finishReason=OTHER (0 audio bytes) due to style wrapper,
      // retry once on the EXACT same model with clean transcript-only text.
      if (!inlineData?.data) {
        response = await callTtsModel(model, effectiveTimeoutMs, true);
        inlineData = extractInlineAudioData(response);
      }
      if (!inlineData?.data) {
        const finishReason = response.candidates?.[0]?.finishReason || "UNKNOWN";
        throw new Error(`EMPTY_AUDIO_RESPONSE from ${model} (finishReason=${finishReason})`);
      }
      return { response, modelUsed: model };
    } catch (err) {
      lastError = err;
      const errMsg = String((err as { message?: string })?.message || err);
      const isEmptyAudio = errMsg.includes("EMPTY_AUDIO_RESPONSE");
      const isNotFound = isModelNotFoundTtsError(err);

      // Under strictModelLock, prevent cross-family voice drift on 429/503/500:
      // only allow failover if the preview model itself does not exist (404 / unsupported)
      if (strictLock && !isNotFound) {
        if (!isEmptyAudio) {
          markModelCooldown(model, err);
        }
        throw err;
      }

      if (!isEmptyAudio && !isFailoverEligibleTtsError(err)) {
        throw err;
      }
      if (!isEmptyAudio) {
        markModelCooldown(model, err);
      }
    }
  }

  // All TTS models are currently in cooldown or failed with quota/transient error
  if (lastError) {
    throw lastError;
  }
  const quotaErr = new Error("RESOURCE_EXHAUSTED: All TTS models in quota cooldown");
  (quotaErr as { status?: number }).status = 429;
  throw quotaErr;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "5mb" }));

  // Prevent proxies or browsers from caching /api/* responses
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Analyze raw story text into narrator + characters + expressive breathing segments
  // Supports passing existingCharacters so multi-episode projects keep consistent voices
  app.post("/api/stories/analyze", async (req, res) => {
    try {
      const creditLease = await precheckAiCredits(req, "analyze");
      const { rawText, title, author, readingPace, existingCharacters, episodeTitle } =
        req.body ?? {};
      if (typeof rawText !== "string" || rawText.trim().length < 10) {
        return res.status(400).json({
          error: "Vui lòng nhập nội dung truyện dài ít nhất 10 ký tự để hệ thống phân vai.",
        });
      }

      const trimmedText = rawText.trim().slice(0, 28000);
      const paceHint =
        readingPace === "slow"
          ? "chậm rãi, lắng đọng"
          : readingPace === "lively"
            ? "sinh động, nhanh nhẹn"
            : "tự nhiên, gần gũi";

      const validExisting = Array.isArray(existingCharacters)
        ? existingCharacters.filter(
            (c): c is {
              id: string;
              name: string;
              role: "narrator" | "character";
              gender?: "male" | "female";
              voiceName: ValidVoiceName;
              regionalAccent?: string;
              toneTag: string;
              voicePersona: string;
              inkColor: string;
              browserVoiceURI?: string;
              browserPitch?: number;
              browserRate?: number;
            } =>
              Boolean(
                c &&
                  typeof c === "object" &&
                  typeof c.id === "string" &&
                  typeof c.name === "string"
              )
          )
        : [];

      const existingCastInstruction =
        validExisting.length > 0
          ? `\n8. DỰ ÁN ĐÃ CÓ SẴN SỔ NHÂN VẬT DÙNG CHUNG SAU ĐÂY — BẮT BUỘC giữ nguyên đúng "id", "name", "voiceName" và chất giọng nếu nhân vật đó xuất hiện lại trong tập này (KHÔNG tạo bản sao trùng lặp):\n${validExisting
              .map(
                (c) =>
                  `   - id="${c.id}" | name="${c.name}" | role="${c.role}" | gender="${c.gender || ""}" | voiceName="${c.voiceName}" | tone="${c.toneTag}"`
              )
              .join("\n")}\n   Chỉ tạo thêm nhân vật mới với id khác hoàn toàn (ví dụ "char_ep_1", "char_ep_2"...) khi có nhân vật hoàn toàn mới lần đầu xuất hiện trong tập này.`
          : "";

      const systemInstruction = `Bạn là đạo diễn sách nói tiếng Việt chuyên nghiệp, am hiểu nhịp điệu ngôn ngữ và nghệ thuật kể chuyện truyền cảm.
Nhiệm vụ của bạn là đọc một văn bản truyện (hoặc một tập trong dự án truyện dài kỳ) và chuyển thể thành kịch bản đọc đa nhân vật thật tự nhiên như người thật đang kể chuyện.

Quy tắc bắt buộc:
1. KHÔNG cắt xén hay tóm tắt nội dung gốc. Giữ trọn vẹn từng câu văn, lời thoại của truyện gốc.
2. Luôn có nhân vật "narrator" (Người kể chuyện, role "narrator").
3. Nhận diện TẤT CẢ các nhân vật có lời thoại trong văn bản và đảm bảo mỗi nhân vật có hồ sơ riêng biệt.
4. Phân bổ giọng nền (voiceName) hợp lý và đa dạng giữa các nhân vật từ 5 giọng chuẩn:
   - "Charon": trầm ấm, dày dặn (hợp người kể nam điềm đạm, người lớn tuổi, đàn ông trưởng thành)
   - "Kore": dịu dàng, truyền cảm, tròn chữ (hợp người kể nữ ấm áp, phụ nữ dịu dàng)
   - "Fenrir": rắn rỏi, mạnh mẽ, có uy (hợp nhân vật nam cá tính, nghiêm nghị, hào sảng)
   - "Puck": tươi sáng, linh hoạt, hóm hỉnh (hợp thanh niên trẻ, nhân vật hoạt bát, tinh nghịch)
   - "Zephyr": thanh thoát, trong trẻo, nhẹ nhàng (hợp thiếu nữ, trẻ nhỏ, giọng nhẹ sâu lắng)
5. Với mỗi nhân vật mới, viết "voicePersona" thật cụ thể bằng tiếng Việt (tuổi tác, âm sắc, độ trầm bổng, kiểu nhấn nhá và cách lấy hơi đặc trưng) để giọng đọc nghe chân thực như người bình thường.
6. Tách văn bản thành các phân đoạn ("segments") theo đúng trình tự truyện:
   - Tách riêng phần dẫn chuyện (narrator) và từng câu thoại trực tiếp của từng nhân vật (bỏ dấu ngoặc kép thừa hoặc dấu gạch đầu dòng đầu câu thoại, giữ nguyên lời nói).
   - Nếu đoạn dẫn chuyện quá dài (> 130 từ), mới tách thành các đoạn hợp lý theo mạch ý; tránh tách vụn câu dẫn chuyện ngắn liên tiếp của cùng người kể để giọng đọc liền mạch và tiết kiệm lượt tạo giọng.
   - Chèn tự nhiên, tiết chế các ký hiệu biểu cảm vào trường "text" đúng chỗ con người thật sẽ lấy hơi hoặc bộc lộ cảm xúc:
     * <breath> : chèn trước câu dài, trước chỗ chuyển mạch cảm xúc hoặc giữa câu miêu tả lắng đọng (tối đa 1-2 lần mỗi đoạn, KHÔNG lạm dụng).
     * <sigh> : chỉ dùng khi nhân vật thực sự thở dài, buồn bã hoặc nuối tiếc.
     * <laugh> : chỉ dùng khi nhân vật cười khẽ hoặc bật cười.
     * <gasp> : chỉ dùng khi nhân vật giật mình, bất ngờ.
   - Điền "emotion": mô tả ngắn gọn (5–14 từ) cách nhấn nhá giọng cho đúng phân đoạn đó.
   - Điền "pauseAfterMs": phân nhịp nghỉ tự nhiên như sách nói thật:
     * Giữa các câu/đoạn ngắn nối tiếp nhau chỉ nghỉ rất gọn: 80–150 ms (cùng người kể ~100 ms, đổi lượt thoại ~150 ms).
     * CHỈ chèn khoảng nghỉ lấy hơi dài (650–800 ms) sau khoảng 1 phút đọc liên tục (tầm 150–170 từ) hoặc khi thực sự chuyển cảnh lớn. Không cho nghỉ dài sau mỗi đoạn ngắn.
7. Phong cách nhịp kể tổng thể người dùng mong muốn: ${paceHint}.${existingCastInstruction}`;

      const promptContents = `${title ? `Tên dự án truyện: ${title}\n` : ""}${episodeTitle ? `Tên tập đang xử lý: ${episodeTitle}\n` : ""}${author ? `Tác giả: ${author}\n` : ""}\nNội dung văn bản:\n${trimmedText}`;

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: "Tiêu đề ngắn gọn, hay cho câu chuyện hoặc tập truyện bằng tiếng Việt.",
          },
          author: {
            type: Type.STRING,
            description: "Tên tác giả nếu có trong văn bản, ngược lại để 'Bản thảo cá nhân'.",
          },
          summary: {
            type: Type.STRING,
            description: "Tóm tắt 1-2 câu ngắn giàu chất văn học.",
          },
          characters: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                name: { type: Type.STRING },
                role: {
                  type: Type.STRING,
                  description: "Chỉ nhận 'narrator' hoặc 'character'",
                },
                gender: {
                  type: Type.STRING,
                  enum: ["male", "female"],
                  description:
                    "Giới tính giọng nói của nhân vật ('male' cho nam, 'female' cho nữ) để phân loại chính xác khi tối ưu nhân vật phụ.",
                },
                voiceName: {
                  type: Type.STRING,
                  description: "Một trong 5 giọng: Kore, Puck, Charon, Fenrir, Zephyr",
                },
                toneTag: {
                  type: Type.STRING,
                  description: "2-4 từ tóm tắt sắc thái giọng, ví dụ: 'Trầm ấm, điềm đạm'",
                },
                voicePersona: {
                  type: Type.STRING,
                  description: "Mô tả chi tiết chất giọng, độ tuổi, nhịp lấy hơi bằng tiếng Việt.",
                },
              },
              required: ["id", "name", "role", "gender", "voiceName", "toneTag", "voicePersona"],
            },
          },
          segments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                characterId: { type: Type.STRING },
                text: {
                  type: Type.STRING,
                  description: "Lời đọc có thể kèm <breath>, <sigh>, <laugh>, <gasp> hợp lý.",
                },
                emotion: {
                  type: Type.STRING,
                  description: "Chỉ dẫn cảm xúc và cách nhấn nhá cho đoạn này.",
                },
                pauseAfterMs: {
                  type: Type.INTEGER,
                  description:
                    "Khoảng nghỉ sau đoạn: 80-160 ms cho các đoạn ngắn nối tiếp; 650-800 ms cho điểm lấy hơi dài sau mỗi ~1 phút đọc (~150-170 từ).",
                },
              },
              required: ["characterId", "text", "emotion", "pauseAfterMs"],
            },
          },
        },
        required: ["title", "author", "summary", "characters", "segments"],
      };

      const callAnalyzeModel = (model: TextModelId, timeoutMs: number) =>
        withTimeout(
          ai.models.generateContent({
            model,
            contents: promptContents,
            config: {
              systemInstruction,
              thinkingConfig: {
                thinkingLevel:
                  model === "gemini-3.5-flash-lite"
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
              responseMimeType: "application/json",
              responseSchema,
            },
          }),
          timeoutMs,
          model
        );

      let response;
      let lastErr: unknown;
      for (const model of TEXT_MODEL_ORDER) {
        if (isModelInCooldown(model)) continue;
        try {
          const isFallback = model === "gemini-3.5-flash-lite";
          response = isFallback
            ? await withRetry(() => callAnalyzeModel(model, 22000), 2)
            : await callAnalyzeModel(model, 15000);
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientUpstreamError(err)) {
            throw err;
          }
          markModelCooldown(model, err);
        }
      }

      if (!response) {
        throw lastErr || buildCooldownExhaustedError([...TEXT_MODEL_ORDER], "phân tích & phân vai");
      }

      const rawJson = (response.text ?? "").trim();
      if (!rawJson) {
        return res.status(502).json({ error: "AI không trả về dữ liệu phân vai. Vui lòng thử lại." });
      }

      const parsed = parseJsonSafely<Record<string, any>>(rawJson);
      const inkAccents = ["#1E3A8A", "#14532D", "#7C2D12", "#4C1D95", "#0F4C5C", "#78350F"];

      // Start with existing shared project characters preserved intact
      const mergedCharactersMap = new Map<
        string,
        {
          id: string;
          name: string;
          role: "narrator" | "character";
          gender?: "male" | "female";
          voiceName: ValidVoiceName;
          regionalAccent?: string;
          toneTag: string;
          voicePersona: string;
          inkColor: string;
          browserVoiceURI?: string;
          browserPitch?: number;
          browserRate?: number;
        }
      >();
      const nameToIdMap = new Map<string, string>();

      validExisting.forEach((c, idx) => {
        const entry = {
          id: c.id,
          name: c.name,
          role: c.role === "narrator" ? ("narrator" as const) : ("character" as const),
          ...(c.gender === "male" || c.gender === "female" ? { gender: c.gender } : {}),
          voiceName: normalizeVoice(c.voiceName),
          ...(c.regionalAccent ? { regionalAccent: c.regionalAccent } : {}),
          toneTag: c.toneTag || "Tự nhiên",
          voicePersona:
            c.voicePersona ||
            "Giọng nói tiếng Việt tự nhiên như người bình thường, rõ chữ và truyền cảm.",
          inkColor: c.inkColor || inkAccents[idx % inkAccents.length],
          ...(c.browserVoiceURI ? { browserVoiceURI: c.browserVoiceURI } : {}),
          ...(typeof c.browserPitch === "number" ? { browserPitch: c.browserPitch } : {}),
          ...(typeof c.browserRate === "number" ? { browserRate: c.browserRate } : {}),
        };
        mergedCharactersMap.set(entry.id, entry);
        nameToIdMap.set(entry.name.trim().toLowerCase(), entry.id);
      });

      const rawCharacters = Array.isArray(parsed.characters) ? parsed.characters : [];
      const remappedCharId = new Map<string, string>();

      rawCharacters.forEach(
        (
          c: {
            id?: string;
            name?: string;
            role?: string;
            gender?: string;
            voiceName?: string;
            toneTag?: string;
            voicePersona?: string;
          },
          idx: number
        ) => {
          const rawId = c.id || (idx === 0 ? "narrator" : `char_${Date.now()}_${idx}`);
          const cleanName = (c.name || (idx === 0 ? "Người kể chuyện" : `Nhân vật ${idx}`)).trim();
          const lowerName = cleanName.toLowerCase();

          // Reuse existing character if id or normalized name already exists in shared cast
          if (mergedCharactersMap.has(rawId)) {
            remappedCharId.set(rawId, rawId);
            return;
          }
          const matchedByName = nameToIdMap.get(lowerName);
          if (matchedByName) {
            remappedCharId.set(rawId, matchedByName);
            return;
          }
          if ((c.role === "narrator" || rawId === "narrator") && mergedCharactersMap.has("narrator")) {
            remappedCharId.set(rawId, "narrator");
            return;
          }

          const uniqueId = mergedCharactersMap.has(rawId)
            ? `${rawId}_${mergedCharactersMap.size + 1}`
            : rawId;
          const colorIdx = mergedCharactersMap.size % inkAccents.length;
          const normalizedVoice = normalizeVoice(c.voiceName);
          const resolvedGender: "male" | "female" =
            c.gender === "female" || c.gender === "male"
              ? c.gender
              : normalizedVoice === "Kore" || normalizedVoice === "Zephyr"
                ? "female"
                : "male";
          mergedCharactersMap.set(uniqueId, {
            id: uniqueId,
            name: cleanName,
            role: c.role === "narrator" || uniqueId === "narrator" ? "narrator" : "character",
            gender: resolvedGender,
            voiceName: normalizedVoice,
            toneTag: c.toneTag || "Tự nhiên",
            voicePersona:
              c.voicePersona ||
              "Giọng nói tiếng Việt tự nhiên như người bình thường, rõ chữ và truyền cảm.",
            inkColor: inkAccents[colorIdx],
          });
          nameToIdMap.set(lowerName, uniqueId);
          remappedCharId.set(rawId, uniqueId);
        }
      );

      if (!mergedCharactersMap.has("narrator")) {
        const hasAnyNarrator = Array.from(mergedCharactersMap.values()).some(
          (c) => c.role === "narrator"
        );
        if (!hasAnyNarrator) {
          const narrator = {
            id: "narrator",
            name: "Người kể chuyện",
            role: "narrator" as const,
            voiceName: "Charon" as ValidVoiceName,
            toneTag: "Trầm ấm, tự nhiên",
            voicePersona:
              "Giọng kể chuyện tiếng Việt trầm ấm, tự nhiên như người thật, biết lấy hơi nhẹ và nhấn nhá theo mạch cảm xúc.",
            inkColor: inkAccents[0],
          };
          const reordered = new Map([[narrator.id, narrator], ...mergedCharactersMap]);
          mergedCharactersMap.clear();
          reordered.forEach((v, k) => mergedCharactersMap.set(k, v));
        }
      }

      const normalizedCharacters = Array.from(mergedCharactersMap.values());
      const validCharIds = new Set(normalizedCharacters.map((c) => c.id));
      const fallbackCharId = normalizedCharacters[0]?.id || "narrator";

      const rawSegments = Array.isArray(parsed.segments) ? parsed.segments : [];
      const filteredRaw = rawSegments.filter(
        (s: { text?: string }) => typeof s?.text === "string" && s.text.trim().length > 0
      );

      // Enforce natural audiobook rhythm: crisp short pauses (~100-150ms) between
      // consecutive segments, and a full long breath (~700ms) every ~1 minute (~155 words).
      const wps = readingPace === "slow" ? 2.35 : readingPace === "lively" ? 3.05 : 2.7;
      const shortSameMs = readingPace === "slow" ? 140 : readingPace === "lively" ? 80 : 100;
      const shortSwitchMs = readingPace === "slow" ? 190 : readingPace === "lively" ? 120 : 150;
      const longBreathMs = readingPace === "slow" ? 850 : readingPace === "lively" ? 550 : 700;

      let elapsedSinceLongBreathSec = 0;
      const normalizedSegments = filteredRaw.map(
        (
          s: {
            characterId?: string;
            text: string;
            emotion?: string;
            pauseAfterMs?: number;
          },
          idx: number
        ) => {
          const resolvedCharId = s.characterId
            ? remappedCharId.get(s.characterId) || s.characterId
            : fallbackCharId;
          const safeCharId = validCharIds.has(resolvedCharId)
            ? resolvedCharId
            : fallbackCharId;
          const trimmedSegText = s.text.trim();
          const words = trimmedSegText
            .replace(/<(?:breath|sigh|laugh|gasp)>/gi, " ")
            .split(/\s+/)
            .filter(Boolean).length;
          elapsedSinceLongBreathSec += Math.max(1.0, words / wps);

          const nextRaw = filteredRaw[idx + 1] as { characterId?: string } | undefined;
          const nextCharId = nextRaw?.characterId
            ? remappedCharId.get(nextRaw.characterId) || nextRaw.characterId
            : undefined;
          const isLast = idx === filteredRaw.length - 1;

          let pauseAfterMs: number;
          if (isLast) {
            pauseAfterMs = 200;
          } else if (
            elapsedSinceLongBreathSec >= 65 ||
            (elapsedSinceLongBreathSec >= 52 &&
              /[.!?…»”"']$/.test(trimmedSegText) &&
              (safeCharId === "narrator" || nextCharId !== safeCharId))
          ) {
            pauseAfterMs = longBreathMs;
            elapsedSinceLongBreathSec = 0;
          } else {
            const switches = Boolean(nextCharId && nextCharId !== safeCharId);
            pauseAfterMs = switches ? shortSwitchMs : shortSameMs;
            if (/(?:\.\.\.|…|—)\s*$/.test(trimmedSegText)) {
              pauseAfterMs += 60;
            }
          }

          return {
            id: `seg_${Date.now()}_${idx}`,
            characterId: safeCharId,
            text: trimmedSegText,
            emotion: s.emotion?.trim() || "Tự nhiên, truyền cảm",
            pauseAfterMs,
          };
        }
      );

      const resolvedTitle =
        (episodeTitle && String(episodeTitle).trim()) ||
        (title && String(title).trim()) ||
        parsed.title ||
        "Bản thảo mới";

      await commitAiCreditDeduction(
        creditLease,
        `Phân tích truyện: ${resolvedTitle} (${normalizedSegments.length} đoạn)`,
        res
      );

      return res.json({
        title: resolvedTitle,
        author: (author && String(author).trim()) || parsed.author || "Bản thảo cá nhân",
        summary: parsed.summary || "",
        characters: normalizedCharacters,
        segments: normalizedSegments,
      });
    } catch (error) {
      return handleAiAuthOrGeminiError(error, res, mapGeminiError);
    }
  });

  // Use AI text model chain (gemini-helium -> gemini-4-hydrogen -> gemini-3.5-flash-lite)
  // to detect English words, foreign names, and acronyms and generate accurate Vietnamese TTS phonetic readings
  app.post("/api/stories/phonetic-english", async (req, res) => {
    try {
      const creditLease = await precheckAiCredits(req, "phonetic_dict");
      const { rawText } = req.body ?? {};
      if (typeof rawText !== "string" || rawText.trim().length < 3) {
        return res.status(400).json({
          error: "Nội dung tập quá ngắn để trích xuất từ tiếng Anh.",
        });
      }

      // Strip expressive audio cues and any accidental HTML-like tags before scanning
      const cleanedSource = rawText
        .replace(/<(?:breath|sigh|laugh|gasp)>/gi, " ")
        .replace(/<[^>]{1,24}>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 18000);

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          entries: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                term: {
                  type: Type.STRING,
                  description:
                    "Đúng nguyên văn từ tiếng Anh, thương hiệu, tên riêng nước ngoài hoặc từ viết tắt có mặt trong văn bản (KHÔNG thêm ký tự lạ hay thẻ HTML).",
                },
                ipa: {
                  type: Type.STRING,
                  description:
                    "Phiên âm IPA tiếng Anh chuẩn của từ đó để làm căn cứ đọc đúng âm (ví dụ: penthouse -> /ˈpɛnt.haʊs/, streamer -> /ˈstriː.mər/, Tefal -> /ˈtiː.fæl/).",
                },
                reading: {
                  type: Type.STRING,
                  description:
                    "Cách viết bằng âm tiết THUẦN TIẾNG VIỆT (tách bằng dấu cách, KHÔNG gạch nối) mô phỏng sát nhất âm IPA để giọng đọc tiếng Việt đọc lên nghe đúng nhất.",
                },
              },
              required: ["term", "ipa", "reading"],
            },
          },
        },
        required: ["entries"],
      };

      const systemInstruction = `Bạn là chuyên gia ngữ âm Anh–Việt chuyên viết phiên âm cho bộ đọc tiếng Việt (Vietnamese TTS).
Nhiệm vụ: Tìm TẤT CẢ các từ tiếng Anh, tên thương hiệu, tên riêng nước ngoài hoặc từ viết tắt tiếng Anh có thật trong văn bản, xác định phiên âm IPA chuẩn trước, rồi chuyển sang cách viết bằng âm tiết THUẦN TIẾNG VIỆT để khi giọng tiếng Việt đọc to sẽ nghe giống tiếng Anh nhất.

QUY TẮC BẮT BUỘC (rất quan trọng, sai một lỗi là giọng đọc sẽ bị ngọng):
1. "term" PHẢI sao chép ĐÚNG NGUYÊN VĂN phần chữ tiếng Anh có trong văn bản. Tuyệt đối KHÔNG tự thêm ký tự lạ, thẻ kiểu <div>, và KHÔNG gom chữ số đi kèm vào "term" (ví dụ với "GoPro Hero 13" hay "iPhone 16", chỉ phiên âm "GoPro Hero" -> "gô pờ rô hi rô", "iPhone" -> "ai phôn" để giọng Việt tự đọc số bằng tiếng Việt tự nhiên).
2. LUÔN xác định phát âm tiếng Anh thật ("ipa") trước khi viết "reading". TUYỆT ĐỐI KHÔNG đọc ghép từng chữ cái (ví dụ: penthouse phát âm là /ˈpɛnt.haʊs/ -> "pen hao", CẤM viết "pen thơ u"!).
3. KHÔNG dùng dấu gạch nối "-" trong "reading" — tách các âm tiết bằng DẤU CÁCH bình thường.
4. KHÔNG viết phụ âm đứng một mình kiểu "x tri mơ", "s tri mơ", "p rô" (vì giọng Việt sẽ đọc thành "ích", "ét", "pê"!). Với phụ âm cụm đầu st-/str-/sp-/sk-/pr-/br-/tr-/fl-, viết thành âm tiếng Việt đọc mượt:
   - streamer (/ˈstriː.mər/) -> "sờ trim mơ"
   - studio (/ˈstjuː.di.oʊ/) -> "sờ tu đi ô"
   - stress (/strɛs/) -> "sờ trét"
   - GoPro (/ˈɡoʊ.proʊ/) -> "gô pờ rô"
   - Hero (/ˈhɪə.roʊ/) -> "hi rô"
   - penthouse (/ˈpɛnt.haʊs/) -> "pen hao"
   - neon (/ˈniː.ɒn/) -> "nê ông"
   - Tefal (/ˈtiː.fæl/) -> "tê phan"
   - deadline (/ˈdɛd.laɪn/) -> "đét lai"
   - email (/ˈiː.meɪl/) -> "i meo"
   - coffee (/ˈkɒf.i/) -> "cóp phi"
   - CEO -> "xi i ô"
   - iPhone -> "ai phôn"
   - YouTube -> "du túp"
   - TikTok -> "tích tốc"
   - Facebook -> "phây búc"
   - New York -> "niu oóc"
5. TUYỆT ĐỐI KHÔNG để lọt các chữ cái tiếng Anh không có trong tiếng Việt (f, j, w, z) hoặc phụ âm cuối không đọc được trong tiếng Việt (-l, -r, -s, -d, -b, -k, -v, -x) vào trong "reading":
   - Chữ "f" -> "ph" (Tefal -> "tê phan", KHÔNG viết "Tê-fal")
   - Âm cuối "-l" -> "-n" hoặc "-o" (Tefal -> "tê phan", email -> "i meo", hotel -> "hô teo")
   - Âm cuối "-k" -> "-c" (TikTok -> "tích tốc", Facebook -> "phây búc")
   - Âm cuối "-s/-se/-ce" -> bỏ hoặc chuyển nhẹ (penthouse -> "pen hao", office -> "óp phít")
6. Chỉ liệt kê từ tiếng Anh / ngoại lai thực sự có trong văn bản. Nếu không có, trả về mảng rỗng [].`;

      const callPhoneticModel = (
        model: TextModelId,
        timeoutMs: number
      ) =>
        withTimeout(
          ai.models.generateContent({
            model,
            contents: `Văn bản cần quét:\n${cleanedSource}`,
            config: {
              systemInstruction,
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.LOW,
              },
              responseMimeType: "application/json",
              responseSchema,
            },
          }),
          timeoutMs,
          model
        );

      let response;
      let lastErr: unknown;
      for (const model of TEXT_MODEL_ORDER) {
        if (isModelInCooldown(model)) continue;
        try {
          response = await withRetry(() => callPhoneticModel(model, 22000), 1);
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientUpstreamError(err)) throw err;
          markModelCooldown(model, err);
        }
      }

      if (!response) {
        throw lastErr || buildCooldownExhaustedError([...TEXT_MODEL_ORDER], "phiên âm tiếng Anh");
      }

      const rawJson = (response.text ?? "").trim();
      const parsed = rawJson
        ? parseJsonSafely<{ entries?: any[] }>(rawJson)
        : { entries: [] };
      const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];

      const lowerSource = cleanedSource.toLowerCase();

      const sanitizeVietnameseReading = (raw: string): string => {
        return raw
          .replace(/[-_–—/]+/g, " ")
          .replace(/[<>()[\]{}"]/g, "")
          .replace(/\b([xs])\s+/gi, "sờ ")
          .replace(/\bf/gi, "ph")
          .replace(/\bw/gi, "u")
          .replace(/\bz/gi, "d")
          .replace(/\bj/gi, "gi")
          .replace(/([aàáạảãăằắặẳẵâầấậẩẫeèéẹẻẽêềếệểễiìíịỉĩoòóọỏõôồốộổỗơờớợởỡuùúụủũưừứựửữyỳýỵỷỹ])l\b/gi, "$1n")
          .replace(/\s+/g, " ")
          .trim();
      };

      const seen = new Set<string>();
      const entries = rawEntries
        .filter(
          (e: { term?: string; reading?: string }) =>
            typeof e?.term === "string" &&
            typeof e?.reading === "string" &&
            e.term.trim().length > 0 &&
            e.reading.trim().length > 0
        )
        .map((e: { term: string; reading: string }) => ({
          term: e.term.replace(/<[^>]*>/g, "").trim(),
          reading: sanitizeVietnameseReading(e.reading),
        }))
        .filter((e: { term: string; reading: string }) => {
          if (!e.term || !e.reading) return false;
          // Guard against hallucinated terms that do not actually appear in source text
          if (!lowerSource.includes(e.term.toLowerCase())) return false;
          const key = e.term.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

      await commitAiCreditDeduction(
        creditLease,
        `Tạo từ điển phiên âm Anh–Việt (${entries.length} từ)`,
        res
      );

      return res.json({ entries });
    } catch (error) {
      return handleAiAuthOrGeminiError(error, res, mapGeminiError);
    }
  });

  // Fast AI text scanner: suggests natural sound effects (ambience + one-shot foley) for episode segments
  // Uses fast text model (zero TTS quota spent!).
  app.post("/api/stories/suggest-sfx", async (req, res) => {
    try {
      const creditLease = await precheckAiCredits(req, "suggest_sfx");
      const { segments } = req.body ?? {};
      const validSegments: Array<{ id: string; text: string }> = Array.isArray(segments)
        ? segments
            .filter(
              (s): s is { id: string; text: string } =>
                Boolean(
                  s &&
                    typeof s.id === "string" &&
                    typeof s.text === "string" &&
                    s.text.trim().length > 0
                )
            )
            .slice(0, 120)
        : [];

      if (validSegments.length === 0) {
        return res.json({ suggestions: [] });
      }

      const ALL_SFX_IDS = [
        // Nature & Weather (8)
        "rain",
        "wind",
        "ocean_waves",
        "stream",
        "birds",
        "night",
        "fire",
        "thunder",
        // Daily Life (9)
        "door",
        "door_creak",
        "door_knock",
        "door_lock",
        "footsteps",
        "phone_ring",
        "message_ding",
        "clock_tick",
        "dishes_clink",
        // Action & Drama (12)
        "crash",
        "glass",
        "splash",
        "punch",
        "kick_impact",
        "slap",
        "body_fall",
        "bone_crack",
        "sword_clash",
        "gunshot",
        "explosion",
        "heartbeat",
        // Horror & Historical (22)
        "crow",
        "wolf_howl",
        "temple_bell",
        "horse_gallop",
        "war_drum",
        "eerie_whisper",
        "horror_scream",
        "ghost_laugh",
        "monster_roar",
        "midnight_bell",
        "chain_drag",
        "night_windchime",
        "heavy_breathing",
        "wall_knock",
        "horror_jumpscare",
        "creepy_musicbox",
        "corpse_scratch",
        "ghost_child_laugh",
        "dark_drone",
        "floorboard_creak",
        "whispering_voices",
        "grave_digging",
        // Transport & Spaces (5)
        "car_horn",
        "car_brake",
        "train_horn",
        "traffic",
        "cafe_crowd",
      ];
      const VALID_SFX_IDS = new Set(ALL_SFX_IDS);
      const AMBIENCE_IDS = new Set([
        "rain",
        "wind",
        "ocean_waves",
        "stream",
        "birds",
        "night",
        "fire",
        "eerie_whisper",
        "night_windchime",
        "heavy_breathing",
        "creepy_musicbox",
        "dark_drone",
        "whispering_voices",
        "traffic",
        "cafe_crowd",
      ]);

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          suggestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                segmentId: { type: Type.STRING },
                sfxId: {
                  type: Type.STRING,
                  enum: ALL_SFX_IDS,
                },
                timing: {
                  type: Type.STRING,
                  enum: ["start", "middle", "end"],
                },
                level: {
                  type: Type.STRING,
                  enum: ["soft", "medium", "strong"],
                },
              },
              required: ["segmentId", "sfxId", "timing", "level"],
            },
          },
        },
        required: ["suggestions"],
      };

      const systemInstruction = `Bạn là đạo diễn âm thanh kịch truyền thanh tiếng Việt. Hãy đọc danh sách các đoạn truyện và CHỈ chọn ra những đoạn thực sự có miêu tả âm thanh rõ ràng, từ tượng thanh hoặc không gian môi trường sống động để gắn 1 hiệu ứng tiếng động phù hợp nhất cho mỗi đoạn đó.

Kho 56 hiệu ứng được phép dùng (chọn đúng mã sfxId):
1. THIÊN NHIÊN & THỜI TIẾT:
- "rain" (nền): mưa rơi, mưa rào ào ào, mưa tầm tã, hạt mưa lộp độp
- "thunder" (nhấn): sấm chớp, sét đánh, tiếng sấm rền ầm ầm
- "wind" (nền): gió rít, bão tố, gió thổi ào ạt
- "ocean_waves" (nền): sóng biển rì rào, bãi biển, gió biển
- "stream" (nền): suối chảy róc rách, khe nước trong rừng
- "birds" (nền): chim hót ban mai, buổi sáng yên bình, vườn cây
- "night" (nền): đêm khuya tĩnh mịch, tiếng dế kêu, rừng đêm
- "fire" (nền): lửa trại, bếp lửa cháy tí tách, đám cháy

2. ĐỜI SỐNG & SINH HOẠT (nhấn):
- "door": đóng sầm cửa mạnh, sập cửa
- "door_creak": cửa gỗ mở cọt kẹt, bản lề kẽo kẹt
- "door_knock": tiếng gõ cửa cốc cốc
- "door_lock": tiếng tra/bấm khóa cửa cạch
- "footsteps": bước chân lộp cộp, chạy vội, đi trên sàn/sỏi
- "phone_ring": chuông điện thoại reo reng reng
- "message_ding": tiếng tin nhắn / thông báo ting ting
- "clock_tick": đồng hồ tích tắc trong không gian yên tĩnh
- "dishes_clink": đặt tách trà, chạm ly, chén bát va chạm

3. HÀNH ĐỘNG & KỊCH TÍNH (nhấn):
- "crash": tiếng rầm, uỳnh, va chạm mạnh, đổ sập, đập bàn
- "glass": kính vỡ, chén/cốc vỡ choang
- "splash": nước tạt, rơi tõm xuống sông/ao
- "punch": cú đấm trúng đích, đánh cận chiến
- "kick_impact": cú đá mạnh, tung cước đá văng đối thủ
- "slap": cái tát vang kêu chát vào mặt
- "body_fall": quật ngã, ngã rầm/huỵch mạnh xuống sàn đất
- "bone_crack": tiếng xương gãy, bẻ khớp kêu rắc khô khốc
- "sword_clash": đao kiếm va loảng xoảng, rút kiếm giao tranh
- "gunshot": tiếng súng nổ đoàng
- "explosion": tiếng nổ lớn, bom nổ rung chuyển
- "heartbeat": tim đập thình thịch, hồi hộp căng thẳng tột độ

4. KINH DỊ & CỔ TRANG:
- "crow" (nhấn): tiếng quạ kêu quác quác rợn người
- "wolf_howl" (nhấn): tiếng sói hú đêm khuya vọng từ rừng
- "temple_bell" (nhấn): tiếng chuông chùa ngân boong cổ kính
- "horse_gallop" (nhấn): vó ngựa phi dồn dập, kỵ binh
- "war_drum" (nhấn): trống trận thúc giục hào hùng
- "eerie_whisper" (nền): gió rít u ám, không gian ma mị rùng rợn
- "horror_scream" (nhấn): tiếng hét thất thanh kinh hoàng trong đêm
- "ghost_laugh" (nhấn): tiếng cười ma quái khanh khách rợn gáy
- "monster_roar" (nhấn): tiếng quái vật/ác thú gầm rú gào thét dữ tợn
- "midnight_bell" (nhấn): tiếng chuông đồng hồ điểm 0 giờ nửa đêm
- "chain_drag" (nhấn): tiếng xích sắt kéo lê loảng xoảng trên sàn đá
- "night_windchime" (nền): tiếng chuông gió đêm khuya ngân lanh canh lạnh lẽo
- "heavy_breathing" (nền): tiếng thở dốc gấp gáp đầy hoảng loạn, hồi hộp
- "wall_knock" (nhấn): tiếng gõ tường/gõ vách chậm rãi rợn người lúc đêm
- "horror_jumpscare" (nhấn): nhát hù thót tim, giật mình đột ngột khi bóng ma áp sát
- "creepy_musicbox" (nền): hộp nhạc cũ kỹ lạc điệu vang chậm rãi đầy ám ảnh
- "corpse_scratch" (nhấn): tiếng móng tay cào sột soạt ngoài cửa gỗ hoặc nắp quan tài
- "ghost_child_laugh" (nhấn): tiếng cười trẻ con khúc khích rùng rợn trong nhà vắng
- "dark_drone" (nền): âm trầm u ám ngột ngạt, điềm gở hoặc tà khí nặng nề
- "floorboard_creak" (nhấn): tiếng ván sàn gỗ hoặc bậc cầu thang kẽo kẹt giữa đêm
- "whispering_voices" (nền): tiếng nhiều giọng thì thầm ma quái vang quanh tai
- "grave_digging" (nhấn): tiếng cuốc xẻng đào đất giữa nghĩa địa đêm khuya

5. GIAO THÔNG & KHÔNG GIAN:
- "car_horn" (nhấn): tiếng còi xe bíp mạnh
- "car_brake" (nhấn): xe phanh gấp rít lốp két một tiếng
- "train_horn" (nhấn): tiếng còi tàu hỏa/tàu thủy hú dài
- "traffic" (nền): tiếng xe cộ đường phố đông đúc
- "cafe_crowd" (nền): quán xá, quán cà phê, nhà hàng, đám đông trò chuyện rì rầm

Quy tắc quan trọng:
1. TIẾT CHẾ & CHÍNH XÁC: Mỗi đoạn chỉ gắn tối đa 1 sfxId phù hợp nhất; không gắn bừa bãi cho đoạn hội thoại bình thường không có tiếng động/không gian nổi bật.
2. Với nhóm nhấn (one-shot), chọn timing thật đúng ngữ cảnh: "start" nếu tiếng động mở đầu câu, "middle" nếu ở giữa câu, "end" nếu tiếng động xảy ra ở cuối câu. Với nhóm nền (ambience), đặt timing="start".
3. Chọn level phù hợp: "soft" cho nền êm/xa, "medium" cho phần lớn tình huống, "strong" cho tiếng nổ/sấm/va chạm/hét cực mạnh.
4. Giữ đúng chính xác segmentId được cung cấp.`;

      const numberedLines = validSegments
        .map((s) => `[${s.id}] ${s.text.replace(/\s+/g, " ").trim().slice(0, 320)}`)
        .join("\n");

      const callModel = (
        model: TextModelId,
        timeoutMs: number
      ) =>
        withTimeout(
          ai.models.generateContent({
            model,
            contents: `Danh sách đoạn kịch bản:\n${numberedLines}`,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema,
            },
          }),
          timeoutMs,
          model
        );

      let response;
      let lastErr: unknown;
      for (const model of TEXT_MODEL_ORDER) {
        if (isModelInCooldown(model)) continue;
        try {
          response = await withRetry(() => callModel(model, 24000), 1);
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientUpstreamError(err)) throw err;
          markModelCooldown(model, err);
        }
      }

      if (!response) {
        throw lastErr || buildCooldownExhaustedError([...TEXT_MODEL_ORDER], "gợi ý tiếng động");
      }

      const rawJson = (response.text ?? "").trim();
      const parsed = rawJson
        ? parseJsonSafely<{ suggestions?: Array<Record<string, any>> }>(rawJson)
        : { suggestions: [] };
      const validIds = new Set(validSegments.map((s) => s.id));
      const seenSeg = new Set<string>();
      const rawList = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
      const suggestions: Array<{
        segmentId: string;
        sfx: {
          sfxId: string;
          mode: "ambience" | "oneshot";
          timing: "start" | "middle" | "end";
          level: "soft" | "medium" | "strong";
        };
      }> = [];

      for (const item of rawList) {
        if (
          typeof item?.segmentId !== "string" ||
          !validIds.has(item.segmentId) ||
          seenSeg.has(item.segmentId) ||
          typeof item?.sfxId !== "string" ||
          !VALID_SFX_IDS.has(item.sfxId)
        ) {
          continue;
        }
        seenSeg.add(item.segmentId);
        const isAmb = AMBIENCE_IDS.has(item.sfxId);
        const rawTiming = item.timing;
        const timing: "start" | "middle" | "end" = isAmb
          ? "start"
          : rawTiming === "start" || rawTiming === "middle" || rawTiming === "end"
            ? rawTiming
            : "middle";
        const rawLevel = item.level;
        const level: "soft" | "medium" | "strong" =
          rawLevel === "soft" || rawLevel === "medium" || rawLevel === "strong"
            ? rawLevel
            : "medium";
        suggestions.push({
          segmentId: item.segmentId,
          sfx: {
            sfxId: item.sfxId,
            mode: isAmb ? "ambience" : "oneshot",
            timing,
            level,
          },
        });
      }

      await commitAiCreditDeduction(
        creditLease,
        `Gợi ý hiệu ứng tiếng động (${suggestions.length} đoạn)`,
        res
      );

      return res.json({ suggestions });
    } catch (error) {
      return handleAiAuthOrGeminiError(error, res, mapGeminiError);
    }
  });

  // Synthesize a single expressive story segment using multi-tier Gemini TTS (3.8 / 3.1 / 2.5)
  app.post("/api/tts/synthesize", async (req, res) => {
    try {
      const creditLease = await precheckAiCredits(req, "tts");
      const {
        text,
        voiceName,
        characterName,
        characterRole,
        voicePersona,
        regionalAccent,
        emotion,
        readingPace,
        englishMode,
        ttsModel,
        characterTier,
        strictModelLock,
      } = req.body ?? {};

      if (typeof text !== "string" || text.trim().length === 0) {
        return res.status(400).json({ error: "Đoạn văn bản cần đọc không được để trống." });
      }

      const resolvedVoice = normalizeVoice(voiceName);
      const stylePrompt = buildLockedVoiceStylePrompt({
        characterName,
        characterRole,
        voicePersona,
        regionalAccent,
        emotion,
        readingPace,
        englishMode,
      });

      const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
      const timeoutMs = Math.min(60000, Math.max(26000, 16000 + wordCount * 75));

      const { response, modelUsed } = await generateTtsWithFailover({
        text: text.trim(),
        stylePrompt,
        voiceName: resolvedVoice,
        timeoutMs,
        preferredModel: normalizeTtsModelPreference(ttsModel),
        characterTier: normalizeCharacterTier(characterTier),
        strictModelLock: Boolean(strictModelLock),
        regionalAccent,
        emotion,
        readingPace,
      });

      const inlineData = extractInlineAudioData(response);
      const base64Audio = inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({
          error: "Không nhận được dữ liệu âm thanh từ Gemini TTS. Vui lòng thử lại.",
        });
      }

      const normalizedWav = normalizeTtsAudioToWav(base64Audio, inlineData?.mimeType);

      await commitAiCreditDeduction(
        creditLease,
        `Tạo giọng AI: ${String(characterName || "Người kể").slice(0, 40)}`,
        res
      );

      return res.json({
        audioBase64: normalizedWav.audioBase64,
        mimeType: normalizedWav.mimeType,
        modelUsed,
      });
    } catch (error) {
      return handleAiAuthOrGeminiError(error, res, mapGeminiError);
    }
  });

  // Synthesize multiple non-consecutive segments of the SAME character in ONE unified TTS take
  // to lock voice identity 100% and dramatically reduce API calls.
  app.post("/api/tts/synthesize-character-batch", async (req, res) => {
    try {
      const creditLease = await precheckAiCredits(req, "tts_batch");
      const {
        lines,
        voiceName,
        characterName,
        characterRole,
        voicePersona,
        regionalAccent,
        emotions,
        readingPace,
        englishMode,
        ttsModel,
        characterTier,
        strictModelLock,
      } = req.body ?? {};

      const cleanLines: string[] = Array.isArray(lines)
        ? lines
            .filter((l): l is string => typeof l === "string" && l.trim().length > 0)
            .map((l) => ensureLineTerminalPunctuation(l))
        : [];

      if (cleanLines.length === 0) {
        return res.status(400).json({ error: "Danh sách câu cần tạo giọng không được để trống." });
      }

      const resolvedVoice = normalizeVoice(voiceName);

      // Summarize light baseline emotional tone without letting extreme adjectives distort voice timbre
      const mildEmotions: string[] = Array.isArray(emotions)
        ? Array.from(
            new Set(
              emotions
                .filter((e): e is string => typeof e === "string" && e.trim().length > 0)
                .map((e) => e.trim())
            )
          ).slice(0, 2)
        : [];

      const stylePrompt = buildLockedVoiceStylePrompt({
        characterName,
        characterRole,
        voicePersona,
        regionalAccent,
        emotion: mildEmotions.join("; "),
        readingPace,
        englishMode,
        batchLineCount: cleanLines.length,
      });

      const combinedScript = cleanLines.join("\n\n");
      const wordCount = combinedScript.split(/\s+/).filter(Boolean).length;
      const timeoutMs = Math.min(68000, Math.max(30000, 18000 + wordCount * 85));

      const { response, modelUsed } = await generateTtsWithFailover({
        text: combinedScript,
        stylePrompt,
        voiceName: resolvedVoice,
        timeoutMs,
        preferredModel: normalizeTtsModelPreference(ttsModel),
        characterTier: normalizeCharacterTier(characterTier),
        strictModelLock: Boolean(strictModelLock),
        regionalAccent,
        emotion: mildEmotions.join("; "),
        readingPace,
        batchLineCount: cleanLines.length,
      });

      const inlineData = extractInlineAudioData(response);
      const base64Audio = inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({
          error: "Không nhận được dữ liệu âm thanh đồng loạt từ Gemini TTS. Vui lòng thử lại.",
        });
      }

      const normalizedWav = normalizeTtsAudioToWav(base64Audio, inlineData?.mimeType);

      await commitAiCreditDeduction(
        creditLease,
        `Tạo giọng gom (${cleanLines.length} câu): ${String(characterName || "Nhân vật").slice(0, 40)}`,
        res
      );

      return res.json({
        audioBase64: normalizedWav.audioBase64,
        mimeType: normalizedWav.mimeType,
        lineCount: cleanLines.length,
        modelUsed,
      });
    } catch (error) {
      return handleAiAuthOrGeminiError(error, res, mapGeminiError);
    }
  });

  // Synthesize paired uncached lines from 2 characters in ONE unified multi-speaker TTS call
  // so editing or generating minor/multiple characters doesn't waste separate 1-line API calls.
  app.post("/api/tts/synthesize-multi-batch", async (req, res) => {
    try {
      const creditLease = await precheckAiCredits(req, "tts_batch");
      const {
        items,
        speakers,
        readingPace,
        englishMode,
        ttsModel,
        strictModelLock,
      } = req.body ?? {};

      const validItems: Array<{
        text: string;
        speakerKey: "S1" | "S2";
        emotion: string;
      }> = Array.isArray(items)
        ? items
            .filter(
              (it): it is { text: string; speakerKey?: string; emotion?: string } =>
                Boolean(it && typeof it.text === "string" && it.text.trim().length > 0)
            )
            .map((it) => ({
              text: ensureLineTerminalPunctuation(it.text),
              speakerKey: it.speakerKey === "S2" ? "S2" : "S1",
              emotion: typeof it.emotion === "string" ? it.emotion.trim() : "",
            }))
        : [];

      const validSpeakers: Array<{
        speakerKey: "S1" | "S2";
        voiceName: ValidVoiceName;
        characterName: string;
        characterRole: "narrator" | "character";
        voicePersona: string;
        regionalAccent?: string;
      }> = Array.isArray(speakers)
        ? speakers
            .slice(0, 2)
            .map((sp, idx) => ({
              speakerKey: sp?.speakerKey === "S2" || idx === 1 ? "S2" : "S1",
              voiceName: normalizeVoice(sp?.voiceName),
              characterName: String(sp?.characterName || `Nhân vật ${idx + 1}`).slice(0, 60),
              characterRole: sp?.characterRole === "narrator" ? "narrator" : "character",
              voicePersona: String(sp?.voicePersona || "").slice(0, 240),
              regionalAccent: typeof sp?.regionalAccent === "string" ? sp.regionalAccent : "bac_hanoi",
            }))
        : [];

      if (validItems.length === 0 || validSpeakers.length < 2) {
        return res.status(400).json({
          error: "Cần ít nhất 2 nhân vật và danh sách câu thoại hợp lệ để gộp lượt đa giọng.",
        });
      }

      const s1 = validSpeakers.find((s) => s.speakerKey === "S1") || validSpeakers[0];
      const s2 = validSpeakers.find((s) => s.speakerKey === "S2") || validSpeakers[1];

      const speakerVoiceConfigs = [
        {
          speaker: "S1",
          voiceConfig: { prebuiltVoiceConfig: { voiceName: s1.voiceName } },
        },
        {
          speaker: "S2",
          voiceConfig: { prebuiltVoiceConfig: { voiceName: s2.voiceName } },
        },
      ];

      const multiModels: ServerTtsModelId[] = [
        "gemini-3.1-flash-tts-preview",
        "gemini-2.5-flash-preview-tts",
        "gemini-3.8-flash-tts",
      ];
      const preferred = normalizeTtsModelPreference(ttsModel);
      const modelOrder: ServerTtsModelId[] =
        preferred !== "auto" && multiModels.includes(preferred)
          ? [preferred, ...multiModels.filter((m) => m !== preferred)]
          : multiModels;

      const totalWords = validItems.reduce(
        (sum, it) => sum + it.text.split(/\s+/).filter(Boolean).length,
        0
      );
      const timeoutMs = Math.min(68000, Math.max(30000, 18000 + totalWords * 85));
      const strictLock = Boolean(strictModelLock);

      const styleFor = (
        sp: typeof s1,
        emotion: string
      ) =>
        buildLockedVoiceStylePrompt({
          characterName: sp.characterName,
          characterRole: sp.characterRole,
          voicePersona: sp.voicePersona,
          regionalAccent: sp.regionalAccent,
          emotion,
          readingPace,
          englishMode,
        });

      const callMultiModel = (
        model: ServerTtsModelId,
        plainFallback = false
      ) => {
        if (model === "gemini-3.8-flash-tts") {
          const parts = validItems.map((it) => {
            const sp = it.speakerKey === "S2" ? s2 : s1;
            const clean = plainFallback ? sanitizeTextForPreviewTts(it.text) : it.text;
            if (plainFallback) {
              return {
                text: `${it.speakerKey}: ${clean}`,
                speechMetadata: { speaker: it.speakerKey },
              };
            }
            return {
              text: `${it.speakerKey}: ${clean}`,
              speechMetadata: {
                speaker: it.speakerKey,
                style: `${styleFor(sp, it.emotion)} Ngắt nghỉ rõ khoảng 0.9 giây sau mỗi lượt thoại.`,
              },
            };
          });

          return withTimeout(
            ttsAi.models.generateContent({
              model,
              contents: [{ role: "user", parts }],
              config: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  multiSpeakerVoiceConfig: { speakerVoiceConfigs },
                },
              },
            }),
            timeoutMs,
            model
          );
        }

        const paceNote =
          readingPace === "slow"
            ? "chậm rãi"
            : readingPace === "lively"
              ? "sinh động"
              : "tự nhiên";
        const headerHint = plainFallback
          ? "Read the following Vietnamese dialogue naturally with a 0.9s silent pause between lines:"
          : `Đọc đối thoại tiếng Việt tự nhiên (${paceNote}, S1=${s1.characterName}, S2=${s2.characterName}; dừng im lặng rõ khoảng 0.9 giây giữa mỗi dòng cách nhau, không đọc tên nhãn S1/S2):`;

        const scriptLines = validItems
          .map((it) => {
            const clean = sanitizeTextForPreviewTts(it.text);
            return `${it.speakerKey}: ${clean}`;
          })
          .join("\n\n");

        return withTimeout(
          ttsAi.models.generateContent({
            model,
            contents: [{ role: "user", parts: [{ text: `${headerHint}\n${scriptLines}` }] }],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                multiSpeakerVoiceConfig: { speakerVoiceConfigs },
              },
            },
          }),
          timeoutMs,
          model
        );
      };

      const isInternal500Error = (err: unknown): boolean => {
        const e = err as { status?: number; code?: number; message?: string };
        const status = e?.status || e?.code;
        const msg = String(e?.message || err).toLowerCase();
        return status === 500 || msg.includes('"code":500') || msg.includes("internal");
      };

      let chosenResponse: Awaited<ReturnType<typeof callMultiModel>> | null = null;
      let chosenModel: ServerTtsModelId | null = null;
      let lastError: unknown;

      for (const model of modelOrder) {
        const cooldown = getModelCooldown(model);
        if (cooldown) {
          if (strictLock && cooldown.reason !== "not_found") {
            const lockErr = new Error(
              cooldown.reason === "quota"
                ? `RESOURCE_EXHAUSTED: Mô hình ${model} đã tạm hết hạn mức.`
                : `UNAVAILABLE: Mô hình ${model} đang bận tạm thời.`
            );
            (lockErr as { status?: number }).status = cooldown.reason === "quota" ? 429 : 503;
            throw lockErr;
          }
          continue;
        }
        try {
          let response;
          try {
            response = await withRetry(
              () => callMultiModel(model, false),
              strictLock ? 2 : 1
            );
          } catch (primaryErr) {
            if (isInternal500Error(primaryErr)) {
              await new Promise((resolve) => setTimeout(resolve, 900));
              response = await callMultiModel(model, true);
            } else {
              throw primaryErr;
            }
          }

          let inlineData = extractInlineAudioData(response);
          if (!inlineData?.data) {
            response = await callMultiModel(model, true);
            inlineData = extractInlineAudioData(response);
          }
          if (!inlineData?.data) {
            throw new Error(`EMPTY_AUDIO_RESPONSE from ${model}`);
          }
          chosenResponse = response;
          chosenModel = model;
          break;
        } catch (err) {
          lastError = err;
          const errMsg = String((err as { message?: string })?.message || err);
          const isEmpty = errMsg.includes("EMPTY_AUDIO_RESPONSE");
          const isNotFound = isModelNotFoundTtsError(err);
          if (strictLock && !isNotFound) {
            if (!isEmpty) markModelCooldown(model, err);
            throw err;
          }
          if (!isEmpty && !isFailoverEligibleTtsError(err)) {
            throw err;
          }
          if (!isEmpty) markModelCooldown(model, err);
        }
      }

      if (!chosenResponse || !chosenModel) {
        throw lastError || buildCooldownExhaustedError(modelOrder, "tạo giọng đa nhân vật");
      }

      const inlineData = extractInlineAudioData(chosenResponse);
      const base64Audio = inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({
          error: "Không nhận được dữ liệu âm thanh gộp đa nhân vật từ Gemini TTS.",
        });
      }

      const normalizedWav = normalizeTtsAudioToWav(base64Audio, inlineData?.mimeType);

      await commitAiCreditDeduction(
        creditLease,
        `Gộp đa nhân vật (${validItems.length} câu): ${s1.characterName} + ${s2.characterName}`.slice(0, 64),
        res
      );

      return res.json({
        audioBase64: normalizedWav.audioBase64,
        mimeType: normalizedWav.mimeType,
        lineCount: validItems.length,
        modelUsed: chosenModel,
      });
    } catch (error) {
      return handleAiAuthOrGeminiError(error, res, mapGeminiError);
    }
  });

  // Preview a character's voice design with a short expressive Vietnamese line using the same voice lock
  app.post("/api/tts/preview-voice", async (req, res) => {
    try {
      const creditLease = await precheckAiCredits(req, "tts");
      const {
        characterName,
        voiceName,
        voicePersona,
        regionalAccent,
        sampleText,
        ttsModel,
        characterTier,
        strictModelLock,
      } = req.body ?? {};
      const resolvedVoice = normalizeVoice(voiceName);
      const previewLine =
        typeof sampleText === "string" && sampleText.trim().length > 0
          ? sampleText.trim()
          : `Xin chào, tôi là ${characterName || "người kể chuyện"}. <breath> Hãy nghe thử xem giọng đọc và âm sắc vùng miền này có hợp với câu chuyện của bạn không nhé.`;

      const stylePrompt = buildLockedVoiceStylePrompt({
        characterName,
        characterRole: "character",
        voicePersona,
        regionalAccent,
        emotion: "Tự nhiên, truyền cảm",
        readingPace: "natural",
      });

      const { response, modelUsed } = await generateTtsWithFailover({
        text: previewLine,
        stylePrompt,
        voiceName: resolvedVoice,
        preferredModel: normalizeTtsModelPreference(ttsModel),
        characterTier: normalizeCharacterTier(characterTier),
        strictModelLock: Boolean(strictModelLock),
        regionalAccent,
        emotion: "Tự nhiên, truyền cảm",
        readingPace: "natural",
      });

      const inlineData = extractInlineAudioData(response);
      if (!inlineData?.data) {
        return res.status(502).json({ error: "Không thể tạo âm thanh thử giọng lúc này." });
      }

      const normalizedWav = normalizeTtsAudioToWav(inlineData.data, inlineData.mimeType);

      await commitAiCreditDeduction(
        creditLease,
        `Nghe thử giọng AI: ${String(characterName || "Nhân vật").slice(0, 40)}`,
        res
      );

      return res.json({
        audioBase64: normalizedWav.audioBase64,
        mimeType: normalizedWav.mimeType,
        modelUsed,
      });
    } catch (error) {
      return handleAiAuthOrGeminiError(error, res, mapGeminiError);
    }
  });

  // Unlimited free fallback TTS endpoint for downloadable episode audio when Gemini TTS quota is exhausted
  app.post("/api/tts/free-audio", async (req, res) => {
    try {
      const { chunks } = req.body ?? {};
      const rawChunks: Array<{ text: string; lang: "vi" | "en" }> = Array.isArray(chunks)
        ? chunks
            .filter(
              (c): c is { text: string; lang?: string } =>
                Boolean(c && typeof c.text === "string" && c.text.trim().length > 0)
            )
            .map((c) => ({
              text: c.text.trim(),
              lang: c.lang === "en" ? ("en" as const) : ("vi" as const),
            }))
        : [];

      if (rawChunks.length === 0) {
        return res.status(400).json({ error: "Không có nội dung văn bản để tạo tệp âm thanh." });
      }

      // Split each chunk into <= 170-character pieces along punctuation/word boundaries
      const splitForGoogleTts = (text: string, maxLen = 170): string[] => {
        const cleaned = text
          .replace(/<(?:breath|sigh|laugh|gasp)>/gi, ", ")
          .replace(/\s+/g, " ")
          .trim();
        if (!cleaned) return [];
        if (cleaned.length <= maxLen) return [cleaned];

        const pieces: string[] = [];
        let remaining = cleaned;
        while (remaining.length > maxLen) {
          let splitAt = -1;
          // Prefer splitting at sentence/clause punctuation
          for (let i = maxLen; i >= Math.floor(maxLen * 0.45); i--) {
            if (/[.!?;,…]/.test(remaining[i])) {
              splitAt = i + 1;
              break;
            }
          }
          if (splitAt === -1) {
            splitAt = remaining.lastIndexOf(" ", maxLen);
          }
          if (splitAt <= 0) {
            splitAt = maxLen;
          }
          const part = remaining.slice(0, splitAt).trim();
          if (part) pieces.push(part);
          remaining = remaining.slice(splitAt).trim();
        }
        if (remaining) pieces.push(remaining);
        return pieces;
      };

      const fetchMp3Part = async (partText: string, lang: "vi" | "en"): Promise<Buffer> => {
        const tl = lang === "en" ? "en" : "vi";
        const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(
          partText
        )}&tl=${tl}&client=tw-ob`;
        const response = await withTimeout(
          fetch(url, {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            },
          }),
          12000,
          "free-tts"
        );
        if (!response.ok) {
          throw new Error(`Free TTS returned HTTP ${response.status}`);
        }
        const ab = await response.arrayBuffer();
        return Buffer.from(ab);
      };

      const mp3Buffers: Buffer[] = [];
      for (const chunk of rawChunks) {
        const parts = splitForGoogleTts(chunk.text);
        for (const part of parts) {
          const buf = await withRetry(() => fetchMp3Part(part, chunk.lang), 1);
          if (buf.length > 0) {
            mp3Buffers.push(buf);
          }
        }
      }

      if (mp3Buffers.length === 0) {
        return res.status(502).json({ error: "Không thể tạo dữ liệu âm thanh dự phòng lúc này." });
      }

      const combined = Buffer.concat(mp3Buffers);
      return res.json({
        audioBase64: combined.toString("base64"),
        mimeType: "audio/mpeg",
      });
    } catch {
      return res.status(502).json({
        error: "Không thể tạo tệp âm thanh dự phòng lúc này. Vui lòng thử lại sau vài giây.",
      });
    }
  });

  // Generate late-night radio intro & closing outro scripts for an episode (no spoilers)
  app.post("/api/stories/generate-radio-wrap", async (req, res) => {
    try {
      const creditLease = await precheckAiCredits(req, "suggest_sfx");
      const {
        storyTitle,
        episodeTitle,
        author,
        summary,
        openingExcerpt,
        tone,
        narratorName,
      } = req.body ?? {};

      const cleanStoryTitle =
        typeof storyTitle === "string" ? storyTitle.trim().slice(0, 120) : "";
      const cleanEpTitle =
        typeof episodeTitle === "string" ? episodeTitle.trim().slice(0, 120) : "";
      const cleanAuthor =
        typeof author === "string" ? author.trim().slice(0, 80) : "";
      const cleanSummary =
        typeof summary === "string" ? summary.trim().slice(0, 600) : "";
      const cleanExcerpt =
        typeof openingExcerpt === "string"
          ? openingExcerpt.trim().slice(0, 2600)
          : "";
      const cleanNarrator =
        typeof narratorName === "string" && narratorName.trim()
          ? narratorName.trim().slice(0, 60)
          : "Người kể chuyện";

      if (!cleanStoryTitle && !cleanExcerpt) {
        return res.status(400).json({
          error: "Cần có tên truyện hoặc nội dung tập để AI viết lời dẫn.",
        });
      }

      const toneGuide =
        tone === "mystery_hook"
          ? "BÍ ẨN GỢI MỞ: Giọng trầm tĩnh, khơi gợi sự tò mò nhẹ nhàng như lời kể chuyện đêm khuya bí ẩn, giữ cảm giác hồi hộp nhưng tinh tế."
          : tone === "nostalgic_calm"
            ? "SÂU LẮNG HOÀI NIỆM: Giọng dịu êm, lắng đọng, gợi cảm xúc bình yên và ký ức như đang thủ thỉ bên ánh đèn vàng."
            : "ẤM ÁP RADIO ĐÊM: Giọng ấm áp, gần gũi, thân tình như phát thanh viên chương trình đọc truyện đêm khuya.";

      const systemInstruction = `Bạn là biên tập viên kịch bản radio/podcast đọc truyện đêm khuya tiếng Việt.
Nhiệm vụ của bạn là viết CHỈ 2 đoạn lời dẫn ngắn để người kể chuyện ("${cleanNarrator}") đọc ở ĐẦU tập và CUỐI tập.

Phong cách yêu cầu: ${toneGuide}

Quy tắc bắt buộc:
1. Lời mở đầu ("introText"): dài 35–65 từ tiếng Việt tự nhiên, dễ đọc thành tiếng.
   - Mở bằng lời chào đêm khuya ấm áp (ví dụ: "Chào bạn đã ghé lại trong không gian đọc truyện đêm nay...").
   - Giới thiệu tên truyện và tên tập (nếu có).
   - Kèm 1 câu gợi mở không khí thật tinh tế, TUYỆT ĐỐI KHÔNG tiết lộ tình tiết bất ngờ, cú twist hay kết cục của tập.
   - Khép bằng một nhịp dẫn nhẹ vào câu chuyện.
2. Lời kết tập ("outroText"): dài 30–55 từ tiếng Việt tự nhiên, lắng đọng.
   - Cảm ơn người nghe đã nán lại lắng nghe tập truyện.
   - Gợi nhẹ dư âm cảm xúc hoặc hẹn gặp lại ở tập sau (không hỏi quá nhiều).
   - Chúc ngủ ngon thật dịu dàng.
3. Không chèn dấu ngoặc vuông, không ghi chú nhạc nền, không dùng ký hiệu sân khấu hay emoji. Viết văn xuôi liền mạch, có thể dùng dấu phẩy và dấu ba chấm vừa phải để người đọc lấy hơi tự nhiên.
4. Trả về đúng định dạng JSON theo schema.`;

      const promptInput = [
        cleanStoryTitle ? `Tên truyện: ${cleanStoryTitle}` : "",
        cleanEpTitle ? `Tên tập: ${cleanEpTitle}` : "",
        cleanAuthor ? `Tác giả: ${cleanAuthor}` : "",
        cleanSummary ? `Tóm tắt bối cảnh: ${cleanSummary}` : "",
        cleanExcerpt ? `Trích đoạn mở đầu & bối cảnh tập:\n${cleanExcerpt}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const callRadioWrapModel = (model: TextModelId, timeoutMs: number) =>
        withTimeout(
          ai.interactions.create({
            model,
            input: promptInput,
            system_instruction: systemInstruction,
            store: false,
            generation_config: { thinking_level: "low" },
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: {
                type: "object",
                properties: {
                  introText: {
                    type: "string",
                    description:
                      "Lời mở đầu radio đêm khuya 35-65 từ tiếng Việt, không tiết lộ tình tiết.",
                  },
                  outroText: {
                    type: "string",
                    description:
                      "Lời kết tập radio đêm khuya 30-55 từ tiếng Việt, cảm ơn và chúc ngủ ngon.",
                  },
                  moodTag: {
                    type: "string",
                    description: "Cụm từ ngắn 2-4 từ mô tả không khí tập truyện.",
                  },
                },
                required: ["introText", "outroText", "moodTag"],
              },
            },
          }),
          timeoutMs,
          model
        );

      let interaction;
      let lastErr: unknown;
      for (const model of TEXT_MODEL_ORDER) {
        if (isModelInCooldown(model)) continue;
        try {
          interaction = await withRetry(() => callRadioWrapModel(model, 22000), 1);
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientUpstreamError(err)) throw err;
          markModelCooldown(model, err);
        }
      }

      if (!interaction) {
        throw (
          lastErr ||
          buildCooldownExhaustedError([...TEXT_MODEL_ORDER], "lời dẫn mở đầu & kết tập")
        );
      }

      const rawJson = (interaction.output_text ?? "").trim();
      if (!rawJson) {
        return res.status(502).json({
          error: "AI chưa trả về lời dẫn hợp lệ. Vui lòng thử lại sau giây lát.",
        });
      }

      const parsed = parseJsonSafely<{
        introText?: string;
        outroText?: string;
        moodTag?: string;
      }>(rawJson);

      const sanitizeSpeechLine = (val: unknown) =>
        typeof val === "string"
          ? val
              .replace(/\[[^\]]*\]/g, "")
              .replace(/\([^)]*nhạc[^)]*\)/gi, "")
              .replace(/\s+/g, " ")
              .trim()
          : "";

      const introText = sanitizeSpeechLine(parsed.introText);
      const outroText = sanitizeSpeechLine(parsed.outroText);
      const moodTag = sanitizeSpeechLine(parsed.moodTag).slice(0, 48);

      if (!introText || !outroText) {
        return res.status(502).json({
          error: "Nội dung lời dẫn trả về chưa đầy đủ. Vui lòng bấm tạo lại.",
        });
      }

      await commitAiCreditDeduction(
        creditLease,
        `Viết lời dẫn radio đêm: ${(cleanEpTitle || cleanStoryTitle).slice(0, 36)}`,
        res
      );

      return res.json({ introText, outroText, moodTag });
    } catch (error) {
      return handleAiAuthOrGeminiError(error, res, mapGeminiError);
    }
  });

  // Ensure unmatched /api/* routes always return JSON instead of HTML SPA fallback
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Không tìm thấy đường dẫn API yêu cầu." });
  });

  // Global JSON error handler for /api/* (e.g. body-parser / payload limit errors)
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith("/api")) {
        const mapped = mapGeminiError(err);
        return res.status(mapped.status).json({ error: mapped.message });
      }
      return next(err);
    }
  );

  // Mount Vite middleware in development or serve static dist in production
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Thanh Van server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
