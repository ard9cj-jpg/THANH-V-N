export type VoiceName = "Kore" | "Puck" | "Charon" | "Fenrir" | "Zephyr";

export type TtsModelId =
  | "gemini-3.8-flash-tts"
  | "gemini-3.8-flash-lite-tts"
  | "gemini-3.1-flash-tts-preview"
  | "gemini-2.5-flash-preview-tts";

export type TtsModelPreference = "auto" | TtsModelId;

export type TtsCharacterTier = "main" | "supporting";

export interface TtsModelOption {
  value: TtsModelPreference;
  label: string;
  shortLabel: string;
  description: string;
  tierHint: "auto" | "premium" | "standard" | "economy";
}

export const TTS_MODEL_OPTIONS: TtsModelOption[] = [
  {
    value: "auto",
    label: "Tự động chia tầng (Khuyên dùng)",
    shortLabel: "Tự động",
    description:
      "Vai chính & Người kể ưu tiên 3.8 TTS; vai phụ / ít thoại (< 3 đoạn) tự chuyển sang 2.5 / 3.1 TTS tiết kiệm.",
    tierHint: "auto",
  },
  {
    value: "gemini-3.8-flash-lite-tts",
    label: "Gemini 3.8 Flash Lite TTS",
    shortLabel: "3.8 Lite",
    description: "Cân bằng tốc độ, độ tự nhiên và độ ổn định giọng nói.",
    tierHint: "standard",
  },
  {
    value: "gemini-3.8-flash-tts",
    label: "Gemini 3.8 Flash TTS",
    shortLabel: "3.8 Pro",
    description: "Biểu cảm sâu, khóa sắc thái và vùng miền sắc nét nhất.",
    tierHint: "premium",
  },
  {
    value: "gemini-3.1-flash-tts-preview",
    label: "Gemini 3.1 Flash TTS",
    shortLabel: "3.1 TTS",
    description: "Thế hệ 3.1 giúp san tải hạn mức cho vai phụ hoặc đọc dài.",
    tierHint: "economy",
  },
  {
    value: "gemini-2.5-flash-preview-tts",
    label: "Gemini 2.5 Flash TTS",
    shortLabel: "2.5 TTS",
    description: "Tiết kiệm hạn mức tối đa cho nhân vật phụ ít xuất hiện.",
    tierHint: "economy",
  },
];

export function getTtsModelOption(pref?: TtsModelPreference): TtsModelOption {
  return (
    TTS_MODEL_OPTIONS.find((opt) => opt.value === pref) || TTS_MODEL_OPTIONS[0]
  );
}

export function resolveCharacterTtsTier(
  character: Pick<Character, "id" | "role">,
  totalSegmentCount: number
): TtsCharacterTier {
  if (character.role === "narrator") return "main";
  if (character.id === "supporting_male" || character.id === "supporting_female") {
    return "supporting";
  }
  return totalSegmentCount < 3 ? "supporting" : "main";
}

export function resolveEffectiveTtsModel(
  character: Pick<Character, "id" | "role" | "ttsModel" | "lockedTtsModel">,
  totalSegmentCount: number
): TtsModelId {
  if (character.ttsModel && character.ttsModel !== "auto") {
    return character.ttsModel;
  }
  if (character.lockedTtsModel) {
    return character.lockedTtsModel;
  }
  const tier = resolveCharacterTtsTier(character, totalSegmentCount);
  return tier === "supporting"
    ? "gemini-3.1-flash-tts-preview"
    : "gemini-3.8-flash-lite-tts";
}

export type ReadingPace = "slow" | "natural" | "lively";

export type VoiceEngineMode = "ai" | "browser";

export type EnglishHandlingMode = "bilingual" | "phonetic" | "original";

export type RegionalAccent =
  | "bac_hanoi"
  | "bac_bo"
  | "trung_hue"
  | "trung_nghe"
  | "trung_quang"
  | "nam_saigon"
  | "nam_mientay"
  | "dong_bao";

export type SfxCategoryId =
  | "nature"
  | "daily"
  | "action"
  | "horror_historical"
  | "transport_space";

export type CustomSfxFolderId = `folder:${string}`;

