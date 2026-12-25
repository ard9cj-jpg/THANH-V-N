import { Character, Episode, ScriptSegment } from "../types";

export const SUPPORTING_MALE_ID = "supporting_male";
export const SUPPORTING_FEMALE_ID = "supporting_female";

export function isSupportingCharacterId(id: string): boolean {
  return id === SUPPORTING_MALE_ID || id === SUPPORTING_FEMALE_ID;
}

export function createSupportingMaleCharacter(): Character {
  return {
    id: SUPPORTING_MALE_ID,
    name: "Nhân vật phụ (Nam)",
    role: "character",
    gender: "male",
    voiceName: "Fenrir",
    regionalAccent: "bac_hanoi",
    toneTag: "Tự nhiên, linh hoạt",
    voicePersona:
      "Giọng nam đời thường rõ chữ, tiết tấu linh hoạt tự nhiên, dùng chung cho các nhân vật phụ nam ít lời thoại trong truyện.",
    inkColor: "#334155",
  };
}

export function createSupportingFemaleCharacter(): Character {
  return {
    id: SUPPORTING_FEMALE_ID,
    name: "Nhân vật phụ (Nữ)",
    role: "character",
    gender: "female",
    voiceName: "Zephyr",
    regionalAccent: "bac_hanoi",
    toneTag: "Trong trẻo, linh hoạt",
    voicePersona:
      "Giọng nữ đời thường trong trẻo, tự nhiên và rõ chữ, dùng chung cho các nhân vật phụ nữ ít lời thoại trong truyện.",
    inkColor: "#831843",
  };
}

