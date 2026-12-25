import {
  Character,
  ReadingPace,
  ScriptSegment,
  Story,
  TtsModelId,
  resolveEffectiveTtsModel,
} from "../types";
import { applyPronunciationProcessing } from "./englishProcessor";
import { computeNaturalPauseSchedule } from "./pacing";
import { buildAudioCacheKey } from "./storage";

export interface TtsBatch {
  characterId: string;
  startIndex: number;
  endIndex: number;
  segments: ScriptSegment[];
  combinedText: string;
  combinedEmotion: string;
  pauseAfterMs: number;
  isLongBreath: boolean;
  cumulativeWeights: number[];
}

export interface CharacterTtsTake {
  takeId: string;
  kind: "single_character" | "multi_speaker";
  characterId: string;
  characterIds: string[];
  /** Original segment indices in the episode (non-consecutive allowed) */
  segmentIndices: number[];
  segments: ScriptSegment[];
  wordCount: number;
  takeIndexForChar: number;
  totalTakesForChar: number;
  /** Target concrete multi-speaker model when kind === "multi_speaker" */
  multiSpeakerModel?: TtsModelId;
  multiSpeakerStrictLock?: boolean;
}

export const MAX_SEGMENTS_PER_CHARACTER_TAKE = 12;
export const MAX_WORDS_PER_CHARACTER_TAKE = 340;
export const MULTI_SPEAKER_CAPABLE_MODELS = new Set<TtsModelId>([
  "gemini-3.8-flash-tts",
  "gemini-3.1-flash-tts-preview",
  "gemini-2.5-flash-preview-tts",
]);

