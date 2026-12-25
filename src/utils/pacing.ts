import { ReadingPace, ScriptSegment, SegmentSfx } from "../types";
import {
  AutoMixBreakCues,
  BreathPresetId,
  DEFAULT_AUTO_MIX_CUES,
  ResolvedBreakCueId,
} from "./breathSound";

const WORDS_PER_SEC_BY_PACE: Record<ReadingPace, number> = {
  slow: 2.35,
  natural: 2.7,
  lively: 3.05,
};

const LONG_BREATH_MS_BY_PACE: Record<ReadingPace, number> = {
  slow: 850,
  natural: 700,
  lively: 550,
};

const SHORT_SAME_SPEAKER_MS_BY_PACE: Record<ReadingPace, number> = {
  slow: 140,
  natural: 100,
  lively: 75,
};

const SHORT_TURN_SWITCH_MS_BY_PACE: Record<ReadingPace, number> = {
  slow: 200,
  natural: 150,
  lively: 115,
};

// Target ~1 minute of continuous speech before taking a full narrator break
const LONG_BREATH_MIN_SEC = 50;
const LONG_BREATH_TARGET_SEC = 60;
const LONG_BREATH_MAX_SEC = 68;

// Periodic page-turn cadence: after ~7 segments (and at least 30s since last break)
const PAGE_TURN_MIN_SEGMENTS = 7;
const PAGE_TURN_MIN_ELAPSED_SEC = 30;

