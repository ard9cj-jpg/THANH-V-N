import { Character, Episode, ReadingPace, ScriptSegment, Story } from "../types";
import { SAMPLE_STORIES } from "../data/sampleStories";

const STORIES_KEY = "thanh_van_stories_v1";
const DB_NAME = "thanh_van_audio_cache_v1";
const STORE_NAME = "clips";

const DEFAULT_NARRATOR: Character = {
  id: "narrator",
  name: "Người kể chuyện",
  role: "narrator",
  voiceName: "Kore",
  toneTag: "Dịu dàng, tự nhiên",
  voicePersona:
    "Giọng kể chuyện tiếng Việt tự nhiên như người bình thường, có lấy hơi nhẹ và nhấn nhá truyền cảm.",
  inkColor: "#1E3A8A",
};

function sanitizeSegments(
  rawSegments: unknown,
  rawText: string | undefined,
  prefix: string,
  validCharIds: Set<string>,
  fallbackCharId: string
): ScriptSegment[] {
  if (Array.isArray(rawSegments) && rawSegments.length > 0) {
    const cleaned = rawSegments
      .filter((s): s is ScriptSegment =>
        Boolean(s && typeof s === "object" && typeof (s as ScriptSegment).text === "string")
      )
      .map((s, idx) => ({
        id: typeof s.id === "string" && s.id ? s.id : `seg_${prefix}_${idx}`,
        characterId: validCharIds.has(s.characterId) ? s.characterId : fallbackCharId,
        text: s.text,
        emotion: typeof s.emotion === "string" ? s.emotion : "Tự nhiên, truyền cảm",
        pauseAfterMs: Number.isFinite(Number(s.pauseAfterMs))
          ? Number(s.pauseAfterMs)
          : 420,
      }));
    if (cleaned.length > 0) return cleaned;
  }

  if (typeof rawText === "string" && rawText.trim().length > 0) {
    return rawText
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((text, idx) => ({
        id: `seg_${prefix}_${idx}`,
        characterId: fallbackCharId,
        text,
        emotion: "Tự nhiên, truyền cảm",
        pauseAfterMs: 420,
      }));
  }

  return [];
}

function sanitizeStory(input: unknown): Story | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Partial<Story> & {
    segments?: ScriptSegment[];
    rawText?: string;
  };
  if (typeof raw.id !== "string" || !raw.id) return null;

  const characters: Character[] =
    Array.isArray(raw.characters) && raw.characters.length > 0
      ? raw.characters.filter(
          (c): c is Character =>
            Boolean(
              c &&
                typeof c === "object" &&
                typeof c.id === "string" &&
                typeof c.name === "string"
            )
        )
      : [DEFAULT_NARRATOR];

  const safeCharacters = characters.length > 0 ? characters : [DEFAULT_NARRATOR];
  const validCharIds = new Set(safeCharacters.map((c) => c.id));
  const fallbackCharId = safeCharacters[0].id;
  const now = Date.now();

  let episodes: Episode[] = [];

  if (Array.isArray(raw.episodes) && raw.episodes.length > 0) {
    episodes = raw.episodes
      .map((ep, idx): Episode | null => {
        if (!ep || typeof ep !== "object") return null;
        const epId = typeof ep.id === "string" && ep.id ? ep.id : `ep_${raw.id}_${idx + 1}`;
        const segs = sanitizeSegments(
          ep.segments,
          ep.rawText,
          epId,
          validCharIds,
          fallbackCharId
        );
        if (segs.length === 0) return null;
        return {
          id: epId,
          title:
            typeof ep.title === "string" && ep.title.trim()
              ? ep.title.trim()
              : `Tập ${idx + 1}`,
          rawText:
            typeof ep.rawText === "string"
              ? ep.rawText
              : segs.map((s) => s.text).join("\n\n"),
          segments: segs,
          ...(ep.radioWrap && typeof ep.radioWrap === "object"
            ? {
                radioWrap: {
                  introEnabled: Boolean(ep.radioWrap.introEnabled),
                  outroEnabled: Boolean(ep.radioWrap.outroEnabled),
                  tone:
                    ep.radioWrap.tone === "mystery_hook" ||
                    ep.radioWrap.tone === "nostalgic_calm"
                      ? ep.radioWrap.tone
                      : "midnight_warm",
                  introText:
                    typeof ep.radioWrap.introText === "string"
                      ? ep.radioWrap.introText
                      : "",
                  outroText:
                    typeof ep.radioWrap.outroText === "string"
                      ? ep.radioWrap.outroText
                      : "",
                  ...(typeof ep.radioWrap.introMusicPreset === "string" &&
                  ep.radioWrap.introMusicPreset
                    ? { introMusicPreset: ep.radioWrap.introMusicPreset }
                    : {}),
                  includeInExport: ep.radioWrap.includeInExport !== false,
                  updatedAt:
                    typeof ep.radioWrap.updatedAt === "number"
                      ? ep.radioWrap.updatedAt
                      : now,
                },
              }
            : {}),
          createdAt: typeof ep.createdAt === "number" ? ep.createdAt : now,
          updatedAt: typeof ep.updatedAt === "number" ? ep.updatedAt : now,
        };
      })
      .filter((ep): ep is Episode => ep !== null);
  } else {
    // Seamless migration from legacy single-episode story schema
    const legacySegments = sanitizeSegments(
      raw.segments,
      raw.rawText,
      `${raw.id}_ep1`,
      validCharIds,
      fallbackCharId
    );
    if (legacySegments.length > 0) {
      episodes = [
        {
          id: `ep_${raw.id}_1`,
          title: "Tập 1",
          rawText:
            typeof raw.rawText === "string"
              ? raw.rawText
              : legacySegments.map((s) => s.text).join("\n\n"),
          segments: legacySegments,
          createdAt: typeof raw.createdAt === "number" ? raw.createdAt : now,
          updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : now,
        },
      ];
    }
  }

  if (episodes.length === 0) return null;

  const pace: ReadingPace =
    raw.readingPace === "slow" || raw.readingPace === "lively"
      ? raw.readingPace
      : "natural";

  const activeEpisodeId =
    typeof raw.activeEpisodeId === "string" &&
    episodes.some((ep) => ep.id === raw.activeEpisodeId)
      ? raw.activeEpisodeId
      : episodes[0].id;

  const englishMode =
    raw.englishMode === "phonetic" || raw.englishMode === "original"
      ? raw.englishMode
      : "bilingual";

  const pronunciationDict = Array.isArray(raw.pronunciationDict)
    ? raw.pronunciationDict
        .filter(
          (entry) =>
            entry &&
            typeof entry === "object" &&
            typeof entry.term === "string" &&
            typeof entry.reading === "string" &&
            entry.term.trim().length > 0 &&
            entry.reading.trim().length > 0
        )
        .map((entry) => ({
          term: entry.term.trim(),
          reading: entry.reading.trim(),
        }))
    : [];

  return {
    id: raw.id,
    title:
      typeof raw.title === "string" && raw.title.trim()
        ? raw.title
        : "Bản thảo chưa đặt tên",
    author:
      typeof raw.author === "string" && raw.author.trim()
        ? raw.author
        : "Bản thảo cá nhân",
    summary: typeof raw.summary === "string" ? raw.summary : "",
    readingPace: pace,
    englishMode,
    pronunciationDict,
    coverImage: typeof raw.coverImage === "string" ? raw.coverImage : undefined,
    characters: safeCharacters,
    episodes,
    activeEpisodeId,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : now,
  };
}