export function countSpokenWords(text: string): number {
  const clean = text.replace(/<(?:breath|sigh|laugh|gasp)>/gi, "").trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

/**
 * Canonical per-segment cache key using Locked Voice Identity (v2).
 * Every segment produced by a per-character batch take or single synthesis
 * is stored under this exact key so playback, seeking, editing, and WAV export
 * all share the same individual segment cache seamlessly.
 */
export function getLegacySegmentCacheKey(
  story: Story,
  segment: ScriptSegment,
  character: Character
): string {
  const mode = story.englishMode || "bilingual";
  const accent = character.regionalAccent || "bac_hanoi";
  const processedText = applyPronunciationProcessing(
    segment.text,
    mode,
    story.pronunciationDict || []
  );
  const mildEmotion = (segment.emotion || "").replace(/\s+/g, " ").trim().slice(0, 72);
  return buildAudioCacheKey({
    text: processedText,
    voiceName: character.voiceName,
    voicePersona: `${character.voicePersona}|accent:${accent}`,
    emotion: `locked_v2|${mode}|${mildEmotion}`,
    readingPace: story.readingPace,
    characterRole: character.role,
  });
}

export function getLockedSegmentCacheKey(
  story: Story,
  segment: ScriptSegment,
  character: Character
): string {
  const mode = story.englishMode || "bilingual";
  const accent = character.regionalAccent || "bac_hanoi";
  const pinnedModel =
    character.ttsModel && character.ttsModel !== "auto"
      ? character.ttsModel
      : character.lockedTtsModel;
  const modelSuffix = pinnedModel ? `|model:${pinnedModel}` : "";
  const processedText = applyPronunciationProcessing(
    segment.text,
    mode,
    story.pronunciationDict || []
  );
  const mildEmotion = (segment.emotion || "").replace(/\s+/g, " ").trim().slice(0, 72);
  return buildAudioCacheKey({
    text: processedText,
    voiceName: character.voiceName,
    voicePersona: `${character.voicePersona}|accent:${accent}${modelSuffix}`,
    emotion: `locked_v2|${mode}|${mildEmotion}`,
    readingPace: story.readingPace,
    characterRole: character.role,
  });
}

/**
 * Deterministic IndexedDB cache key for AI character voice previews so
 * re-previewing the same character configuration costs 0 Gemini API calls.
 */
export function getVoicePreviewCacheKey(params: {
  characterName: string;
  voiceName: string;
  regionalAccent?: string;
  voicePersona: string;
  ttsModel: string;
}): string {
  const accent = params.regionalAccent || "bac_hanoi";
  return buildAudioCacheKey({
    text: `preview_v1::${params.characterName.trim().toLowerCase()}`,
    voiceName: params.voiceName,
    voicePersona: `${params.voicePersona.trim()}|accent:${accent}|model:${params.ttsModel}`,
    emotion: "voice_preview_v1",
    readingPace: "natural",
    characterRole: "character",
  });
}

/**
 * Groups ALL segments of the same character across an entire episode (even when
 * interleaved with other characters in dialogue) into unified TTS takes,
 * automatically balancing the tail so a 13th line never becomes a 1-line orphan call.
 */
export function planCharacterTakesForEpisode(
  segments: ScriptSegment[],
  options?: {
    onlySegmentIds?: Set<string>;
    maxSegmentsPerTake?: number;
    maxWordsPerTake?: number;
  }
): CharacterTtsTake[] {
  if (!Array.isArray(segments) || segments.length === 0) return [];

  const maxSegs = options?.maxSegmentsPerTake ?? MAX_SEGMENTS_PER_CHARACTER_TAKE;
  const maxWords = options?.maxWordsPerTake ?? MAX_WORDS_PER_CHARACTER_TAKE;
  const filterSet = options?.onlySegmentIds;

  // Preserve order of first appearance of each character in the episode
  const charOrder: string[] = [];
  const entriesByChar = new Map<
    string,
    Array<{ segment: ScriptSegment; index: number; words: number }>
  >();

  segments.forEach((seg, index) => {
    if (filterSet && !filterSet.has(seg.id)) return;
    if (!entriesByChar.has(seg.characterId)) {
      charOrder.push(seg.characterId);
      entriesByChar.set(seg.characterId, []);
    }
    entriesByChar.get(seg.characterId)!.push({
      segment: seg,
      index,
      words: countSpokenWords(seg.text),
    });
  });

  const allTakes: CharacterTtsTake[] = [];

  for (const charId of charOrder) {
    const items = entriesByChar.get(charId) || [];
    if (items.length === 0) continue;

    const charChunks: Array<typeof items> = [];
    let currentChunk: typeof items = [];
    let currentWords = 0;

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      if (currentChunk.length === 0) {
        currentChunk = [item];
        currentWords = item.words;
        continue;
      }

      const remainingAfterThis = items.length - 1 - idx;
      const fitsCount = currentChunk.length < maxSegs;
      const fitsWords = currentWords + item.words <= maxWords;

      // Soft tail absorption: if this is the very last line of the character, allow a small
      // overflow so we don't fire a separate 1-line API call for 1 trailing line.
      const softAbsorbLast =
        remainingAfterThis === 0 &&
        currentChunk.length < maxSegs + 2 &&
        currentWords + item.words <= maxWords + 65;

      if ((fitsCount && fitsWords) || softAbsorbLast) {
        currentChunk.push(item);
        currentWords += item.words;
      } else {
        charChunks.push(currentChunk);
        currentChunk = [item];
        currentWords = item.words;
      }
    }
    if (currentChunk.length > 0) {
      charChunks.push(currentChunk);
    }

    // Rebalance if the last chunk ended up as a 1-line orphan while the previous chunk is large
    if (charChunks.length >= 2) {
      const last = charChunks[charChunks.length - 1];
      const prev = charChunks[charChunks.length - 2];
      if (last.length === 1 && prev.length >= 4) {
        const moved = prev.pop();
        if (moved) {
          last.unshift(moved);
        }
      }
    }

    charChunks.forEach((chunk, chunkIdx) => {
      const words = chunk.reduce((sum, x) => sum + x.words, 0);
      allTakes.push({
        takeId: `${charId}::${chunkIdx}::${chunk.map((c) => c.segment.id).join(",")}`,
        kind: "single_character",
        characterId: charId,
        characterIds: [charId],
        segmentIndices: chunk.map((c) => c.index),
        segments: chunk.map((c) => c.segment),
        wordCount: words,
        takeIndexForChar: chunkIdx + 1,
        totalTakesForChar: charChunks.length,
      });
    });
  }

  return allTakes;
}

/**
 * Resolves the concrete TTS model & lock eligibility for pairing small uncached
 * character takes into a shared 2-speaker multi-batch API call without breaking
 * strict per-character voice lock.
 */
