import { ReadingPace } from "../types";

export interface DetectedChapter {
  title: string;
  rawText: string;
  wordCount: number;
}

export interface ConversionEstimate {
  wordCount: number;
  episodeCount: number;
  estimatedSegments: number;
  estimatedAudioSeconds: number;
  analyzeMinSeconds: number;
  analyzeMaxSeconds: number;
  analyzeMidSeconds: number;
  ttsMinSeconds: number;
  ttsMaxSeconds: number;
  ttsMidSeconds: number;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

// Matches Vietnamese & English chapter headings on their own line:
// e.g., "Chương 1: Đêm mưa", "Tập 2 - Trở về", "Phần II", "Hồi 3", "Chapter 1"
const CHAPTER_HEADING_REGEX =
  /^(?:chương|tập|phần|hồi|kỳ|chapter|episode|part)\s+(?:\d+|[ivxlcdm]+)\b[^\n]{0,90}$/i;

const SEPARATOR_REGEX = /^(?:={3,}|-{3,}|\*{3,}|#{3,})$/;

export function detectChaptersFromText(rawText: string): DetectedChapter[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const headingMatches: Array<{ lineIdx: number; title: string }> = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (CHAPTER_HEADING_REGEX.test(trimmed)) {
      headingMatches.push({ lineIdx: idx, title: trimmed });
    }
  });

  if (headingMatches.length >= 2) {
    const chapters: DetectedChapter[] = [];

    // Include any prologue before the first chapter heading if substantial
    const prologueText = lines.slice(0, headingMatches[0].lineIdx).join("\n").trim();
    if (countWords(prologueText) >= 20) {
      chapters.push({
        title: "Mở đầu",
        rawText: prologueText,
        wordCount: countWords(prologueText),
      });
    }

    headingMatches.forEach((match, idx) => {
      const startLine = match.lineIdx + 1;
      const endLine =
        idx + 1 < headingMatches.length ? headingMatches[idx + 1].lineIdx : lines.length;
      const body = lines.slice(startLine, endLine).join("\n").trim();
      if (body.length > 0) {
        chapters.push({
          title: match.title,
          rawText: body,
          wordCount: countWords(body),
        });
      }
    });

    if (chapters.length >= 2) {
      return chapters;
    }
  }

  // Secondary check: explicit separator lines (--- / === / ***) dividing substantial sections
  const sepIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (SEPARATOR_REGEX.test(line.trim())) {
      sepIndices.push(idx);
    }
  });

  if (sepIndices.length >= 1) {
    const chunks: string[] = [];
    let prev = 0;
    sepIndices.forEach((sepIdx) => {
      const block = lines.slice(prev, sepIdx).join("\n").trim();
      if (countWords(block) >= 25) chunks.push(block);
      prev = sepIdx + 1;
    });
    const tail = lines.slice(prev).join("\n").trim();
    if (countWords(tail) >= 25) chunks.push(tail);

    if (chunks.length >= 2) {
      return chunks.map((block, idx) => ({
        title: `Tập ${idx + 1}`,
        rawText: block,
        wordCount: countWords(block),
      }));
    }
  }

  return [
    {
      title: "Tập 1",
      rawText: normalized,
      wordCount: countWords(normalized),
    },
  ];
}

// Splits long episodes (> ~520 words) cleanly along paragraph boundaries so each
// AI casting request stays fast (4-10s) and never hits proxy gateway timeouts.
export function splitTextForAnalysis(
  rawText: string,
  maxWordsPerChunk = 460
): string[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  if (countWords(normalized) <= maxWordsPerChunk + 60) {
    return [normalized];
  }

  const paragraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let currentParts: string[] = [];
  let currentWords = 0;

  const flush = () => {
    if (currentParts.length > 0) {
      chunks.push(currentParts.join("\n\n"));
      currentParts = [];
      currentWords = 0;
    }
  };

  for (const para of paragraphs) {
    const paraWords = countWords(para);
    if (paraWords > maxWordsPerChunk) {
      flush();
      // Split unusually long single paragraph by sentences
      const sentences = para.split(/(?<=[.!?…])\s+/);
      let sBuf: string[] = [];
      let sWords = 0;
      for (const s of sentences) {
        const w = countWords(s);
        if (sWords + w > maxWordsPerChunk && sBuf.length > 0) {
          chunks.push(sBuf.join(" "));
          sBuf = [s];
          sWords = w;
        } else {
          sBuf.push(s);
          sWords += w;
        }
      }
      if (sBuf.length > 0) {
        chunks.push(sBuf.join(" "));
      }
      continue;
    }

    if (currentWords + paraWords > maxWordsPerChunk && currentParts.length > 0) {
      flush();
    }
    currentParts.push(para);
    currentWords += paraWords;
  }

  flush();
  return chunks.length > 0 ? chunks : [normalized];
}