export type SfxFolderId = SfxCategoryId | CustomSfxFolderId;

export type BuiltinSfxId =
  // Nature & Weather (8)
  | "rain"
  | "wind"
  | "ocean_waves"
  | "stream"
  | "birds"
  | "night"
  | "fire"
  | "thunder"
  // Daily Life & Ambience (9)
  | "door"
  | "door_creak"
  | "door_knock"
  | "door_lock"
  | "footsteps"
  | "phone_ring"
  | "message_ding"
  | "clock_tick"
  | "dishes_clink"
  // Action & Drama (12)
  | "crash"
  | "glass"
  | "splash"
  | "punch"
  | "kick_impact"
  | "slap"
  | "body_fall"
  | "bone_crack"
  | "sword_clash"
  | "gunshot"
  | "explosion"
  | "heartbeat"
  // Horror & Historical (22)
  | "crow"
  | "wolf_howl"
  | "temple_bell"
  | "horse_gallop"
  | "war_drum"
  | "eerie_whisper"
  | "horror_scream"
  | "ghost_laugh"
  | "monster_roar"
  | "midnight_bell"
  | "chain_drag"
  | "night_windchime"
  | "heavy_breathing"
  | "wall_knock"
  | "horror_jumpscare"
  | "creepy_musicbox"
  | "corpse_scratch"
  | "ghost_child_laugh"
  | "dark_drone"
  | "floorboard_creak"
  | "whispering_voices"
  | "grave_digging"
  // Transport & Spaces (5)
  | "car_horn"
  | "car_brake"
  | "train_horn"
  | "traffic"
  | "cafe_crowd";

export type SfxId = BuiltinSfxId | `custom:${string}`;

export type SfxMode = "oneshot" | "ambience";

export type SfxTiming = "start" | "middle" | "end";

export type SfxLevel = "soft" | "medium" | "strong";

export interface SegmentSfx {
  sfxId: SfxId;
  mode: SfxMode;
  /** Used for one-shot SFX; ambience always spans the full segment with soft fade-in/out */
  timing?: SfxTiming;
  level?: SfxLevel;
  customName?: string;
}

export interface RegionalAccentOption {
  value: RegionalAccent;
  label: string;
  shortLabel: string;
  description: string;
}

export const REGIONAL_ACCENT_OPTIONS: RegionalAccentOption[] = [
  {
    value: "bac_hanoi",
    label: "Chuẩn Bắc (Hà Nội)",
    shortLabel: "Bắc · Hà Nội",
    description: "Phát âm chuẩn mực, rõ ràng thanh điệu, dịu nhẹ",
  },
  {
    value: "bac_bo",
    label: "Bắc Bộ (Đời thường)",
    shortLabel: "Bắc Bộ",
    description: "Mộc mạc, gần gũi như lời ăn tiếng nói đồng bằng Bắc Bộ",
  },
  {
    value: "trung_hue",
    label: "Miền Trung (Huế)",
    shortLabel: "Trung · Huế",
    description: "Ngọt trầm, ngân nhẹ, đậm âm điệu cố đô",
  },
  {
    value: "trung_nghe",
    label: "Bắc Trung Bộ (Nghệ – Tĩnh)",
    shortLabel: "Nghệ – Tĩnh",
    description: "Rắn rỏi, chân chất, nặng thanh đặc trưng xứ Nghệ",
  },
  {
    value: "trung_quang",
    label: "Nam Trung Bộ (Quảng Nam – Đà Nẵng)",
    shortLabel: "Quảng – Đà",
    description: "Phóng khoáng, dứt khoát, âm sắc đặc trưng xứ Quảng",
  },
  {
    value: "nam_saigon",
    label: "Miền Nam (Sài Gòn)",
    shortLabel: "Nam · Sài Gòn",
    description: "Mềm mại, cởi mở, thanh điệu tự nhiên Nam Bộ",
  },
  {
    value: "nam_mientay",
    label: "Miền Tây Nam Bộ",
    shortLabel: "Miền Tây",
    description: "Chân tình, ngọt rặt miền Tây, kéo nhẹ âm điệu thân mật",
  },
  {
    value: "dong_bao",
    label: "Đồng bào địa phương (Tây Bắc / Tây Nguyên)",
    shortLabel: "Đồng bào vùng cao",
    description: "Mộc mạc, nhấn nhịp đều chân thật đặc trưng người vùng cao nói tiếng phổ thông",
  },
];

