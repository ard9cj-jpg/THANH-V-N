import { EnglishHandlingMode, PronunciationEntry } from "../types";

// Built-in Vietnamese phonetic glossary for common English words & acronyms
// frequently appearing in modern Vietnamese stories & dialogues.
export const BUILTIN_PHONETIC_MAP: Record<string, string> = {
  ok: "ô kê",
  okay: "ô kê",
  ceo: "xi i ô",
  cto: "xi ti ô",
  cfo: "xi ép ô",
  hr: "hát rờ",
  pr: "pi a",
  vip: "víp",
  ai: "ây ai",
  it: "ai ti",
  dna: "đê en a",
  usb: "iu ét bi",
  wifi: "oai phai",
  "wi-fi": "oai phai",
  tv: "ti vi",
  mc: "em xi",
  dj: "đi dây",
  gps: "gi pi ét",
  pdf: "pi đi ép",
  sms: "ét em ét",
  email: "i meo",
  gmail: "gờ meo",
  mail: "meo",
  deadline: "đét lai",
  meeting: "mít tinh",
  project: "prô giếch",
  team: "tim",
  boss: "bót",
  manager: "me ni giờ",
  director: "đai réc tờ",
  office: "óp phít",
  startup: "sờ ta ắp",
  marketing: "ma két tinh",
  sale: "seo",
  sales: "seo",
  review: "ri viu",
  feedback: "phít bách",
  report: "ri pót",
  brief: "bờ ríp",
  slide: "sờ lai",
  file: "phai",
  folder: "phâu đờ",
  link: "linh",
  app: "áp",
  web: "oép",
  website: "oép sai",
  online: "on lai",
  offline: "ọp lai",
  internet: "in tơ nét",
  laptop: "láp tóp",
  macbook: "mác búc",
  iphone: "ai phôn",
  ipad: "ai pát",
  airpods: "e pót",
  smartphone: "sờ mát phôn",
  phone: "phôn",
  bluetooth: "bờ lu tút",
  gopro: "gô pờ rô",
  hero: "hi rô",
  tefal: "tê phan",
  penthouse: "pen hao",
  neon: "nê ông",
  streamer: "sờ trim mơ",
  youtuber: "du túp bơ",
  tiktoker: "tích tốc cơ",
  vlogger: "vê lốc gơ",
  vlog: "vê lốc",
  blog: "bờ lốc",
  content: "con ten",
  creator: "cờ ri ây tờ",
  drone: "đờ rôn",
  flycam: "phờ lai cam",
  camera: "ca me ra",
  video: "vi đê ô",
  clip: "cờ líp",
  livestream: "lai sờ trim",
  podcast: "pót cát",
  playlist: "pờ lây lít",
  album: "an bum",
  chat: "chát",
  inbox: "in bốc",
  comment: "com men",
  like: "lai",
  share: "se",
  follow: "pho lâu",
  trend: "chen",
  drama: "đơ ra ma",
  crush: "cờ rớt",
  ship: "síp",
  fan: "phan",
  idol: "ai đồ",
  show: "sô",
  concert: "con sớt",
  hot: "hót",
  cool: "cun",
  cute: "kiu te",
  stress: "sờ trét",
  chill: "chiu",
  healing: "hiu linh",
  sorry: "xo ri",
  "thank you": "thanh kiu",
  thanks: "thanh",
  hello: "hê lô",
  hi: "hai",
  bye: "bai",
  goodbye: "gút bai",
  please: "pờ li",
  yes: "dét",
  no: "nô",
  coffee: "cóp phi",
  cafe: "cà phê",
  latte: "lát tê",
  espresso: "ét pờ rét xô",
  cappuccino: "ca pu chi nô",
  matcha: "mát cha",
  cocktail: "cốc tai",
  whisky: "uýt ki",
  whiskey: "uýt ki",
  champagne: "sâm panh",
  wine: "oai",
  bar: "ba",
  pub: "pắp",
  club: "cờ lắp",
  menu: "mê nu",
  order: "o đờ",
  bill: "biu",
  tip: "típ",
  voucher: "vau chờ",
  pizza: "pi da",
  pasta: "pát ta",
  steak: "bít tết",
  burger: "bơ gơ",
  hamburger: "ham bơ gơ",
  sandwich: "săng uých",
  salad: "xa lát",
  cookie: "cúc ki",
  cake: "kếch",
  "check-in": "chếch in",
  "check-out": "chếch ao",
  checkin: "chếch in",
  checkout: "chếch ao",
  hotel: "hô teo",
  resort: "ri zọt",
  villa: "vi la",
  homestay: "hôm sờ tây",
  tour: "tua",
  ticket: "tích kít",
  passport: "pát po",
  visa: "vi da",
  airport: "e pót",
  flight: "phờ lai",
  taxi: "tắc xi",
  bus: "buýt",
  metro: "mê trô",
  shop: "sốp",
  shopping: "sốp ping",
  mall: "mon",
  studio: "sờ tu đi ô",
  guitar: "ghi ta",
  piano: "pi a nô",
  violin: "vi ô lông",
  jazz: "da",
  rock: "rốc",
  pop: "pốp",
  facebook: "phây búc",
  youtube: "du túp",
  tiktok: "tích tốc",
  instagram: "in sờ ta gram",
  google: "gu gồ",
  netflix: "nét phờ lích",
  "new york": "Niu Oóc",
  london: "Luân Đôn",
  paris: "Pa ri",
  tokyo: "Tô ki ô",
  seoul: "Xơ un",
  bangkok: "Băng Cốc",
  singapore: "Xinh ga po",
  shanghai: "Thượng Hải",
};

