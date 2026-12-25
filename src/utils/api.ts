import {
  Character,
  EnglishHandlingMode,
  PronunciationEntry,
  ReadingPace,
  RegionalAccent,
  ScriptSegment,
  SegmentSfx,
  TtsCharacterTier,
  TtsModelPreference,
  VoiceName,
} from "../types";
import { splitTextForAnalysis } from "./estimator";
import { consolidateEpisodeMinorCharacters } from "./castOptimizer";
import { auth } from "../firebase";

export interface AnalyzeStoryResponse {
  title: string;
  author: string;
  summary: string;
  characters: Character[];
  segments: ScriptSegment[];
  mergedMinorCount?: number;
}

export class QuotaExceededError extends Error {
  status = 429;
  code = "QUOTA_EXCEEDED";
  constructor(message: string) {
    super(message);
    this.name = "QuotaExceededError";
  }
}

export class AuthRequiredError extends Error {
  status = 401;
  code = "AUTH_REQUIRED";
  constructor(message: string) {
    super(message);
    this.name = "AuthRequiredError";
  }
}

export class InsufficientCreditsError extends Error {
  status = 402;
  code = "INSUFFICIENT_CREDITS";
  credits?: number;
  requiredCredits?: number;
  constructor(message: string, credits?: number, requiredCredits?: number) {
    super(message);
    this.name = "InsufficientCreditsError";
    this.credits = credits;
    this.requiredCredits = requiredCredits;
  }
}

export class AccountSuspendedError extends Error {
  status = 403;
  code = "ACCOUNT_SUSPENDED";
  constructor(message: string) {
    super(message);
    this.name = "AccountSuspendedError";
  }
}

class RetryableHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "RetryableHttpError";
    this.status = status;
  }
}