function resolvePairingCompatibility(
  story: Story,
  characterId: string,
  allStorySegmentsCount: Map<string, number>
): {
  canMultiSpeaker: boolean;
  preferredModel: TtsModelId;
  strictLock: boolean;
} {
  const char =
    (story.characters || []).find((c) => c.id === characterId) ||
    story.characters?.[0];
  if (!char) {
    return {
      canMultiSpeaker: true,
      preferredModel: "gemini-3.1-flash-tts-preview",
      strictLock: false,
    };
  }
  const totalCount = allStorySegmentsCount.get(char.id) || 0;
  const effectiveModel = resolveEffectiveTtsModel(char, totalCount);
  const hasExplicitOrPinned = Boolean(
    (char.ttsModel && char.ttsModel !== "auto") || char.lockedTtsModel
  );

  // If the character is already locked to a multi-speaker-capable model, keep it!
  if (MULTI_SPEAKER_CAPABLE_MODELS.has(effectiveModel)) {
    return {
      canMultiSpeaker: true,
      preferredModel: effectiveModel,
      strictLock: hasExplicitOrPinned,
    };
  }

  // If the character is strictly locked to single-speaker 3.8-flash-lite-tts,
  // never switch models away from it to preserve timbre consistency.
  if (hasExplicitOrPinned) {
    return {
      canMultiSpeaker: false,
      preferredModel: effectiveModel,
      strictLock: true,
    };
  }

  // Unlocked character (no cached lines pinned yet): small 1-3 line takes can safely
  // pair on multi-speaker 3.1/3.8-pro so edited/supporting lines batch together!
  return {
    canMultiSpeaker: true,
    preferredModel: "gemini-3.1-flash-tts-preview",
    strictLock: false,
  };
}

/**
 * Plans optimal takes for uncached segments in an episode:
 * 1) Groups all uncached segments of the same character together (even across gaps).
 * 2) Pairs small uncached takes (1-4 lines) from different compatible characters into
 *    unified 2-speaker batch calls (1 API call instead of 2 separate single-line calls!).
 */
export function planUnifiedTtsTakesForEpisode(
  story: Story,
  segments: ScriptSegment[],
  options?: {
    onlySegmentIds?: Set<string>;
    maxSegmentsPerTake?: number;
    maxWordsPerTake?: number;
  }
): CharacterTtsTake[] {
  const singleCharTakes = planCharacterTakesForEpisode(segments, options);
  if (singleCharTakes.length <= 1) return singleCharTakes;

  const charTotalCounts = new Map<string, number>();
  (story.episodes || []).forEach((ep) => {
    (ep.segments || []).forEach((seg) => {
      charTotalCounts.set(seg.characterId, (charTotalCounts.get(seg.characterId) || 0) + 1);
    });
  });

  const usedIndices = new Set<number>();
  const unified: CharacterTtsTake[] = [];

  for (let i = 0; i < singleCharTakes.length; i++) {
    if (usedIndices.has(i)) continue;
    const takeA = singleCharTakes[i];

    // Only pair relatively compact takes (<= 4 lines, <= 140 words) so multi-speaker splitting stays crisp
    const eligibleA =
      takeA.segments.length <= 4 && takeA.wordCount <= 140
        ? resolvePairingCompatibility(story, takeA.characterId, charTotalCounts)
        : null;

    if (!eligibleA || !eligibleA.canMultiSpeaker) {
      usedIndices.add(i);
      unified.push(takeA);
      continue;
    }

    let bestPartnerIdx = -1;
    let resolvedPairModel: TtsModelId = eligibleA.preferredModel;
    let resolvedPairStrict = eligibleA.strictLock;

    for (let j = i + 1; j < singleCharTakes.length; j++) {
      if (usedIndices.has(j)) continue;
      const takeB = singleCharTakes[j];
      if (takeB.characterId === takeA.characterId) continue;
      if (takeB.segments.length > 4 || takeB.wordCount > 140) continue;
      if (takeA.segments.length + takeB.segments.length > 8) continue;
      if (takeA.wordCount + takeB.wordCount > 260) continue;

      const eligibleB = resolvePairingCompatibility(
        story,
        takeB.characterId,
        charTotalCounts
      );
      if (!eligibleB.canMultiSpeaker) continue;

      // If both have strict locks on different models, don't cross models
      if (
        eligibleA.strictLock &&
        eligibleB.strictLock &&
        eligibleA.preferredModel !== eligibleB.preferredModel
      ) {
        continue;
      }

      if (eligibleA.strictLock) {
        resolvedPairModel = eligibleA.preferredModel;
        resolvedPairStrict = true;
      } else if (eligibleB.strictLock) {
        resolvedPairModel = eligibleB.preferredModel;
        resolvedPairStrict = true;
      } else if (
        eligibleA.preferredModel === "gemini-3.8-flash-tts" ||
        eligibleB.preferredModel === "gemini-3.8-flash-tts"
      ) {
        resolvedPairModel = "gemini-3.8-flash-tts";
        resolvedPairStrict = false;
      } else {
        resolvedPairModel = eligibleA.preferredModel;
        resolvedPairStrict = false;
      }

      bestPartnerIdx = j;
      break;
    }

    if (bestPartnerIdx === -1) {
      usedIndices.add(i);
      unified.push(takeA);
      continue;
    }

    const takeB = singleCharTakes[bestPartnerIdx];
    usedIndices.add(i);
    usedIndices.add(bestPartnerIdx);

    // Combine segments in chronological episode order
    const mergedPairs = [
      ...takeA.segments.map((seg, idx) => ({
        seg,
        epIdx: takeA.segmentIndices[idx],
      })),
      ...takeB.segments.map((seg, idx) => ({
        seg,
        epIdx: takeB.segmentIndices[idx],
      })),
    ].sort((a, b) => a.epIdx - b.epIdx);

    unified.push({
      takeId: `multi::${takeA.characterId}+${takeB.characterId}::${mergedPairs
        .map((p) => p.seg.id)
        .join(",")}`,
      kind: "multi_speaker",
      characterId: takeA.characterId,
      characterIds: [takeA.characterId, takeB.characterId],
      segmentIndices: mergedPairs.map((p) => p.epIdx),
      segments: mergedPairs.map((p) => p.seg),
      wordCount: takeA.wordCount + takeB.wordCount,
      takeIndexForChar: 1,
      totalTakesForChar: 1,
      multiSpeakerModel: resolvedPairModel,
      multiSpeakerStrictLock: resolvedPairStrict,
    });
  }

  return unified;
}