export function countSpokenWords(text: string): number {
  const clean = text
    .replace(/<(?:breath|sigh|laugh|gasp)>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

export function estimateSpeechSeconds(
  text: string,
  readingPace: ReadingPace = "natural"
): number {
  const words = countSpokenWords(text);
  const wps = WORDS_PER_SEC_BY_PACE[readingPace] || 2.7;
  return Math.max(1.0, words / wps);
}

function isGoodLongBreathBoundary(
  currentText: string,
  currentSpeakerId: string,
  nextSpeakerId?: string
): boolean {
  const trimmed = currentText.trim();
  const endsCleanSentence = /[.!?…»”"']$/.test(trimmed);
  const switchesSpeaker = Boolean(
    nextSpeakerId && nextSpeakerId !== currentSpeakerId
  );
  const isNarrator = currentSpeakerId === "narrator";
  return endsCleanSentence && (isNarrator || switchesSpeaker);
}

export interface PacingItem {
  text: string;
  characterId: string;
  pauseAfterMs?: number;
  /** Attached SFX on this segment, used to avoid stacking break cues next to SFX */
  sfx?: SegmentSfx | null;
}

export interface ScheduledPause {
  pauseAfterMs: number;
  isLongBreath: boolean;
  /** Concrete break cue to play at this boundary (null if none, off, or suppressed by SFX) */
  breakCue: ResolvedBreakCueId | null;
  /** True when a scheduled break cue was skipped & cycle reset due to adjacent SFX */
  suppressedBySfx?: boolean;
}

export interface SchedulePausesOptions {
  /** Extra discount for speech engines that already add ~120ms end-of-utterance tail */
  engineTailOffsetMs?: number;
  /** Respect extreme user overrides (<= 80ms or >= 800ms) */
  respectManualExtremes?: boolean;
  /** Whether SFX playback/mixing is currently enabled (default true) */
  sfxEnabled?: boolean;
  /** Active narrator break preset ("auto-mix", fixed cue, "custom", or "off") */
  breathPreset?: BreathPresetId;
  /** Individual toggles for Auto-Mix mode */
  autoMixCues?: AutoMixBreakCues;
}

function pauseMsForCue(
  cue: ResolvedBreakCueId | null,
  longBreathMs: number,
  engineOffset: number
): number {
  if (cue === "sip-water") {
    return Math.max(880, longBreathMs + 220 - engineOffset);
  }
  if (cue === "page-turn") {
    return Math.max(660, longBreathMs - engineOffset);
  }
  return Math.max(350, longBreathMs - engineOffset);
}

/**
 * Schedules natural audiobook pauses and lively narrator break cues across an episode:
 * - Short crisp beats (~80-160ms) between consecutive turns/paragraphs
 * - Auto-Mix rotates organically among:
 *     • Breath ("inhale-soft" / "inhale-deep") roughly every ~1 minute
 *     • Page turn ("page-turn") periodically after ~7 segments
 *     • Sip water ("sip-water") at most ONCE per episode near the midpoint
 * - Strict SFX de-duplication: if SFX is enabled and either segment i or i+1
 *   has an active SFX, the narrator break at that junction is completely skipped
 *   and the cycle timer resets so it waits cleanly for the next cycle.
 */
export function computeNaturalPauseSchedule(
  items: PacingItem[],
  readingPace: ReadingPace = "natural",
  options?: SchedulePausesOptions
): ScheduledPause[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const engineOffset = options?.engineTailOffsetMs ?? 0;
  const respectExtremes = options?.respectManualExtremes ?? false;
  const sfxEnabled = options?.sfxEnabled ?? true;
  const preset: BreathPresetId = options?.breathPreset ?? "auto-mix";
  const cues: AutoMixBreakCues = options?.autoMixCues ?? DEFAULT_AUTO_MIX_CUES;

  const sameSpeakerMs = SHORT_SAME_SPEAKER_MS_BY_PACE[readingPace] ?? 100;
  const switchSpeakerMs = SHORT_TURN_SWITCH_MS_BY_PACE[readingPace] ?? 150;
  const longBreathMs = LONG_BREATH_MS_BY_PACE[readingPace] ?? 700;

  // Precompute total estimated reading duration for once-per-episode water sip eligibility
  const durations = items.map((it) => estimateSpeechSeconds(it.text, readingPace));
  const totalEstSec = durations.reduce((sum, d) => sum + d, 0);
  const canSipInEpisode = items.length >= 10 || totalEstSec >= 95;

  const anyAutoMixCueEnabled =
    preset === "auto-mix" && (cues.breath || cues.pageTurn || cues.sipWater);

  let elapsedSinceBreakSec = 0;
  let segmentsSincePageTurn = 0;
  let breakCount = 0;
  let breathVariantCount = 0;
  let sipWaterUsed = false;

  const result: ScheduledPause[] = [];

  const pickBreakCue = (
    index: number,
    triggeredByPageCadence: boolean
  ): ResolvedBreakCueId | null => {
    if (preset === "off") return null;
    if (preset !== "auto-mix") {
      return preset;
    }
    if (!anyAutoMixCueEnabled) return null;

    const progress = items.length > 1 ? index / (items.length - 1) : 0;

    // 1. Sip water: strictly at most once per episode, near midpoint (42% - 75%)
    if (
      cues.sipWater &&
      !sipWaterUsed &&
      canSipInEpisode &&
      progress >= 0.42 &&
      progress <= 0.75
    ) {
      sipWaterUsed = true;
      return "sip-water";
    }

    // 2. Page turn: periodic after ~7 segments, or alternating naturally with breath
    if (
      cues.pageTurn &&
      (triggeredByPageCadence ||
        !cues.breath ||
        (segmentsSincePageTurn >= PAGE_TURN_MIN_SEGMENTS && breakCount > 0) ||
        (breakCount > 0 && breakCount % 2 === 1 && segmentsSincePageTurn >= 5))
    ) {
      segmentsSincePageTurn = 0;
      return "page-turn";
    }

    // 3. Natural breath (gentle inhale, with occasional deeper warm inhale)
    if (cues.breath) {
      const cue: ResolvedBreakCueId =
        breathVariantCount % 3 === 2 ? "inhale-deep" : "inhale-soft";
      breathVariantCount += 1;
      return cue;
    }

    // 4. Fallback if only pageTurn or sipWater is enabled
    if (cues.pageTurn) {
      segmentsSincePageTurn = 0;
      return "page-turn";
    }
    if (cues.sipWater && !sipWaterUsed && canSipInEpisode && progress >= 0.35) {
      sipWaterUsed = true;
      return "sip-water";
    }

    return null;
  };

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const next = items[i + 1];
    const isLast = i === items.length - 1;

    if (isLast) {
      result.push({
        pauseAfterMs: Math.max(60, 200 - engineOffset),
        isLongBreath: false,
        breakCue: null,
      });
      continue;
    }

    const segDurationSec = durations[i];
    elapsedSinceBreakSec += segDurationSec;
    segmentsSincePageTurn += 1;

    // Strict SFX collision rule: if current OR next segment has SFX (when SFX enabled),
    // never play a narrator break cue at this junction.
    const hasAdjacentSfx = Boolean(sfxEnabled && (item.sfx || next?.sfx));

    const switchesSpeaker = Boolean(
      next && next.characterId !== item.characterId
    );
    const endsEllipsis = /(?:\.\.\.|…|—)\s*$/.test(item.text.trim());
    let shortPause = switchesSpeaker ? switchSpeakerMs : sameSpeakerMs;
    if (endsEllipsis) {
      shortPause += 60;
    }

    // Respect explicit manual pause overrides (very tight <= 80ms or deliberate long pause >= 800ms)
    if (
      respectExtremes &&
      typeof item.pauseAfterMs === "number" &&
      (item.pauseAfterMs <= 80 || item.pauseAfterMs >= 800)
    ) {
      const wantsLong = item.pauseAfterMs >= 550;
      if (wantsLong) {
        elapsedSinceBreakSec = 0;
        if (hasAdjacentSfx) {
          segmentsSincePageTurn = 0;
          result.push({
            pauseAfterMs: Math.max(40, item.pauseAfterMs - engineOffset),
            isLongBreath: false,
            breakCue: null,
            suppressedBySfx: true,
          });
          continue;
        }
        const cue = pickBreakCue(i, false);
        if (cue) breakCount += 1;
        result.push({
          pauseAfterMs: Math.max(40, item.pauseAfterMs - engineOffset),
          isLongBreath: Boolean(cue),
          breakCue: cue,
        });
        continue;
      }

      result.push({
        pauseAfterMs: Math.max(40, item.pauseAfterMs - engineOffset),
        isLongBreath: false,
        breakCue: null,
      });
      continue;
    }

    const nextDurationSec = next ? durations[i + 1] : 0;
    const isGoodBoundary = isGoodLongBreathBoundary(
      item.text,
      item.characterId,
      next?.characterId
    );

    const timeBasedTrigger =
      (elapsedSinceBreakSec >= LONG_BREATH_MIN_SEC && isGoodBoundary) ||
      elapsedSinceBreakSec >= LONG_BREATH_MAX_SEC ||
      (elapsedSinceBreakSec >= LONG_BREATH_TARGET_SEC &&
        elapsedSinceBreakSec + nextDurationSec > LONG_BREATH_MAX_SEC);

    const pageCadenceTrigger =
      preset === "auto-mix" &&
      cues.pageTurn &&
      segmentsSincePageTurn >= PAGE_TURN_MIN_SEGMENTS &&
      elapsedSinceBreakSec >= PAGE_TURN_MIN_ELAPSED_SEC &&
      isGoodBoundary;

    const sipMidpointTrigger =
      preset === "auto-mix" &&
      cues.sipWater &&
      !sipWaterUsed &&
      canSipInEpisode &&
      !cues.breath &&
      !cues.pageTurn &&
      items.length > 1 &&
      i / (items.length - 1) >= 0.48 &&
      isGoodBoundary;

    const shouldTriggerBreak =
      timeBasedTrigger || pageCadenceTrigger || sipMidpointTrigger;

    if (shouldTriggerBreak) {
      if (hasAdjacentSfx) {
        // User-confirmed rule: skip this break completely and reset cycle to wait for next cycle
        elapsedSinceBreakSec = 0;
        segmentsSincePageTurn = 0;
        result.push({
          pauseAfterMs: Math.max(40, shortPause - engineOffset),
          isLongBreath: false,
          breakCue: null,
          suppressedBySfx: true,
        });
        continue;
      }

      const cue = pickBreakCue(i, !timeBasedTrigger && pageCadenceTrigger);
      elapsedSinceBreakSec = 0;
      if (cue) {
        segmentsSincePageTurn = 0;
        breakCount += 1;
        result.push({
          pauseAfterMs: pauseMsForCue(cue, longBreathMs, engineOffset),
          isLongBreath: true,
          breakCue: cue,
        });
        continue;
      }

      // Preset is "off" or all Auto-Mix cues toggled off -> still give natural breath silence without SFX
      result.push({
        pauseAfterMs: Math.max(350, longBreathMs - engineOffset),
        isLongBreath: false,
        breakCue: null,
      });
      continue;
    }

    result.push({
      pauseAfterMs: Math.max(40, shortPause - engineOffset),
      isLongBreath: false,
      breakCue: null,
    });
  }

  return result;
}

/**
 * Returns a new segment array with pauseAfterMs balanced to crisp short beats
 * and a ~1-minute natural break cycle.
 */
export function rebalanceSegmentsPauses(
  segments: ScriptSegment[],
  readingPace: ReadingPace = "natural"
): ScriptSegment[] {
  const schedule = computeNaturalPauseSchedule(segments, readingPace, {
    engineTailOffsetMs: 0,
    respectManualExtremes: false,
    sfxEnabled: true,
    breathPreset: "auto-mix",
    autoMixCues: DEFAULT_AUTO_MIX_CUES,
  });
  return segments.map((seg, idx) => ({
    ...seg,
    pauseAfterMs: schedule[idx]?.pauseAfterMs ?? 120,
  }));
}