export function loadStories(): Story[] {
  try {
    const raw = localStorage.getItem(STORIES_KEY);
    if (!raw) {
      localStorage.setItem(STORIES_KEY, JSON.stringify(SAMPLE_STORIES));
      return SAMPLE_STORIES;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      localStorage.setItem(STORIES_KEY, JSON.stringify(SAMPLE_STORIES));
      return SAMPLE_STORIES;
    }
    const sanitized = parsed
      .map((item) => sanitizeStory(item))
      .filter((item): item is Story => item !== null);
    if (sanitized.length === 0) {
      localStorage.setItem(STORIES_KEY, JSON.stringify(SAMPLE_STORIES));
      return SAMPLE_STORIES;
    }
    localStorage.setItem(STORIES_KEY, JSON.stringify(sanitized));
    return sanitized;
  } catch {
    return SAMPLE_STORIES;
  }
}

export function saveStories(stories: Story[]): void {
  try {
    localStorage.setItem(STORIES_KEY, JSON.stringify(stories));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

export function buildAudioCacheKey(params: {
  text: string;
  voiceName: string;
  voicePersona: string;
  emotion: string;
  readingPace: ReadingPace;
  characterRole: string;
}): string {
  const payload = [
    params.text.trim(),
    params.voiceName,
    params.voicePersona.trim(),
    params.emotion.trim(),
    params.readingPace,
    params.characterRole,
  ].join("||");
  return `clip_${hashString(payload)}_${payload.length}`;
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getCachedAudio(key: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openAudioDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const result = req.result;
        resolve(result instanceof ArrayBuffer ? result : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function setCachedAudio(key: string, buffer: ArrayBuffer): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(buffer, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Cache write failures are non-fatal
  }
}

export async function deleteCachedAudio(key: string): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Cache delete failures are non-fatal
  }
}

export async function deleteCachedAudioKeys(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      keys.forEach((key) => {
        store.delete(key);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Cache delete failures are non-fatal
  }
}

export async function getCachedKeysSet(keys: string[]): Promise<Set<string>> {
  const existing = new Set<string>();
  if (keys.length === 0) return existing;
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      let remaining = keys.length;
      keys.forEach((key) => {
        const req = store.getKey(key);
        req.onsuccess = () => {
          if (req.result !== undefined) {
            existing.add(key);
          }
          remaining -= 1;
          if (remaining === 0) resolve();
        };
        req.onerror = () => {
          remaining -= 1;
          if (remaining === 0) resolve();
        };
      });
    });
  } catch {
    // Ignore IDB unavailable errors
  }
  return existing;
}