/**
 * Finds the character take (or paired multi-speaker take) containing a specific
 * segment ID so clicking Play on any edited/uncached line automatically batches it
 * with all remaining uncached lines instead of making a wasteful 1-line call.
 */
export function findUnifiedTakeContainingSegment(
  story: Story,
  segments: ScriptSegment[],
  targetSegmentId: string,
  uncachedSegmentIds: Set<string>
): CharacterTtsTake | null {
  const target = segments.find((s) => s.id === targetSegmentId);
  if (!target) return null;

  const scopedIds = new Set<string>(uncachedSegmentIds);
  scopedIds.add(targetSegmentId);

  const takes = planUnifiedTtsTakesForEpisode(story, segments, {
    onlySegmentIds: scopedIds,
  });

  return (
    takes.find((take) => take.segments.some((s) => s.id === targetSegmentId)) ||
    null
  );
}

/**
 * Finds the single-character take containing a specific segment ID.
 */
export function findCharacterTakeContainingSegment(
  segments: ScriptSegment[],
  targetSegmentId: string,
  uncachedSegmentIds: Set<string>
): CharacterTtsTake | null {
  const target = segments.find((s) => s.id === targetSegmentId);
  if (!target) return null;

  // Build takes only for this character's uncached segments (always ensuring target is included)
  const scopedIds = new Set<string>();
  segments.forEach((s) => {
    if (
      s.characterId === target.characterId &&
      (uncachedSegmentIds.has(s.id) || s.id === targetSegmentId)
    ) {
      scopedIds.add(s.id);
    }
  });

  const takes = planCharacterTakesForEpisode(segments, {
    onlySegmentIds: scopedIds,
  });

  return (
    takes.find((take) => take.segments.some((s) => s.id === targetSegmentId)) ||
    takes[0] ||
    null
  );
}