export function estimateConversion(params: {
  rawText: string;
  episodeCount: number;
  readingPace: ReadingPace;
}): ConversionEstimate {
  const words = countWords(params.rawText);
  const episodes = Math.max(1, params.episodeCount);

  if (words === 0) {
    return {
      wordCount: 0,
      episodeCount: episodes,
      estimatedSegments: 0,
      estimatedAudioSeconds: 0,
      analyzeMinSeconds: 0,
      analyzeMaxSeconds: 0,
      analyzeMidSeconds: 0,
      ttsMinSeconds: 0,
      ttsMaxSeconds: 0,
      ttsMidSeconds: 0,
    };
  }

  // Vietnamese natural speech reading speed (words per minute)
  const wpm =
    params.readingPace === "slow" ? 128 : params.readingPace === "lively" ? 165 : 145;

  // Estimate number of dialogue/narration segments from paragraphs + dialogue lines
  const nonEmptyLines = params.rawText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const byLines = nonEmptyLines.length;
  const byWords = Math.max(1, Math.ceil(words / 36));
  const estimatedSegments = Math.max(episodes, Math.round(byLines * 0.55 + byWords * 0.65));

  // Audio playback duration including breathing pauses (~0.45s per segment)
  const estimatedAudioSeconds = Math.max(
    4,
    Math.round((words / wpm) * 60 + estimatedSegments * 0.45)
  );

  // AI casting time (gemini-helium / gemini-4-hydrogen with LOW thinking per episode)
  const perEpBaseMin = 3.5;
  const perEpBaseMax = 6.0;
  const analyzeMinSeconds = Math.max(
    4,
    Math.round(episodes * perEpBaseMin + words * 0.009)
  );
  const analyzeMaxSeconds = Math.max(
    analyzeMinSeconds + 3,
    Math.round(episodes * perEpBaseMax + words * 0.018)
  );
  const analyzeMidSeconds = Math.round((analyzeMinSeconds + analyzeMaxSeconds) / 2);

  // TTS synthesis time (~2.0s–3.4s per segment via gemini-3.8-flash-tts)
  const ttsMinSeconds = Math.max(3, Math.round(estimatedSegments * 1.9));
  const ttsMaxSeconds = Math.max(ttsMinSeconds + 4, Math.round(estimatedSegments * 3.3));
  const ttsMidSeconds = Math.round((ttsMinSeconds + ttsMaxSeconds) / 2);

  return {
    wordCount: words,
    episodeCount: episodes,
    estimatedSegments,
    estimatedAudioSeconds,
    analyzeMinSeconds,
    analyzeMaxSeconds,
    analyzeMidSeconds,
    ttsMinSeconds,
    ttsMaxSeconds,
    ttsMidSeconds,
  };
}

export function estimateTtsForUncachedSegments(uncachedCount: number): {
  minSeconds: number;
  maxSeconds: number;
  midSeconds: number;
} {
  if (uncachedCount <= 0) {
    return { minSeconds: 1, maxSeconds: 1, midSeconds: 1 };
  }
  const minSeconds = Math.max(2, Math.round(uncachedCount * 1.9));
  const maxSeconds = Math.max(minSeconds + 2, Math.round(uncachedCount * 3.2));
  return {
    minSeconds,
    maxSeconds,
    midSeconds: Math.round((minSeconds + maxSeconds) / 2),
  };
}

export function formatDurationVi(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  if (safe < 60) {
    return `${safe} giây`;
  }
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (secs === 0) {
    return `${mins} phút`;
  }
  return `${mins} phút ${secs} giây`;
}

export function formatRangeVi(minSeconds: number, maxSeconds: number): string {
  if (maxSeconds <= 1) return "~1 giây";
  if (minSeconds < 60 && maxSeconds < 60) {
    return `~${minSeconds}–${maxSeconds} giây`;
  }
  return `~${formatDurationVi(minSeconds)} – ${formatDurationVi(maxSeconds)}`;
}

export function formatCountdownClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