function normalizeVi(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

const FEMALE_KEYWORDS = [
  "co ",
  " co",
  "chi ",
  "ba ",
  "me ",
  "nang",
  "thieu nu",
  "co gai",
  "phu nu",
  "em gai",
  "mo ",
  "di ",
  "thim ",
  "tieu thu",
  "phu nhan",
  "hoang hau",
  "cong chua",
  "vo ",
  "bac gai",
  "nu ",
  "giong nu",
  "y ta",
  "a hoan",
  "nha hoan",
  "my nhan",
  "nuong",
  "co giao",
  "ba lao",
  "cu ba",
  "be gai",
];

const MALE_KEYWORDS = [
  "anh ",
  "chu ",
  "ong ",
  "bac trai",
  "cu ong",
  "lao ",
  "han ",
  "ga ",
  "ten ",
  "chang",
  "nam ",
  "giong nam",
  "dan ong",
  "cau ",
  "thay ",
  "canh sat",
  "linh ",
  "tuong ",
  "vua ",
  "hoang tu",
  "su phu",
  "dai ca",
  "tieu nhi",
  "bao ve",
  "tai xe",
  "bo ",
  "cha ",
  "con trai",
  "be trai",
  "thanh nien",
  "chu quan",
];

/**
 * Infers gender ("male" | "female") using explicit AI gender tag first,
 * then Vietnamese honorifics/persona keywords, then base Gemini voice timbre.
 */
export function inferCharacterGender(char: Character): "male" | "female" {
  if (char.gender === "female" || char.gender === "male") {
    return char.gender;
  }

  const namePad = ` ${normalizeVi(char.name)} `;
  const personaPad = ` ${normalizeVi(`${char.toneTag} ${char.voicePersona}`)} `;

  // Check explicit character name cues first (strongest signal)
  const nameFemale = FEMALE_KEYWORDS.some((kw) => namePad.includes(kw));
  const nameMale = MALE_KEYWORDS.some((kw) => namePad.includes(kw));
  if (nameFemale && !nameMale) return "female";
  if (nameMale && !nameFemale) return "male";

  // Next check voice persona cues
  const personaFemale =
    personaPad.includes(" nu ") ||
    personaPad.includes("giong nu") ||
    personaPad.includes("phu nu") ||
    personaPad.includes("thieu nu") ||
    personaPad.includes("co gai") ||
    personaPad.includes("ba lao");
  const personaMale =
    personaPad.includes(" nam ") ||
    personaPad.includes("giong nam") ||
    personaPad.includes("dan ong") ||
    personaPad.includes("ong lao") ||
    personaPad.includes("thanh nien");
  if (personaFemale && !personaMale) return "female";
  if (personaMale && !personaFemale) return "male";

  // Fallback to assigned Gemini voice timbre
  if (char.voiceName === "Kore" || char.voiceName === "Zephyr") {
    return "female";
  }
  return "male";
}

export interface ConsolidateEpisodeResult {
  characters: Character[];
  segments: ScriptSegment[];
  mergedCount: number;
  mergedNames: string[];
}

/**
 * Consolidates newly introduced one-segment minor characters in a full episode
 * into shared "Nhân vật phụ (Nam)" and "Nhân vật phụ (Nữ)" roles.
 * Always preserves:
 * - Narrator
 * - Any character already present in prior chapters (protectedCharacterIds)
 * - Existing supporting_male / supporting_female roles
 * - Any character appearing in >= minSegments (default 2) segments in the episode
 */
export function consolidateEpisodeMinorCharacters(params: {
  characters: Character[];
  segments: ScriptSegment[];
  protectedCharacterIds?: Set<string>;
  minSegments?: number;
}): ConsolidateEpisodeResult {
  const minSegments = params.minSegments ?? 2;
  const protectedIds = params.protectedCharacterIds ?? new Set<string>();

  const segCountByChar = new Map<string, number>();
  for (const seg of params.segments) {
    segCountByChar.set(seg.characterId, (segCountByChar.get(seg.characterId) || 0) + 1);
  }

  const remap = new Map<string, string>();
  const mergedNames: string[] = [];
  let needsMaleSupporting = false;
  let needsFemaleSupporting = false;

  const keptCharacters: Character[] = [];

  for (const char of params.characters) {
    const isProtected =
      char.role === "narrator" ||
      isSupportingCharacterId(char.id) ||
      protectedIds.has(char.id);
    const count = segCountByChar.get(char.id) || 0;

    if (isProtected || count >= minSegments) {
      keptCharacters.push(char);
      continue;
    }

    // Newly introduced character with < minSegments (typically 1 segment or 0)
    if (count > 0) {
      const gender = inferCharacterGender(char);
      const targetId =
        gender === "female" ? SUPPORTING_FEMALE_ID : SUPPORTING_MALE_ID;
      remap.set(char.id, targetId);
      mergedNames.push(char.name);
      if (gender === "female") {
        needsFemaleSupporting = true;
      } else {
        needsMaleSupporting = true;
      }
    }
    // Note: 0-segment brand-new hallucinated/unused characters are also quietly dropped
  }

  if (remap.size === 0 && keptCharacters.length === params.characters.length) {
    return {
      characters: params.characters,
      segments: params.segments,
      mergedCount: 0,
      mergedNames: [],
    };
  }

  const finalCharacters = [...keptCharacters];
  if (
    needsMaleSupporting &&
    !finalCharacters.some((c) => c.id === SUPPORTING_MALE_ID)
  ) {
    finalCharacters.push(createSupportingMaleCharacter());
  }
  if (
    needsFemaleSupporting &&
    !finalCharacters.some((c) => c.id === SUPPORTING_FEMALE_ID)
  ) {
    finalCharacters.push(createSupportingFemaleCharacter());
  }

  const finalSegments = params.segments.map((seg) => {
    const mappedId = remap.get(seg.characterId);
    return mappedId ? { ...seg, characterId: mappedId } : seg;
  });

  return {
    characters: finalCharacters,
    segments: finalSegments,
    mergedCount: mergedNames.length,
    mergedNames,
  };
}

export interface StoryMinorConsolidationPreview {
  candidates: Character[];
  maleCount: number;
  femaleCount: number;
}

/**
 * Finds one-segment minor characters across an entire existing story that can be safely
 * merged into Supporting Male / Supporting Female roles.
 * Never touches: narrator, existing supporting roles, or any character with >= minSegments
 * total lines or appearing across 2+ episodes.
 */
export function findConsolidatableStoryMinorCharacters(
  characters: Character[],
  episodes: Episode[],
  minSegments = 2
): StoryMinorConsolidationPreview {
  const totalLines = new Map<string, number>();
  const epAppearances = new Map<string, number>();

  for (const ep of episodes) {
    const seenInEp = new Set<string>();
    for (const seg of ep.segments || []) {
      totalLines.set(seg.characterId, (totalLines.get(seg.characterId) || 0) + 1);
      seenInEp.add(seg.characterId);
    }
    seenInEp.forEach((cid) => {
      epAppearances.set(cid, (epAppearances.get(cid) || 0) + 1);
    });
  }

  const candidates: Character[] = [];
  let maleCount = 0;
  let femaleCount = 0;

  for (const char of characters) {
    if (char.role === "narrator" || isSupportingCharacterId(char.id)) {
      continue;
    }
    const lines = totalLines.get(char.id) || 0;
    const eps = epAppearances.get(char.id) || 0;
    // Merge only rare 1-segment (or 0-segment) characters that never recur across chapters
    if (lines < minSegments && eps <= 1) {
      candidates.push(char);
      if (lines > 0) {
        if (inferCharacterGender(char) === "female") {
          femaleCount += 1;
        } else {
          maleCount += 1;
        }
      }
    }
  }

  return { candidates, maleCount, femaleCount };
}

/**
 * Executes the quick-merge of minor characters across an entire existing story.
 */
export function consolidateStoryMinorCharacters(
  characters: Character[],
  episodes: Episode[],
  minSegments = 2
): {
  characters: Character[];
  episodes: Episode[];
  mergedCount: number;
} {
  const { candidates } = findConsolidatableStoryMinorCharacters(
    characters,
    episodes,
    minSegments
  );
  if (candidates.length === 0) {
    return { characters, episodes, mergedCount: 0 };
  }

  const candidateIds = new Set(candidates.map((c) => c.id));
  const remap = new Map<string, string>();
  let needsMale = false;
  let needsFemale = false;

  const linesByChar = new Map<string, number>();
  for (const ep of episodes) {
    for (const seg of ep.segments || []) {
      linesByChar.set(seg.characterId, (linesByChar.get(seg.characterId) || 0) + 1);
    }
  }

  for (const char of candidates) {
    if ((linesByChar.get(char.id) || 0) > 0) {
      const g = inferCharacterGender(char);
      const targetId = g === "female" ? SUPPORTING_FEMALE_ID : SUPPORTING_MALE_ID;
      remap.set(char.id, targetId);
      if (g === "female") needsFemale = true;
      else needsMale = true;
    }
  }

  const nextCharacters = characters.filter((c) => !candidateIds.has(c.id));
  if (needsMale && !nextCharacters.some((c) => c.id === SUPPORTING_MALE_ID)) {
    nextCharacters.push(createSupportingMaleCharacter());
  }
  if (needsFemale && !nextCharacters.some((c) => c.id === SUPPORTING_FEMALE_ID)) {
    nextCharacters.push(createSupportingFemaleCharacter());
  }

  const nextEpisodes = episodes.map((ep) => ({
    ...ep,
    segments: (ep.segments || []).map((seg) => {
      const mapped = remap.get(seg.characterId);
      return mapped ? { ...seg, characterId: mapped } : seg;
    }),
  }));

  return {
    characters: nextCharacters,
    episodes: nextEpisodes,
    mergedCount: candidates.length,
  };
}