export function getRegionalAccentOption(
  accent?: RegionalAccent
): RegionalAccentOption {
  return (
    REGIONAL_ACCENT_OPTIONS.find((o) => o.value === accent) ||
    REGIONAL_ACCENT_OPTIONS[0]
  );
}

export interface PronunciationEntry {
  term: string;
  reading: string;
}

export interface Character {
  id: string;
  name: string;
  role: "narrator" | "character";
  gender?: "male" | "female";
  voiceName: VoiceName;
  ttsModel?: TtsModelPreference;
  /** Pinned concrete TTS model used for this character to prevent cross-model voice drift */
  lockedTtsModel?: TtsModelId;
  toneTag: string;
  voicePersona: string;
  inkColor: string;
  regionalAccent?: RegionalAccent;
  browserVoiceURI?: string;
  browserPitch?: number;
  browserRate?: number;
}

export interface ScriptSegment {
  id: string;
  characterId: string;
  text: string;
  emotion: string;
  pauseAfterMs: number;
  sfx?: SegmentSfx | null;
}

export type RadioWrapTone =
  | "midnight_warm"
  | "mystery_hook"
  | "nostalgic_calm";

export interface RadioWrapToneOption {
  value: RadioWrapTone;
  label: string;
  description: string;
}

export const RADIO_WRAP_TONE_OPTIONS: RadioWrapToneOption[] = [
  {
    value: "midnight_warm",
    label: "Ấm áp radio đêm",
    description: "Thủ thỉ, gần gũi, nhẹ nhàng như chương trình phát thanh khuya",
  },
  {
    value: "mystery_hook",
    label: "Bí ẩn gợi mở",
    description: "Gợi không khí hồi hộp, tò mò nhưng không tiết lộ tình tiết chính",
  },
  {
    value: "nostalgic_calm",
    label: "Sâu lắng hoài niệm",
    description: "Êm dịu, lắng đọng, hợp truyện tâm lý và đời thường",
  },
];

export interface EpisodeRadioWrap {
  introEnabled: boolean;
  outroEnabled: boolean;
  tone: RadioWrapTone;
  introText: string;
  outroText: string;
  /** Optional custom music preset ID for intro; undefined inherits episode/project outro music */
  introMusicPreset?: string;
  includeInExport: boolean;
  updatedAt: number;
}

export interface Episode {
  id: string;
  title: string;
  rawText: string;
  segments: ScriptSegment[];
  radioWrap?: EpisodeRadioWrap;
  createdAt: number;
  updatedAt: number;
}

export interface Story {
  id: string;
  title: string;
  author: string;
  summary: string;
  readingPace: ReadingPace;
  englishMode?: EnglishHandlingMode;
  pronunciationDict?: PronunciationEntry[];
  coverImage?: string;
  characters: Character[];
  episodes: Episode[];
  activeEpisodeId: string;
  createdAt: number;
  updatedAt: number;
}

export interface VoiceOption {
  value: VoiceName;
  label: string;
  descriptor: string;
}

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    value: "Charon",
    label: "Charon — Trầm ấm",
    descriptor: "Giọng trầm dày, điềm tĩnh, hợp người kể nam hoặc người lớn tuổi",
  },
  {
    value: "Kore",
    label: "Kore — Dịu dàng",
    descriptor: "Giọng ấm áp, rõ chữ, giàu cảm xúc, hợp người kể nữ hoặc nhân vật dịu dàng",
  },
  {
    value: "Fenrir",
    label: "Fenrir — Rắn rỏi",
    descriptor: "Giọng dứt khoát, có nội lực, hợp nhân vật nam cá tính hoặc kịch tính",
  },
  {
    value: "Puck",
    label: "Puck — Tươi sáng",
    descriptor: "Giọng linh hoạt, hóm hỉnh, hợp thanh niên trẻ hoặc nhân vật sôi nổi",
  },
  {
    value: "Zephyr",
    label: "Zephyr — Thanh thoát",
    descriptor: "Giọng nhẹ nhàng, trong trẻo, hợp thiếu nữ, trẻ nhỏ hoặc nhân vật trầm tư",
  },
];