// Common Vietnamese words without diacritics so our English detector avoids false positives
const VIETNAMESE_PLAIN_WORDS = new Set([
  "a", "ai", "an", "anh", "ao", "ba", "ban", "bao", "bay", "be", "ben", "bi", "bia", "binh",
  "bo", "bon", "bong", "buon", "ca", "cac", "cai", "cam", "can", "cao", "cay", "cha", "chan",
  "chao", "chau", "che", "chi", "chia", "chim", "chin", "cho", "choi", "chon", "chu", "chua",
  "chung", "co", "con", "cong", "cua", "cung", "da", "dan", "dang", "dao", "dau", "day", "de",
  "dem", "den", "di", "do", "doi", "dong", "du", "dua", "dung", "em", "ga", "gan", "gap", "gia",
  "giao", "gio", "giu", "goi", "ha", "hai", "han", "hang", "hat", "hay", "he", "hen", "het",
  "hoa", "hoc", "hoi", "hom", "hon", "hong", "huong", "in", "ke", "kem", "ken", "keo", "khac",
  "khach", "khe", "khi", "kho", "khoa", "khoi", "khong", "khu", "kia", "kim", "kinh", "la",
  "lai", "lam", "lan", "lang", "lao", "lau", "le", "len", "lien", "linh", "lo", "loi", "lon",
  "long", "luc", "luon", "ma", "mai", "man", "mang", "mat", "mau", "may", "me", "men", "mi",
  "minh", "mo", "moi", "mon", "mong", "mot", "mua", "mui", "muon", "na", "nam", "nan", "nang",
  "nao", "nay", "ne", "nem", "nen", "neu", "nga", "ngai", "ngan", "ngang", "ngay", "nghe",
  "nghi", "ngo", "ngoi", "ngon", "ngu", "ngung", "nha", "nhac", "nham", "nhan", "nhanh",
  "nhao", "nhau", "nhe", "nhi", "nhieu", "nhin", "nho", "nhu", "nhung", "niem", "nin", "no",
  "noi", "non", "nong", "nu", "nua", "nui", "nuoc", "o", "oi", "om", "on", "ong", "pha",
  "phai", "phan", "phat", "phe", "phi", "pho", "phong", "phu", "phut", "qua", "quan", "quang",
  "quay", "que", "quen", "ra", "ran", "rang", "rat", "re", "rieng", "ro", "roi", "rong", "ru",
  "run", "rung", "sa", "sai", "san", "sang", "sao", "sau", "se", "sen", "si", "sinh", "so",
  "soi", "song", "su", "sua", "suoi", "suong", "ta", "tai", "tam", "tan", "tang", "tao", "tap",
  "tat", "tau", "tay", "te", "ten", "tha", "thai", "tham", "than", "thang", "thanh", "thao",
  "thap", "that", "thay", "the", "them", "theo", "thi", "thich", "thien", "thieu", "tho",
  "thoi", "thong", "thu", "thua", "thuan", "thuc", "thue", "thui", "thung", "thuoc", "thuong",
  "ti", "tia", "tien", "tieng", "tim", "tin", "tinh", "to", "toa", "toc", "toi", "tom", "ton",
  "tong", "tot", "tra", "trai", "tram", "tran", "trang", "tranh", "trao", "tre", "tren",
  "treo", "tri", "trien", "tro", "troi", "tron", "trong", "tru", "trua", "truc", "trung",
  "truoc", "tu", "tuan", "tui", "tung", "tuoi", "tuong", "tuy", "tuyen", "ua", "uong", "va",
  "vai", "van", "vang", "vao", "vay", "ve", "ven", "vet", "vi", "viec", "vien", "viet", "vinh",
  "vo", "voi", "vong", "vu", "vua", "vui", "vung", "vuon", "vuot", "xa", "xam", "xanh", "xau",
  "xe", "xem", "xen", "xi", "xin", "xinh", "xo", "xoa", "xoay", "xom", "xong", "xu", "xua",
  "xuan", "xuat", "xui", "xung", "xuong", "y", "yeu", "yen",
]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasVietnameseDiacritics(word: string): boolean {
  return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(
    word
  );
}

/**
 * Heuristically determines whether a standalone Latin word inside Vietnamese
 * text is an English / foreign word or acronym (avoiding false positives on Vietnamese).
 */
export function isLikelyEnglishToken(rawToken: string): boolean {
  const token = rawToken.replace(/^['"(\[]+|['").,:;!?…\]]+$/g, "");
  if (!token || token.length < 2) return false;
  if (!/^[A-Za-z][A-Za-z0-9'-]*$/.test(token)) return false;
  if (hasVietnameseDiacritics(token)) return false;

  const lower = token.toLowerCase();
  if (lower in BUILTIN_PHONETIC_MAP) return true;
  if (VIETNAMESE_PLAIN_WORDS.has(lower)) return false;

  // All-caps acronyms like CEO, VIP, DNA, NASA, FBI, AI, IT
  if (/^[A-Z]{2,6}$/.test(token)) return true;

  // Letters not native to Vietnamese alphabet: f, j, w, z
  if (/[fjwz]/i.test(token)) return true;

  // Common English consonant clusters / endings never occurring in Vietnamese
  if (
    /^(bl|br|cl|cr|dr|fl|fr|gl|gr|pl|pr|sc|sh|sk|sl|sm|sn|sp|st|sw|tw|wr)/i.test(
      lower
    ) ||
    /(ck|sh|tch|dge|ght|tion|sion|ment|ness|able|ible|ship|hood|less|ward|ing|ed|er|ly|ous|ive|ist|ism|ize|ise|ey|ow|ew|aw|oo|ee|ea|ou|ai|ie|bb|dd|ff|gg|ll|mm|nn|pp|rr|ss|tt|zz)$/i.test(
      lower
    ) ||
    /(ck|sh|gh|wh|kn|wr|qu|x|v[bcdfghjklmnpqrstvwxz]|[bcdfghjklmnpqrstvwxz]{3})/i.test(
      lower
    )
  ) {
    return true;
  }

  // Words ending with English final consonants impossible in Vietnamese (b, d, f, g, k, l, r, s, v, x, z)
  if (/[bdfgklrsvxz]$/i.test(lower) && !/(ng|nh|ch)$/i.test(lower)) {
    return true;
  }

  return false;
}

/**
 * Replaces matching dictionary entries (longest terms first) using Unicode-aware
 * word boundaries so partial Vietnamese syllables are never corrupted.
 */
function replaceEntries(
  text: string,
  entries: Array<{ term: string; reading: string }>
): string {
  if (!text || entries.length === 0) return text;
  const sorted = [...entries]
    .filter((e) => e.term.trim().length > 0 && e.reading.trim().length > 0)
    .sort((a, b) => b.term.length - a.term.length);

  let result = text;
  for (const entry of sorted) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(entry.term.trim())}(?![\\p{L}\\p{N}])`,
      "giu"
    );
    result = result.replace(pattern, entry.reading.trim());
  }
  return result;
}

/**
 * Applies custom user/AI pronunciation dictionary and (in phonetic mode) the
 * built-in English-to-Vietnamese phonetic glossary while keeping <breath> cues intact.
 */
export function applyPronunciationProcessing(
  text: string,
  mode: EnglishHandlingMode,
  customDict: PronunciationEntry[] = []
): string {
  if (!text) return text;

  // Protect expressive cue tags like <breath>, <sigh>, <laugh>, <gasp>
  const parts = text.split(/(<(?:breath|sigh|laugh|gasp)>)/gi);
  const builtinEntries =
    mode === "phonetic"
      ? Object.entries(BUILTIN_PHONETIC_MAP).map(([term, reading]) => ({
          term,
          reading,
        }))
      : [];

  return parts
    .map((part) => {
      if (/^<(?:breath|sigh|laugh|gasp)>$/i.test(part)) return part;
      let processed = replaceEntries(part, customDict);
      if (mode === "phonetic" && builtinEntries.length > 0) {
        processed = replaceEntries(processed, builtinEntries);
      }
      return processed;
    })
    .join("");
}

export interface BilingualChunk {
  text: string;
  lang: "vi" | "en";
}

/**
 * Splits a Vietnamese sentence containing embedded English words/phrases into
 * alternating Vietnamese and English spans so browser SpeechSynthesis can read
 * English spans with an English voice instead of mangled Vietnamese spelling.
 */
export function splitBilingualChunks(text: string): BilingualChunk[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Tokenize keeping whitespace attached cleanly
  const tokens = trimmed.split(/(\s+)/);
  const rawChunks: BilingualChunk[] = [];

  for (const tok of tokens) {
    if (!tok) continue;
    if (/^\s+$/.test(tok)) {
      if (rawChunks.length > 0) {
        rawChunks[rawChunks.length - 1].text += tok;
      }
      continue;
    }

    const lang: "vi" | "en" = isLikelyEnglishToken(tok) ? "en" : "vi";
    if (rawChunks.length > 0 && rawChunks[rawChunks.length - 1].lang === lang) {
      rawChunks[rawChunks.length - 1].text += tok;
    } else {
      rawChunks.push({ text: tok, lang });
    }
  }

  return rawChunks
    .map((c) => ({ ...c, text: c.text.trim() }))
    .filter((c) => c.text.length > 0);
}

/**
 * Quickly scans text locally to preview how many English terms / acronyms exist.
 */
export function detectEnglishTermsInText(text: string): string[] {
  const clean = text.replace(/<(?:breath|sigh|laugh|gasp)>/gi, " ");
  const matches = clean.match(/[A-Za-z][A-Za-z0-9'-]*/g) || [];
  const seen = new Map<string, string>();
  for (const token of matches) {
    if (isLikelyEnglishToken(token)) {
      const key = token.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, token);
      }
    }
  }
  return Array.from(seen.values());
}