function buildBatch(
  segments: ScriptSegment[],
  startIndex: number,
  scheduledPauseMs: number,
  isLongBreath: boolean
): TtsBatch {
  const combinedText =
    segments.length === 1
      ? segments[0].text
      : segments.map((s) => s.text.trim()).join("\n");

  const uniqueEmotions = Array.from(
    new Set(segments.map((s) => s.emotion.trim()).filter(Boolean))
  );
  const combinedEmotion =
    uniqueEmotions.length <= 1
      ? uniqueEmotions[0] || "Tự nhiên, truyền cảm"
      : uniqueEmotions.slice(0, 2).join("; ");

  const lengths = segments.map((s) =>
    Math.max(12, s.text.replace(/<(?:breath|sigh|laugh|gasp)>/gi, "").trim().length)
  );
  const totalLen = lengths.reduce((sum, n) => sum + n, 0) || 1;
  let acc = 0;
  const cumulativeWeights = lengths.map((len) => {
    acc += len;
    return acc / totalLen;
  });

  return {
    characterId: segments[0].characterId,
    startIndex,
    endIndex: startIndex + segments.length - 1,
    segments,
    combinedText,
    combinedEmotion,
    pauseAfterMs: scheduledPauseMs,
    isLongBreath,
    cumulativeWeights,
  };
}

/**
 * Legacy consecutive-batch grouping retained for free fallback export grouping.
 */
export function groupSegmentsIntoBatches(
  segments: ScriptSegment[],
  readingPace: ReadingPace = "natural",
  maxWordsPerBatch = 220,
  maxSegmentsPerBatch = 4
): TtsBatch[] {
  if (!Array.isArray(segments) || segments.length === 0) return [];

  const segSchedule = computeNaturalPauseSchedule(segments, readingPace, {
    engineTailOffsetMs: 0,
    respectManualExtremes: true,
  });

  const batches: TtsBatch[] = [];
  let currentGroup: ScriptSegment[] = [];
  let currentStart = 0;
  let currentWords = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const words = countSpokenWords(seg.text);

    if (currentGroup.length === 0) {
      currentGroup = [seg];
      currentStart = i;
      currentWords = words;
      continue;
    }

    const prevIndex = i - 1;
    const prevWasLongBreath = Boolean(segSchedule[prevIndex]?.isLongBreath);
    const sameSpeaker = seg.characterId === currentGroup[0].characterId;
    const withinLimits =
      currentGroup.length < maxSegmentsPerBatch &&
      currentWords + words <= maxWordsPerBatch;

    if (!prevWasLongBreath && sameSpeaker && withinLimits) {
      currentGroup.push(seg);
      currentWords += words;
    } else {
      const endIdx = currentStart + currentGroup.length - 1;
      const sched = segSchedule[endIdx];
      batches.push(
        buildBatch(
          currentGroup,
          currentStart,
          sched?.pauseAfterMs ?? currentGroup[currentGroup.length - 1].pauseAfterMs,
          Boolean(sched?.isLongBreath)
        )
      );
      currentGroup = [seg];
      currentStart = i;
      currentWords = words;
    }
  }

  if (currentGroup.length > 0) {
    const endIdx = currentStart + currentGroup.length - 1;
    const sched = segSchedule[endIdx];
    batches.push(
      buildBatch(
        currentGroup,
        currentStart,
        sched?.pauseAfterMs ?? currentGroup[currentGroup.length - 1].pauseAfterMs,
        Boolean(sched?.isLongBreath)
      )
    );
  }

  return batches;
}

export function getBatchCacheKey(
  story: Story,
  batch: TtsBatch,
  character: Character
): string {
  const mode = story.englishMode || "bilingual";
  const processedText = applyPronunciationProcessing(
    batch.combinedText,
    mode,
    story.pronunciationDict || []
  );
  return buildAudioCacheKey({
    text: processedText,
    voiceName: character.voiceName,
    voicePersona: character.voicePersona,
    emotion: `locked_v2|${mode}|${batch.combinedEmotion}`,
    readingPace: story.readingPace,
    characterRole: character.role,
  });
}

export function resolveActiveIndexInBatch(
  batch: TtsBatch,
  progressRatio: number
): number {
  if (batch.segments.length <= 1) return batch.startIndex;
  const clamped = Math.max(0, Math.min(0.9999, progressRatio));
  for (let i = 0; i < batch.cumulativeWeights.length; i++) {
    if (clamped < batch.cumulativeWeights[i]) {
      return batch.startIndex + i;
    }
  }
  return batch.endIndex;
}