export interface CharacterArchetype {
  label: string;
  voiceName: VoiceName;
  toneTag: string;
  voicePersona: string;
  regionalAccent?: RegionalAccent;
}

export const CHARACTER_ARCHETYPES: CharacterArchetype[] = [
  {
    label: "Người kể chuyện trầm ấm",
    voiceName: "Charon",
    toneTag: "Trầm ấm, thư thả",
    voicePersona:
      "Giọng kể chuyện nam trung niên trầm ấm, chậm rãi, biết lấy hơi nhẹ trước câu dài và buông nhịp dịu ở cuối câu.",
    regionalAccent: "bac_hanoi",
  },
  {
    label: "Người kể nữ truyền cảm",
    voiceName: "Kore",
    toneTag: "Dịu dàng, sâu lắng",
    voicePersona:
      "Giọng kể chuyện nữ êm ái, tự nhiên như đang thủ thỉ bên đèn sách, ngắt nghỉ tinh tế và giàu sắc thái.",
    regionalAccent: "bac_hanoi",
  },
  {
    label: "Ông lão hiền hậu",
    voiceName: "Charon",
    toneTag: "Khàn nhẹ, chiêm nghiệm",
    voicePersona:
      "Giọng ông lão ngoài sáu mươi, hơi khàn trầm giàu trải nghiệm, nói khoan thai, có những nhịp lấy hơi chậm rãi ấm áp.",
    regionalAccent: "bac_bo",
  },
  {
    label: "Thiếu nữ dịu dàng",
    voiceName: "Zephyr",
    toneTag: "Trong trẻo, mềm mại",
    voicePersona:
      "Giọng cô gái trẻ trong sáng, mềm mại, hơi thẹn thùng nhưng giàu cảm xúc, lên xuống giọng tự nhiên khi trò chuyện.",
    regionalAccent: "nam_saigon",
  },
  {
    label: "Chàng trai điềm đạm",
    voiceName: "Fenrir",
    toneTag: "Vững chãi, chân thành",
    voicePersona:
      "Giọng nam trẻ chững chạc, ấm và chắc tiếng, nhấn nhá tự nhiên, không lên gân, tạo cảm giác tin cậy.",
    regionalAccent: "bac_hanoi",
  },
  {
    label: "Bạn trẻ tinh nghịch",
    voiceName: "Puck",
    toneTag: "Hoạt bát, hóm hỉnh",
    voicePersona:
      "Giọng trẻ trung tươi vui, tiết tấu nhanh nhẹn, hay nhấn giọng tinh nghịch và bật cười tự nhiên khi nói.",
    regionalAccent: "nam_mientay",
  },
];

export const CHARACTER_INK_PALETTE = [
  "#1E3A8A",
  "#14532D",
  "#7C2D12",
  "#4C1D95",
  "#0F4C5C",
  "#78350F",
  "#831843",
  "#334155",
];

export const BREATH_CUES = [
  { token: "<breath>", label: "Lấy hơi", hint: "Nhịp hít hơi nhẹ tự nhiên" },
  { token: "<sigh>", label: "Thở dài", hint: "Tiếng thở khẽ đầy tâm trạng" },
  { token: "<laugh>", label: "Cười nhẹ", hint: "Tiếng cười bật ra tự nhiên" },
  { token: "<gasp>", label: "Giật mình", hint: "Hít hơi bất ngờ, ngạc nhiên" },
] as const;

export const PACE_LABELS: Record<ReadingPace, { label: string; desc: string }> = {
  slow: { label: "Chậm rãi", desc: "Lắng đọng như kể chuyện đêm khuya" },
  natural: { label: "Tự nhiên", desc: "Nhịp điệu đời thường, gần gũi" },
  lively: { label: "Sinh động", desc: "Tiết tấu nhanh nhẹn, giàu kịch tính" },
};