async function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchJsonWithRetry(
  url: string,
  body: unknown,
  fallbackError: string,
  signal?: AbortSignal,
  maxRetries = 2
): Promise<Record<string, unknown>> {
  let lastError: unknown;
  let forceRefreshToken = false;
  const requiresAuthToken =
    url.startsWith("/api/") && url !== "/api/tts/free-audio";

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };

      if (requiresAuthToken && auth.currentUser) {
        try {
          const token = await auth.currentUser.getIdToken(forceRefreshToken);
          forceRefreshToken = false;
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
        } catch {
          // Proceed; server will respond with 401 if token is unavailable
        }
      }

      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal,
      });

      const isTransientStatus =
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504;

      const rawText = await res.text();
      let data: Record<string, unknown>;
      try {
        const parsed = rawText ? JSON.parse(rawText) : null;
        if (!parsed || typeof parsed !== "object") {
          throw new Error("Non-object JSON");
        }
        data = parsed as Record<string, unknown>;
      } catch {
        throw new RetryableHttpError(
          res.status === 200
            ? "Máy chủ vừa khởi động lại để cập nhật phiên bản mới. Vui lòng thử lại sau 2 giây hoặc tải lại trang."
            : `Máy chủ đang bận hoặc vừa khởi động lại (HTTP ${res.status}). Vui lòng thử lại sau giây lát.`,
          res.status || 503
        );
      }

      if (!res.ok) {
        const msg =
          (typeof data.error === "string" && data.error) || fallbackError;
        const code = typeof data.code === "string" ? data.code : "";

        if (res.status === 401 || code === "AUTH_REQUIRED" || code === "AUTH_EXPIRED" || code === "AUTH_INVALID") {
          if (auth.currentUser && code === "AUTH_EXPIRED" && attempt === 0) {
            forceRefreshToken = true;
            continue;
          }
          window.dispatchEvent(
            new CustomEvent("thanhvan:auth-required", { detail: { message: msg } })
          );
          throw new AuthRequiredError(msg);
        }

        if (res.status === 402 || code === "INSUFFICIENT_CREDITS") {
          const credits = typeof data.credits === "number" ? data.credits : undefined;
          const requiredCredits =
            typeof data.requiredCredits === "number" ? data.requiredCredits : undefined;
          window.dispatchEvent(
            new CustomEvent("thanhvan:credits-exhausted", {
              detail: { message: msg, credits, requiredCredits },
            })
          );
          throw new InsufficientCreditsError(msg, credits, requiredCredits);
        }

        if (res.status === 403 && code === "ACCOUNT_SUSPENDED") {
          throw new AccountSuspendedError(msg);
        }

        if (res.status === 429 || code === "QUOTA_EXCEEDED") {
          // Do not loop retries on daily quota exhaustion — fail fast so caller can fall back to browser voice
          throw new QuotaExceededError(msg);
        }
        if (isTransientStatus) {
          throw new RetryableHttpError(msg, res.status);
        }
        throw new Error(msg);
      }

      return data;
    } catch (err) {
      if (
        (err as Error)?.name === "AbortError" ||
        err instanceof QuotaExceededError ||
        err instanceof AuthRequiredError ||
        err instanceof InsufficientCreditsError ||
        err instanceof AccountSuspendedError
      ) {
        throw err;
      }
      lastError = err;
      const isRetryable =
        err instanceof RetryableHttpError || err instanceof TypeError;
      if (isRetryable && attempt < maxRetries) {
        await sleepWithSignal(1100 * (attempt + 1), signal);
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(fallbackError);
}

export async function analyzeStoryApi(
  payload: {
    rawText: string;
    title?: string;
    author?: string;
    readingPace: ReadingPace;
    episodeTitle?: string;
    existingCharacters?: Character[];
  },
  signal?: AbortSignal
): Promise<AnalyzeStoryResponse> {
  const data = await fetchJsonWithRetry(
    "/api/stories/analyze",
    payload,
    "Không thể phân tích truyện. Vui lòng thử lại.",
    signal,
    2
  );

  if (
    !Array.isArray(data.characters) ||
    data.characters.length === 0 ||
    !Array.isArray(data.segments) ||
    data.segments.length === 0
  ) {
    throw new Error(
      "Dữ liệu phân vai trả về chưa đầy đủ. Vui lòng thử phân tích lại."
    );
  }

  return data as unknown as AnalyzeStoryResponse;
}

// Silently splits long episodes into ~460-word chunks, preserves shared project
// characters across chunks, and reports chunk-level progress for smooth UI updates.
export async function analyzeEpisodeWithChunking(params: {
  rawText: string;
  title?: string;
  author?: string;
  readingPace: ReadingPace;
  episodeTitle?: string;
  existingCharacters?: Character[];
  signal?: AbortSignal;
  onChunkStart?: (chunkIndex: number, totalChunks: number) => void;
  onChunkComplete?: (chunkIndex: number, totalChunks: number, durationMs: number) => void;
}): Promise<AnalyzeStoryResponse> {
  const chunks = splitTextForAnalysis(params.rawText);
  const priorEpisodeCharacterIds = new Set<string>(
    (params.existingCharacters || []).map((c) => c.id)
  );
  let runningCharacters: Character[] = params.existingCharacters
    ? [...params.existingCharacters]
    : [];
  const allSegments: ScriptSegment[] = [];
  let resolvedTitle = params.episodeTitle || params.title || "";
  let resolvedAuthor = params.author || "";
  let resolvedSummary = "";

  for (let i = 0; i < chunks.length; i++) {
    if (params.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    params.onChunkStart?.(i, chunks.length);
    const t0 = Date.now();
    const res = await analyzeStoryApi(
      {
        rawText: chunks[i],
        title: params.title,
        author: params.author,
        readingPace: params.readingPace,
        episodeTitle: params.episodeTitle,
        existingCharacters:
          runningCharacters.length > 0 ? runningCharacters : undefined,
      },
      params.signal
    );
    const dt = Date.now() - t0;

    runningCharacters = res.characters;
    if (!resolvedTitle && res.title) resolvedTitle = res.title;
    if (!resolvedAuthor && res.author) resolvedAuthor = res.author;
    if (!resolvedSummary && res.summary) resolvedSummary = res.summary;

    // Ensure unique segment IDs across merged chunks
    res.segments.forEach((seg, segIdx) => {
      allSegments.push({
        ...seg,
        id: `seg_${Date.now()}_${i}_${segIdx}_${Math.random().toString(36).slice(2, 5)}`,
      });
    });

    params.onChunkComplete?.(i, chunks.length, dt);
  }

  // After merging ALL chunks of the episode, consolidate newly introduced 1-segment
  // minor characters into shared Supporting Male / Supporting Female roles to save TTS API calls,
  // while preserving Narrator, characters from prior chapters, and roles appearing >= 2 times.
  const consolidated = consolidateEpisodeMinorCharacters({
    characters: runningCharacters,
    segments: allSegments,
    protectedCharacterIds: priorEpisodeCharacterIds,
    minSegments: 2,
  });

  return {
    title: resolvedTitle || "Bản thảo mới",
    author: resolvedAuthor || "Bản thảo cá nhân",
    summary: resolvedSummary,
    characters: consolidated.characters,
    segments: consolidated.segments,
    mergedMinorCount: consolidated.mergedCount,
  };
}

export async function generatePhoneticDictApi(
  rawText: string
): Promise<PronunciationEntry[]> {
  const data = await fetchJsonWithRetry(
    "/api/stories/phonetic-english",
    { rawText },
    "Không thể nhờ AI tạo phiên âm tiếng Anh lúc này.",
    undefined,
    2
  );
  if (!Array.isArray(data.entries)) return [];
  return data.entries
    .filter(
      (e): e is PronunciationEntry =>
        Boolean(
          e &&
            typeof e === "object" &&
            typeof (e as PronunciationEntry).term === "string" &&
            typeof (e as PronunciationEntry).reading === "string"
        )
    )
    .map((e) => ({ term: e.term.trim(), reading: e.reading.trim() }))
    .filter((e) => e.term.length > 0 && e.reading.length > 0);
}

export async function suggestEpisodeSfxApi(
  segments: Array<{ id: string; text: string }>
): Promise<Array<{ segmentId: string; sfx: SegmentSfx }>> {
  const data = await fetchJsonWithRetry(
    "/api/stories/suggest-sfx",
    { segments },
    "Không thể nhờ AI gợi ý hiệu ứng tiếng động lúc này.",
    undefined,
    2
  );
  if (!Array.isArray(data.suggestions)) return [];
  return data.suggestions.filter(
    (item): item is { segmentId: string; sfx: SegmentSfx } =>
      Boolean(
        item &&
          typeof item === "object" &&
          typeof (item as { segmentId?: string }).segmentId === "string" &&
          (item as { sfx?: SegmentSfx }).sfx &&
          typeof (item as { sfx: SegmentSfx }).sfx.sfxId === "string"
      )
  );
}

export async function generateRadioWrapApi(payload: {
  storyTitle: string;
  episodeTitle: string;
  author?: string;
  summary?: string;
  openingExcerpt: string;
  tone: "midnight_warm" | "mystery_hook" | "nostalgic_calm";
  narratorName?: string;
}): Promise<{ introText: string; outroText: string; moodTag: string }> {
  const data = await fetchJsonWithRetry(
    "/api/stories/generate-radio-wrap",
    payload,
    "Không thể nhờ AI viết lời dẫn mở đầu và kết tập lúc này.",
    undefined,
    1
  );
  const introText = typeof data.introText === "string" ? data.introText.trim() : "";
  const outroText = typeof data.outroText === "string" ? data.outroText.trim() : "";
  const moodTag = typeof data.moodTag === "string" ? data.moodTag.trim() : "";
  if (!introText || !outroText) {
    throw new Error("Lời dẫn AI trả về chưa đầy đủ. Vui lòng thử tạo lại.");
  }
  return { introText, outroText, moodTag };
}

export async function synthesizeSegmentApi(
  payload: {
    text: string;
    voiceName: VoiceName;
    characterName: string;
    characterRole: "narrator" | "character";
    voicePersona: string;
    regionalAccent?: RegionalAccent;
    emotion: string;
    readingPace: ReadingPace;
    englishMode?: EnglishHandlingMode;
    ttsModel?: TtsModelPreference;
    characterTier?: TtsCharacterTier;
    strictModelLock?: boolean;
  },
  signal?: AbortSignal
): Promise<{ audioBase64: string; mimeType: string; modelUsed?: string }> {
  const data = await fetchJsonWithRetry(
    "/api/tts/synthesize",
    payload,
    "Không thể tạo âm thanh cho đoạn này.",
    signal,
    2
  );
  if (typeof data.audioBase64 !== "string" || !data.audioBase64) {
    throw new Error("Không nhận được dữ liệu âm thanh hợp lệ. Vui lòng thử lại.");
  }
  return {
    audioBase64: data.audioBase64,
    mimeType: typeof data.mimeType === "string" ? data.mimeType : "audio/wav",
    modelUsed: typeof data.modelUsed === "string" ? data.modelUsed : undefined,
  };
}

export async function synthesizeCharacterBatchApi(
  payload: {
    lines: string[];
    voiceName: VoiceName;
    characterName: string;
    characterRole: "narrator" | "character";
    voicePersona: string;
    regionalAccent?: RegionalAccent;
    emotions?: string[];
    readingPace: ReadingPace;
    englishMode?: EnglishHandlingMode;
    ttsModel?: TtsModelPreference;
    characterTier?: TtsCharacterTier;
    strictModelLock?: boolean;
  },
  signal?: AbortSignal
): Promise<{ audioBase64: string; mimeType: string; lineCount: number; modelUsed?: string }> {
  const data = await fetchJsonWithRetry(
    "/api/tts/synthesize-character-batch",
    payload,
    "Không thể tạo âm thanh đồng loạt cho nhân vật này.",
    signal,
    2
  );
  if (typeof data.audioBase64 !== "string" || !data.audioBase64) {
    throw new Error(
      "Không nhận được dữ liệu âm thanh đồng loạt hợp lệ. Vui lòng thử lại."
    );
  }
  return {
    audioBase64: data.audioBase64,
    mimeType: typeof data.mimeType === "string" ? data.mimeType : "audio/wav",
    lineCount:
      typeof data.lineCount === "number" ? data.lineCount : payload.lines.length,
    modelUsed: typeof data.modelUsed === "string" ? data.modelUsed : undefined,
  };
}

export async function synthesizeMultiSpeakerBatchApi(
  payload: {
    items: Array<{
      text: string;
      speakerKey: "S1" | "S2";
      emotion?: string;
    }>;
    speakers: Array<{
      speakerKey: "S1" | "S2";
      voiceName: VoiceName;
      characterName: string;
      characterRole: "narrator" | "character";
      voicePersona: string;
      regionalAccent?: RegionalAccent;
    }>;
    readingPace: ReadingPace;
    englishMode?: EnglishHandlingMode;
    ttsModel?: TtsModelPreference;
    strictModelLock?: boolean;
  },
  signal?: AbortSignal
): Promise<{ audioBase64: string; mimeType: string; lineCount: number; modelUsed?: string }> {
  const data = await fetchJsonWithRetry(
    "/api/tts/synthesize-multi-batch",
    payload,
    "Không thể gộp tạo âm thanh đa nhân vật lúc này.",
    signal,
    1
  );
  if (typeof data.audioBase64 !== "string" || !data.audioBase64) {
    throw new Error(
      "Không nhận được dữ liệu âm thanh gộp đa nhân vật hợp lệ."
    );
  }
  return {
    audioBase64: data.audioBase64,
    mimeType: typeof data.mimeType === "string" ? data.mimeType : "audio/wav",
    lineCount:
      typeof data.lineCount === "number" ? data.lineCount : payload.items.length,
    modelUsed: typeof data.modelUsed === "string" ? data.modelUsed : undefined,
  };
}

export async function previewVoiceApi(payload: {
  characterName: string;
  voiceName: VoiceName;
  voicePersona: string;
  regionalAccent?: RegionalAccent;
  sampleText?: string;
  ttsModel?: TtsModelPreference;
  characterTier?: TtsCharacterTier;
  strictModelLock?: boolean;
}): Promise<{ audioBase64: string; mimeType: string; modelUsed?: string }> {
  const data = await fetchJsonWithRetry(
    "/api/tts/preview-voice",
    payload,
    "Không thể phát thử giọng nhân vật.",
    undefined,
    1
  );
  if (typeof data.audioBase64 !== "string" || !data.audioBase64) {
    throw new Error("Không nhận được âm thanh thử giọng hợp lệ.");
  }
  return {
    audioBase64: data.audioBase64,
    mimeType: typeof data.mimeType === "string" ? data.mimeType : "audio/wav",
    modelUsed: typeof data.modelUsed === "string" ? data.modelUsed : undefined,
  };
}

export async function synthesizeFreeAudioApi(
  chunks: Array<{ text: string; lang: "vi" | "en" }>
): Promise<{ audioBase64: string; mimeType: string }> {
  const data = await fetchJsonWithRetry(
    "/api/tts/free-audio",
    { chunks },
    "Không thể tạo tệp âm thanh dự phòng.",
    undefined,
    2
  );
  if (typeof data.audioBase64 !== "string" || !data.audioBase64) {
    throw new Error("Không nhận được dữ liệu âm thanh dự phòng hợp lệ.");
  }
  return {
    audioBase64: data.audioBase64,
    mimeType: typeof data.mimeType === "string" ? data.mimeType : "audio/mpeg",
  };
}
