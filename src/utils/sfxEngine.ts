import {
  BuiltinSfxId,
  CustomSfxFolderId,
  SegmentSfx,
  SfxCategoryId,
  SfxFolderId,
  SfxId,
  SfxLevel,
  SfxMode,
  SfxTiming,
} from "../types";
import { deleteCachedAudio, getCachedAudio, setCachedAudio } from "./storage";
import { extractWavPcm } from "./wavStitcher";

export const SFX_LIBRARY_CHANGED_EVENT = "thanhvan:sfx-library-changed";

export interface SfxCategoryInfo {
  id: SfxCategoryId;
  label: string;
  shortLabel: string;
}

export const SFX_CATEGORIES: SfxCategoryInfo[] = [
  { id: "nature", label: "Thiên nhiên & Thời tiết", shortLabel: "Thiên nhiên" },
  { id: "daily", label: "Đời sống & Sinh hoạt", shortLabel: "Đời sống" },
  { id: "action", label: "Hành động & Kịch tính", shortLabel: "Hành động" },
  { id: "horror_historical", label: "Kinh dị & Cổ trang", shortLabel: "Kinh dị · Cổ trang" },
  { id: "transport_space", label: "Giao thông & Không gian", shortLabel: "Giao thông · Không gian" },
];

export interface SfxPresetInfo {
  id: BuiltinSfxId;
  category: SfxCategoryId;
  label: string;
  shortLabel: string;
  mode: SfxMode;
  defaultTiming: SfxTiming;
  hint: string;
  keywords: string;
  url: string;
}

export interface CustomSfxFolder {
  id: CustomSfxFolderId;
  name: string;
  createdAt: number;
}

export interface CustomSfxEntry {
  id: `custom:${string}`;
  name: string;
  mode: SfxMode;
  folderId?: SfxFolderId;
  durationSec?: number;
  updatedAt?: number;
}

export interface BuiltinSfxOverrideMeta {
  fileName: string;
  durationSec: number;
  updatedAt: number;
}

function notifySfxLibraryChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(SFX_LIBRARY_CHANGED_EVENT));
  }
}

export const SFX_CATALOG: SfxPresetInfo[] = [
  // 1. Thiên nhiên & Thời tiết (8)
  {
    id: "rain",
    category: "nature",
    label: "Mưa rơi ào ào / Mưa rào",
    shortLabel: "Mưa rơi",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Mưa tầm tã, mưa rào, hạt mưa lộp độp",
    keywords: "mua rao ao ao tam ta lop dop thoi tiet",
    url: "/assets/sfx/rain.wav",
  },
  {
    id: "thunder",
    category: "nature",
    label: "Sấm chớp nổ vang",
    shortLabel: "Sấm chớp",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Sấm rền, sét đánh, ầm ầm",
    keywords: "sam chop set danh am am giong bao",
    url: "/assets/sfx/thunder.wav",
  },
  {
    id: "wind",
    category: "nature",
    label: "Gió rít / Giông bão",
    shortLabel: "Gió rít",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Gió thổi mạnh, vi vu, bão tố",
    keywords: "gio rit bao to vi vu thoi manh",
    url: "/assets/sfx/wind.wav",
  },
  {
    id: "ocean_waves",
    category: "nature",
    label: "Sóng biển rì rào",
    shortLabel: "Sóng biển",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Bãi biển, sóng vỗ bờ, gió biển",
    keywords: "song bien ri rao bai bien vo bo dai duong",
    url: "/assets/sfx/ocean_waves.wav",
  },
  {
    id: "stream",
    category: "nature",
    label: "Suối chảy róc rách",
    shortLabel: "Suối chảy",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Con suối, khe nước, thác nhỏ trong rừng",
    keywords: "suoi chay roc rach khe nuoc rung nui",
    url: "/assets/sfx/stream.wav",
  },
  {
    id: "birds",
    category: "nature",
    label: "Chim hót ban mai",
    shortLabel: "Chim hót",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Buổi sáng yên bình, vườn cây, chim kêu líu lo",
    keywords: "chim hot ban mai sang som liu lo vuon cay",
    url: "/assets/sfx/birds.wav",
  },
  {
    id: "night",
    category: "nature",
    label: "Đêm khuya / Tiếng dế",
    shortLabel: "Đêm khuya",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Tĩnh mịch, rừng đêm, dế kêu rả rích",
    keywords: "dem khuya tieng de tinh mich rung dem",
    url: "/assets/sfx/night.wav",
  },
  {
    id: "fire",
    category: "nature",
    label: "Lửa trại / Bếp lửa tí tách",
    shortLabel: "Lửa cháy",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Bếp lửa, lửa trại, củi cháy tí tách",
    keywords: "lua trai bep lua ti tach dam chay cui",
    url: "/assets/sfx/fire.wav",
  },

  // 2. Đời sống & Sinh hoạt (9)
  {
    id: "door",
    category: "daily",
    label: "Đóng sầm cửa mạnh",
    shortLabel: "Đóng cửa",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Sập cửa, đóng sầm, mở cửa mạnh",
    keywords: "dong sam cua sap cua canh cua",
    url: "/assets/sfx/door.wav",
  },
  {
    id: "door_creak",
    category: "daily",
    label: "Cửa gỗ mở cọt kẹt",
    shortLabel: "Cửa cọt kẹt",
    mode: "oneshot",
    defaultTiming: "start",
    hint: "Đẩy cửa cũ, bản lề kêu kẽo kẹt",
    keywords: "cua go cot ket keo ket mo cua cu",
    url: "/assets/sfx/door_creak.wav",
  },
  {
    id: "door_knock",
    category: "daily",
    label: "Tiếng gõ cửa (cốc cốc)",
    shortLabel: "Gõ cửa",
    mode: "oneshot",
    defaultTiming: "start",
    hint: "Gõ cửa gỗ ba tiếng cốc cốc cốc",
    keywords: "go cua coc coc khach den",
    url: "/assets/sfx/door_knock.wav",
  },
  {
    id: "door_lock",
    category: "daily",
    label: "Tiếng khóa / Mở ổ khóa",
    shortLabel: "Khóa cửa",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Vặn chìa khóa, bấm chốt khóa cửa cạch",
    keywords: "khoa cua chia khoa chot cua cach",
    url: "/assets/sfx/door_lock.wav",
  },
  {
    id: "footsteps",
    category: "daily",
    label: "Tiếng bước chân",
    shortLabel: "Bước chân",
    mode: "oneshot",
    defaultTiming: "start",
    hint: "Lộp cộp, chạy vội, bước đi trên sàn",
    keywords: "buoc chan lop cop chay voi di lai",
    url: "/assets/sfx/footsteps.wav",
  },
  {
    id: "phone_ring",
    category: "daily",
    label: "Chuông điện thoại reo",
    shortLabel: "Điện thoại",
    mode: "oneshot",
    defaultTiming: "start",
    hint: "Điện thoại đổ chuông reng reng",
    keywords: "chuong dien thoai reo reng goi den",
    url: "/assets/sfx/phone_ring.wav",
  },
  {
    id: "message_ding",
    category: "daily",
    label: "Tiếng tin nhắn / Thông báo",
    shortLabel: "Tin nhắn",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Ting ting, điện thoại báo tin nhắn mới",
    keywords: "tin nhan thong bao ting ting chuong nho",
    url: "/assets/sfx/message_ding.wav",
  },
  {
    id: "clock_tick",
    category: "daily",
    label: "Đồng hồ tích tắc",
    shortLabel: "Đồng hồ",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Đồng hồ quả lắc tích tắc trong phòng vắng",
    keywords: "dong ho tich tac qua lac thoi gian",
    url: "/assets/sfx/clock_tick.wav",
  },
  {
    id: "dishes_clink",
    category: "daily",
    label: "Chén bát / Ly tách va chạm",
    shortLabel: "Ly tách",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Đặt tách trà, chạm ly, dọn chén bát",
    keywords: "chen bat ly tach tra ca phe cham ly leng keng",
    url: "/assets/sfx/dishes_clink.wav",
  },

  // 3. Hành động & Kịch tính (12)
  {
    id: "crash",
    category: "action",
    label: "Tiếng rầm / Va chạm mạnh",
    shortLabel: "Tiếng rầm",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Rầm, uỳnh, đổ sập, va đập dữ dội",
    keywords: "ram uynh va cham do sap dap ban",
    url: "/assets/sfx/crash.wav",
  },
  {
    id: "glass",
    category: "action",
    label: "Tiếng kính vỡ choang",
    shortLabel: "Kính vỡ",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Choang, gương/kính hoặc cốc vỡ tan",
    keywords: "kinh vo choang do vo guong coc",
    url: "/assets/sfx/glass.wav",
  },
  {
    id: "splash",
    category: "action",
    label: "Tiếng nước tạt / Rơi tõm",
    shortLabel: "Nước tạt",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Rơi tõm xuống sông/ao, nước bắn tung tóe",
    keywords: "nuoc tat roi tom nhay xuong song ho",
    url: "/assets/sfx/splash.wav",
  },
  {
    id: "punch",
    category: "action",
    label: "Tiếng đấm / Va đập thân thể",
    shortLabel: "Đấm va đập",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Cú đấm trúng đích, đánh cận chiến",
    keywords: "dam danh nhau va dap huych can chien",
    url: "/assets/sfx/punch.wav",
  },
  {
    id: "kick_impact",
    category: "action",
    label: "Cú đá mạnh / Đá trúng đích",
    shortLabel: "Cú đá mạnh",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Tung cước, đá văng, cú đá uy lực khi giao đấu",
    keywords: "da manh tung cuoc da vang danh nhau can chien vo thuat",
    url: "/assets/sfx/kick_impact.wav",
  },
  {
    id: "slap",
    category: "action",
    label: "Cái tát vang (chát)",
    shortLabel: "Cái tát",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Tát thẳng mặt kêu chát một tiếng đanh gọn",
    keywords: "cai tat chat tat mat vung tay danh nhau",
    url: "/assets/sfx/slap.wav",
  },
  {
    id: "body_fall",
    category: "action",
    label: "Quật ngã / Ngã rầm xuống đất",
    shortLabel: "Quật ngã",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Bị quật ngã, ngã huỵch xuống sàn, vật lộn",
    keywords: "quat nga nga ram xuong dat huych nga sap vat lon danh nhau",
    url: "/assets/sfx/body_fall.wav",
  },
  {
    id: "bone_crack",
    category: "action",
    label: "Tiếng xương gãy / Rắc rợn",
    shortLabel: "Xương gãy",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Tiếng rắc khô khốc khi gãy xương, bẻ khớp, đòn hiểm",
    keywords: "xuong gay rac khop be co danh nhau bao luc kinh di",
    url: "/assets/sfx/bone_crack.wav",
  },
  {
    id: "sword_clash",
    category: "action",
    label: "Kiếm va loảng xoảng",
    shortLabel: "Kiếm va",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Đao kiếm giao tranh, rút kiếm, keng keng",
    keywords: "kiem va dao kiem loang xoang keng vo hiep",
    url: "/assets/sfx/sword_clash.wav",
  },
  {
    id: "gunshot",
    category: "action",
    label: "Tiếng súng nổ",
    shortLabel: "Súng nổ",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Đoàng, phát súng vang lên dứt khoát",
    keywords: "sung no doang ban sung dan",
    url: "/assets/sfx/gunshot.wav",
  },
  {
    id: "explosion",
    category: "action",
    label: "Tiếng nổ lớn / Rung chuyển",
    shortLabel: "Nổ lớn",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Bom nổ, vụ nổ ầm vang rung đất",
    keywords: "no lon bom no am vang rung chuyen",
    url: "/assets/sfx/explosion.wav",
  },
  {
    id: "heartbeat",
    category: "action",
    label: "Tim đập thình thịch",
    shortLabel: "Tim đập",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Hồi hộp, căng thẳng, lo âu tột độ",
    keywords: "tim dap thinh thich hoi hop cang thang so hai",
    url: "/assets/sfx/heartbeat.wav",
  },

  // 4. Kinh dị & Cổ trang (14)
  {
    id: "crow",
    category: "horror_historical",
    label: "Tiếng quạ kêu rợn người",
    shortLabel: "Quạ kêu",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Quạ đen kêu quác quác giữa chiều tà/đêm vắng",
    keywords: "qua keu quac quac kinh di am u",
    url: "/assets/sfx/crow.wav",
  },
  {
    id: "wolf_howl",
    category: "horror_historical",
    label: "Tiếng sói hú đêm khuya",
    shortLabel: "Sói hú",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Sói tru vọng từ rừng sâu, hoang vu",
    keywords: "soi hu tru dem khuya rung sau ma mi",
    url: "/assets/sfx/wolf_howl.wav",
  },
  {
    id: "temple_bell",
    category: "horror_historical",
    label: "Chuông chùa ngân vang",
    shortLabel: "Chuông chùa",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Tiếng chuông đồng boong ngân sâu lắng cổ kính",
    keywords: "chuong chua boong co trang linh thieng nha tho",
    url: "/assets/sfx/temple_bell.wav",
  },
  {
    id: "horse_gallop",
    category: "horror_historical",
    label: "Vó ngựa phi dồn dập",
    shortLabel: "Vó ngựa",
    mode: "oneshot",
    defaultTiming: "start",
    hint: "Ngựa phi nước đại, kỵ binh, xe ngựa",
    keywords: "vo ngua phi ky binh co trang chien ma",
    url: "/assets/sfx/horse_gallop.wav",
  },
  {
    id: "war_drum",
    category: "horror_historical",
    label: "Trống trận thúc giục",
    shortLabel: "Trống trận",
    mode: "oneshot",
    defaultTiming: "start",
    hint: "Tiếng trống đồng/trống trận dồn dập hào hùng",
    keywords: "trong tran chien truong co trang tung tung",
    url: "/assets/sfx/war_drum.wav",
  },
  {
    id: "eerie_whisper",
    category: "horror_historical",
    label: "Gió rít u ám / Rùng rợn",
    shortLabel: "Âm nền u ám",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Không gian ma mị, hành lang tối, lạnh sống lưng",
    keywords: "gio rit u am rung ron ma mi kinh di bi an",
    url: "/assets/sfx/eerie_whisper.wav",
  },
  {
    id: "horror_scream",
    category: "horror_historical",
    label: "Tiếng hét thất thanh",
    shortLabel: "Tiếng hét",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Tiếng thét kinh hoàng vang dội trong đêm tối",
    keywords: "tieng het that thanh thet kinh hoang so hai kinh di ma",
    url: "/assets/sfx/horror_scream.wav",
  },
  {
    id: "ghost_laugh",
    category: "horror_historical",
    label: "Tiếng cười ma quái",
    shortLabel: "Cười ma quái",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Tiếng cười khanh khách lạnh gáy vọng từ bóng tối",
    keywords: "cuoi ma quai khanh khach rung ron kinh di vong hon am anh",
    url: "/assets/sfx/ghost_laugh.wav",
  },
  {
    id: "monster_roar",
    category: "horror_historical",
    label: "Tiếng gầm rú / Gào thét",
    shortLabel: "Gầm rú",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Quái vật, mãnh thú hoặc ác linh gầm vang dữ tợn",
    keywords: "gam ru gao thet quai vat thu du ac linh kinh di hanh dong",
    url: "/assets/sfx/monster_roar.wav",
  },
  {
    id: "midnight_bell",
    category: "horror_historical",
    label: "Đồng hồ điểm chuông nửa đêm",
    shortLabel: "Chuông nửa đêm",
    mode: "oneshot",
    defaultTiming: "start",
    hint: "Tiếng chuông đồng hồ cổ ngân trầm lúc 0 giờ khuya",
    keywords: "dong ho diem chuong nua dem 12 gio boong kinh di bi an",
    url: "/assets/sfx/midnight_bell.wav",
  },
  {
    id: "chain_drag",
    category: "horror_historical",
    label: "Xích sắt kéo lê trên sàn",
    shortLabel: "Xích sắt kéo",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Tiếng xiềng xích sắt lê loảng xoảng trong ngục tối, hành lang ma",
    keywords: "xich sat keo le xieng xich nguc toi kinh di co trang",
    url: "/assets/sfx/chain_drag.wav",
  },
  {
    id: "night_windchime",
    category: "horror_historical",
    label: "Chuông gió đêm khuya",
    shortLabel: "Chuông gió đêm",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Gió lạnh thổi khẽ làm chuông gió ngân lanh canh đầy u tịch",
    keywords: "chuong gio dem khuya gio lanh kinh di u tich tam linh",
    url: "/assets/sfx/night_windchime.wav",
  },
  {
    id: "heavy_breathing",
    category: "horror_historical",
    label: "Tiếng thở dốc hồi hộp",
    shortLabel: "Thở dốc",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Nhịp thở gấp gáp sợ hãi khi trốn chạy hoặc đối mặt hiểm nguy",
    keywords: "tho doc hoi hop so hai tron chay cang thang kinh di",
    url: "/assets/sfx/heavy_breathing.wav",
  },
  {
    id: "wall_knock",
    category: "horror_historical",
    label: "Tiếng gõ tường lúc đêm",
    shortLabel: "Gõ tường đêm",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Ba tiếng gõ chậm rợn người vọng từ bên kia bức tường vắng",
    keywords: "go tuong go vach dem khuya coc coc rung ron kinh di",
    url: "/assets/sfx/wall_knock.wav",
  },
  {
    id: "horror_jumpscare",
    category: "horror_historical",
    label: "Nhát hù rợn gáy / Chấn động",
    shortLabel: "Nhát hù kinh dị",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Cú giật mình thót tim bất ngờ khi bóng ma hoặc hiểm nguy áp sát",
    keywords: "nhat hu giat minh jumpscare kinh di rung ron bat ngo bong ma",
    url: "/assets/sfx/horror_jumpscare.wav",
  },
  {
    id: "creepy_musicbox",
    category: "horror_historical",
    label: "Hộp nhạc ma mị lạc điệu",
    shortLabel: "Hộp nhạc ma mị",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Tiếng hộp nhạc cũ kỹ vặn cót chậm rãi, lệch tông đầy ám ảnh",
    keywords: "hop nhac ma mi lac dieu búp be nha hoang kinh di am anh",
    url: "/assets/sfx/creepy_musicbox.wav",
  },
  {
    id: "corpse_scratch",
    category: "horror_historical",
    label: "Tiếng cào cửa / Cào ván gỗ",
    shortLabel: "Cào cửa gỗ",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Tiếng móng tay cào sột soạt rợn người ngoài cửa hoặc nắp quan tài",
    keywords: "cao cua cao go mong tay quan tai kinh di rung ron sot soat",
    url: "/assets/sfx/corpse_scratch.wav",
  },
  {
    id: "ghost_child_laugh",
    category: "horror_historical",
    label: "Tiếng cười trẻ con rùng rợn",
    shortLabel: "Cười trẻ con ma",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Tiếng cười khúc khích vang vọng lạnh sống lưng trong ngôi nhà vắng",
    keywords: "cuoi tre con khuc khich ma mi kinh di nha hoang búp be vong nhi",
    url: "/assets/sfx/ghost_child_laugh.wav",
  },
  {
    id: "dark_drone",
    category: "horror_historical",
    label: "Âm trầm u ám / Rờn rợn",
    shortLabel: "Âm trầm u ám",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Nền âm trầm nặng nề, ngột ngạt báo hiệu điềm gở hoặc tà khí",
    keywords: "am tram u am nang ne diem go ta khi ham toi kinh di hoi hop",
    url: "/assets/sfx/dark_drone.wav",
  },
  {
    id: "floorboard_creak",
    category: "horror_historical",
    label: "Sàn gỗ kẽo kẹt trong đêm",
    shortLabel: "Sàn gỗ kẽo kẹt",
    mode: "oneshot",
    defaultTiming: "start",
    hint: "Tiếng ván sàn hoặc bậc cầu thang gỗ kêu kẽo kẹt như có ai bước tới",
    keywords: "san go keo ket cau thang buoc chan dem khuya nha co kinh di",
    url: "/assets/sfx/floorboard_creak.wav",
  },
  {
    id: "whispering_voices",
    category: "horror_historical",
    label: "Tiếng thì thầm ma quái",
    shortLabel: "Thì thầm ma quái",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Nhiều giọng nói thì thào mơ hồ vang quanh tai trong bóng tối",
    keywords: "thi tham ma quai giong noi vong hon am anh bong toi kinh di",
    url: "/assets/sfx/whispering_voices.wav",
  },
  {
    id: "grave_digging",
    category: "horror_historical",
    label: "Tiếng cuốc xẻng đào đất đêm",
    shortLabel: "Đào đất đêm",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Tiếng xẻng xắn đất đá rợn người giữa nghĩa địa hoặc rừng vắng",
    keywords: "dao dat dao mo nghia dia xeng cuoc dem khuya kinh di rung ron",
    url: "/assets/sfx/grave_digging.wav",
  },

  // 5. Giao thông & Không gian (5)
  {
    id: "car_horn",
    category: "transport_space",
    label: "Tiếng còi xe bíp mạnh",
    shortLabel: "Còi xe",
    mode: "oneshot",
    defaultTiming: "middle",
    hint: "Ô tô bóp còi inh ỏi ngoài phố",
    keywords: "coi xe bip bip o to giao thong",
    url: "/assets/sfx/car_horn.wav",
  },
  {
    id: "car_brake",
    category: "transport_space",
    label: "Phanh gấp / Rít lốp xe",
    shortLabel: "Phanh gấp",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Xe thắng gấp két một tiếng chói tai",
    keywords: "phanh gap thang gap rit lop ket xe",
    url: "/assets/sfx/car_brake.wav",
  },
  {
    id: "train_horn",
    category: "transport_space",
    label: "Còi tàu hỏa vang xa",
    shortLabel: "Còi tàu hỏa",
    mode: "oneshot",
    defaultTiming: "end",
    hint: "Tiếng còi tàu hỏa/tàu thủy hú dài nơi sân ga",
    keywords: "coi tau hoa san ga tau thuy tu tu",
    url: "/assets/sfx/train_horn.wav",
  },
  {
    id: "traffic",
    category: "transport_space",
    label: "Tiếng xe cộ / Đường phố",
    shortLabel: "Xe cộ phố",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Xe chạy ngoài đường, phố xá đông đúc",
    keywords: "xe co duong pho do thi giao thong dong co",
    url: "/assets/sfx/traffic.wav",
  },
  {
    id: "cafe_crowd",
    category: "transport_space",
    label: "Quán xá / Đám đông rì rầm",
    shortLabel: "Quán xá",
    mode: "ambience",
    defaultTiming: "start",
    hint: "Quán cà phê, nhà hàng, chợ hoặc đám đông trò chuyện",
    keywords: "quan xa ca phe dam dong cho nha hang ri ram",
    url: "/assets/sfx/cafe_crowd.wav",
  },
];

export const SFX_TIMING_LABELS: Record<SfxTiming, string> = {
  start: "Đầu đoạn",
  middle: "Giữa đoạn",
  end: "Cuối đoạn",
};

export const SFX_LEVEL_LABELS: Record<SfxLevel, string> = {
  soft: "Nhẹ",
  medium: "Vừa",
  strong: "Nổi bật",
};

const CUSTOM_SFX_META_KEY = "thanh_van_custom_sfx_meta_v1";
const CUSTOM_SFX_FOLDERS_KEY = "thanh_van_sfx_folders_v1";
const BUILTIN_SFX_OVERRIDES_KEY = "thanh_van_sfx_overrides_v1";
const MAX_CUSTOM_SFX_ENTRIES = 60;
const MAX_CUSTOM_SFX_FOLDERS = 30;

export function getSfxPresetById(id: SfxId): SfxPresetInfo | null {
  return SFX_CATALOG.find((item) => item.id === id) || null;
}

export function listCustomSfxFolders(): CustomSfxFolder[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_SFX_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomSfxFolder =>
        Boolean(
          item &&
            typeof item.id === "string" &&
            item.id.startsWith("folder:") &&
            typeof item.name === "string" &&
            item.name.trim().length > 0
        )
    );
  } catch {
    return [];
  }
}

function saveCustomSfxFolders(folders: CustomSfxFolder[]) {
  try {
    window.localStorage.setItem(
      CUSTOM_SFX_FOLDERS_KEY,
      JSON.stringify(folders.slice(0, MAX_CUSTOM_SFX_FOLDERS))
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function createCustomSfxFolder(name: string): CustomSfxFolder {
  const cleanName = name.trim().slice(0, 48);
  if (!cleanName) {
    throw new Error("Vui lòng nhập tên thư mục.");
  }
  const existing = listCustomSfxFolders();
  const duplicate = existing.find(
    (f) => f.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (duplicate) {
    return duplicate;
  }
  const builtInMatch = SFX_CATEGORIES.find(
    (c) =>
      c.label.toLowerCase() === cleanName.toLowerCase() ||
      c.shortLabel.toLowerCase() === cleanName.toLowerCase()
  );
  if (builtInMatch) {
    throw new Error(`Thư mục “${builtInMatch.shortLabel}” đã có sẵn trong hệ thống.`);
  }

  const folder: CustomSfxFolder = {
    id: `folder:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    createdAt: Date.now(),
  };
  saveCustomSfxFolders([...existing, folder]);
  notifySfxLibraryChanged();
  return folder;
}

export function renameCustomSfxFolder(
  folderId: CustomSfxFolderId,
  newName: string
): CustomSfxFolder | null {
  const cleanName = newName.trim().slice(0, 48);
  if (!cleanName) return null;
  const existing = listCustomSfxFolders();
  let updated: CustomSfxFolder | null = null;
  const next = existing.map((f) => {
    if (f.id !== folderId) return f;
    updated = { ...f, name: cleanName };
    return updated;
  });
  if (updated) {
    saveCustomSfxFolders(next);
    notifySfxLibraryChanged();
  }
  return updated;
}

/**
 * Deletes a custom folder while keeping all uploaded sounds inside it safe
 * (they simply become uncategorized inside "Âm thanh tự tải").
 */
export function deleteCustomSfxFolder(folderId: CustomSfxFolderId): void {
  const nextFolders = listCustomSfxFolders().filter((f) => f.id !== folderId);
  saveCustomSfxFolders(nextFolders);

  const entries = listCustomSfxEntries();
  let touched = false;
  const nextEntries = entries.map((entry) => {
    if (entry.folderId !== folderId) return entry;
    touched = true;
    const rest = { ...entry };
    delete rest.folderId;
    return rest;
  });
  if (touched) {
    saveCustomSfxEntries(nextEntries);
  }
  notifySfxLibraryChanged();
}

export function getSfxFolderLabel(folderId?: SfxFolderId): string {
  if (!folderId) return "Âm thanh tự tải";
  const builtIn = SFX_CATEGORIES.find((c) => c.id === folderId);
  if (builtIn) return builtIn.shortLabel;
  const custom = listCustomSfxFolders().find((f) => f.id === folderId);
  if (custom) return custom.name;
  return "Âm thanh tự tải";
}

export function getSfxDisplayLabel(sfx: SegmentSfx): string {
  const preset = getSfxPresetById(sfx.sfxId);
  if (preset) return preset.shortLabel;
  const custom = listCustomSfxEntries().find((c) => c.id === sfx.sfxId);
  if (custom) return custom.name.replace(/\.[^.]+$/, "").slice(0, 22);
  if (sfx.customName) return sfx.customName.replace(/\.[^.]+$/, "").slice(0, 22);
  return "Tiếng động riêng";
}

export function listCustomSfxEntries(): CustomSfxEntry[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_SFX_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomSfxEntry =>
        Boolean(
          item &&
            typeof item.id === "string" &&
            item.id.startsWith("custom:") &&
            typeof item.name === "string"
        )
    );
  } catch {
    return [];
  }
}

function saveCustomSfxEntries(entries: CustomSfxEntry[]) {
  try {
    window.localStorage.setItem(
      CUSTOM_SFX_META_KEY,
      JSON.stringify(entries.slice(0, MAX_CUSTOM_SFX_ENTRIES))
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function listBuiltinSfxOverrides(): Record<string, BuiltinSfxOverrideMeta> {
  try {
    const raw = window.localStorage.getItem(BUILTIN_SFX_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, BuiltinSfxOverrideMeta> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (
        val &&
        typeof val === "object" &&
        typeof (val as BuiltinSfxOverrideMeta).fileName === "string"
      ) {
        out[key] = {
          fileName: (val as BuiltinSfxOverrideMeta).fileName,
          durationSec: Number((val as BuiltinSfxOverrideMeta).durationSec) || 0,
          updatedAt: Number((val as BuiltinSfxOverrideMeta).updatedAt) || Date.now(),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveBuiltinSfxOverrides(map: Record<string, BuiltinSfxOverrideMeta>) {
  try {
    window.localStorage.setItem(BUILTIN_SFX_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

export function getBuiltinSfxOverride(id: SfxId): BuiltinSfxOverrideMeta | null {
  if (id.startsWith("custom:")) return null;
  const overrides = listBuiltinSfxOverrides();
  return overrides[id] || null;
}

const SFX_ASSET_VERSION = "v3";

function versionedPresetUrl(url: string): string {
  return url.includes("?") ? `${url}&${SFX_ASSET_VERSION}` : `${url}?${SFX_ASSET_VERSION}`;
}

export function getSfxGain(mode: SfxMode, level: SfxLevel = "medium"): number {
  if (mode === "ambience") {
    if (level === "soft") return 0.26;
    if (level === "strong") return 0.58;
    return 0.4;
  }
  if (level === "soft") return 0.64;
  if (level === "strong") return 1.0;
  return 0.88;
}

// In-memory decoded Float32 (24kHz mono) & Blob URL caches
const sfxFloatCache = new Map<SfxId, Float32Array>();
const sfxUrlCache = new Map<SfxId, string>();
const sfxLoadPromises = new Map<SfxId, Promise<Float32Array | null>>();

function evictSfxMemoryCache(sfxId: SfxId) {
  sfxFloatCache.delete(sfxId);
  sfxLoadPromises.delete(sfxId);
  const oldUrl = sfxUrlCache.get(sfxId);
  if (oldUrl && oldUrl.startsWith("blob:")) {
    try {
      URL.revokeObjectURL(oldUrl);
    } catch {
      // Ignore revoke errors
    }
  }
  sfxUrlCache.delete(sfxId);
}

function pcmWavBufferToFloat32(wavBuffer: ArrayBuffer): Float32Array {
  const { pcm, sampleRate, numChannels, bitsPerSample } = extractWavPcm(wavBuffer);
  if (bitsPerSample !== 16 || pcm.byteLength < 2) {
    return new Float32Array(0);
  }
  const channels = Math.max(1, numChannels || 1);
  const frameSize = channels * 2;
  const frameCount = Math.floor(pcm.byteLength / frameSize);
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const mono = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    const base = i * frameSize;
    for (let ch = 0; ch < channels; ch++) {
      sum += view.getInt16(base + ch * 2, true) / 32768;
    }
    mono[i] = sum / channels;
  }

  const targetSr = 24000;
  const srcSr = sampleRate || targetSr;
  if (Math.abs(srcSr - targetSr) < 50 || frameCount === 0) {
    return mono;
  }

  const outLen = Math.max(1, Math.round((frameCount / srcSr) * targetSr));
  const resampled = new Float32Array(outLen);
  const ratio = frameCount / outLen;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(frameCount - 1, i0 + 1);
    const frac = pos - i0;
    resampled[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
  }
  return resampled;
}

function encodeFloat32ToWav24k(samples: Float32Array, sampleRate = 24000): ArrayBuffer {
  const dataSize = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  let off = 44;
  for (let i = 0; i < samples.length; i++) {
    const c = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(off, c < 0 ? c * 0x8000 : c * 0x7fff, true);
    off += 2;
  }
  return buf;
}

async function decodeAndNormalizeAudioFile(
  file: File,
  mode: SfxMode
): Promise<{ samples: Float32Array; wavBuf: ArrayBuffer; durationSec: number }> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Tệp âm thanh nên nhỏ hơn 10 MB.");
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Trình duyệt không hỗ trợ giải mã âm thanh Web Audio.");
  }

  const rawBuf = await file.arrayBuffer();
  const ctx = new AudioCtx();
  try {
    let decoded: AudioBuffer;
    try {
      decoded = await ctx.decodeAudioData(rawBuf.slice(0));
    } catch {
      throw new Error("Không thể giải mã tệp này. Hãy chọn định dạng .mp3, .wav, .ogg hoặc .m4a hợp lệ.");
    }

    const ch0 = decoded.getChannelData(0);
    const mono = new Float32Array(ch0.length);
    if (decoded.numberOfChannels > 1) {
      const ch1 = decoded.getChannelData(1);
      for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
    } else {
      mono.set(ch0);
    }

    // Resample to 24kHz mono and cap safely (12s for ambience, 5s for oneshot)
    const targetSr = 24000;
    const maxSec = mode === "ambience" ? 12 : 5.0;
    const srcLen = Math.min(mono.length, Math.round(decoded.sampleRate * maxSec));
    const outLen = Math.max(1, Math.round((srcLen / decoded.sampleRate) * targetSr));
    const resampled = new Float32Array(outLen);
    const ratio = srcLen / outLen;
    let peak = 0;
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const i1 = Math.min(srcLen - 1, i0 + 1);
      const frac = pos - i0;
      const val = mono[i0] * (1 - frac) + mono[i1] * frac;
      resampled[i] = val;
      if (Math.abs(val) > peak) peak = Math.abs(val);
    }

    // Normalize peak clearly to match broadcast built-in presets (-0.5 dB oneshot / -1.0 dB ambience)
    const targetPeak = mode === "ambience" ? 0.891 : 0.944;
    if (peak > 0.005) {
      const norm = targetPeak / peak;
      for (let i = 0; i < resampled.length; i++) resampled[i] *= norm;
    }

    const wavBuf = encodeFloat32ToWav24k(resampled, targetSr);
    const durationSec = Math.round((resampled.length / targetSr) * 10) / 10;
    return { samples: resampled, wavBuf, durationSec };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Imports a user-uploaded .mp3/.wav/.ogg/.m4a file, normalizes it to 24kHz mono WAV,
 * caches it in IndexedDB, and returns its custom SFX entry.
 */
export async function importCustomSfxFile(
  file: File,
  mode: SfxMode = "oneshot",
  customName?: string,
  folderId?: SfxFolderId
): Promise<CustomSfxEntry> {
  const { samples, wavBuf, durationSec } = await decodeAndNormalizeAudioFile(file, mode);

  const customId: `custom:${string}` = `custom:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await setCachedAudio(`sfx_blob::${customId}`, wavBuf);

  sfxFloatCache.set(customId, samples);
  const url = URL.createObjectURL(new Blob([wavBuf], { type: "audio/wav" }));
  sfxUrlCache.set(customId, url);

  const cleanName = (customName || file.name.replace(/\.[^.]+$/, "")).trim() || file.name;
  const entry: CustomSfxEntry = {
    id: customId,
    name: cleanName,
    mode,
    ...(folderId ? { folderId } : {}),
    durationSec,
    updatedAt: Date.now(),
  };
  const existing = listCustomSfxEntries();
  saveCustomSfxEntries([entry, ...existing]);
  notifySfxLibraryChanged();
  return entry;
}

/**
 * Updates metadata (name, playback mode, or folder assignment) of an existing custom SFX entry.
 */
export function updateCustomSfxEntry(
  customId: `custom:${string}`,
  patch: { name?: string; mode?: SfxMode; folderId?: SfxFolderId | null }
): CustomSfxEntry | null {
  const existing = listCustomSfxEntries();
  let updatedEntry: CustomSfxEntry | null = null;
  const next = existing.map((item) => {
    if (item.id !== customId) return item;
    const nextItem: CustomSfxEntry = {
      ...item,
      name: typeof patch.name === "string" && patch.name.trim() ? patch.name.trim() : item.name,
      mode: patch.mode === "ambience" || patch.mode === "oneshot" ? patch.mode : item.mode,
      updatedAt: Date.now(),
    };
    if (patch.folderId === null) {
      delete nextItem.folderId;
    } else if (typeof patch.folderId === "string") {
      nextItem.folderId = patch.folderId;
    }
    updatedEntry = nextItem;
    return nextItem;
  });
  if (updatedEntry) {
    saveCustomSfxEntries(next);
    notifySfxLibraryChanged();
  }
  return updatedEntry;
}

/**
 * Replaces the audio file of an existing custom SFX entry while preserving its ID.
 */
export async function replaceCustomSfxFile(
  customId: `custom:${string}`,
  file: File
): Promise<CustomSfxEntry | null> {
  const existing = listCustomSfxEntries();
  const target = existing.find((item) => item.id === customId);
  if (!target) return null;

  const { samples, wavBuf, durationSec } = await decodeAndNormalizeAudioFile(file, target.mode);
  await setCachedAudio(`sfx_blob::${customId}`, wavBuf);

  evictSfxMemoryCache(customId);
  sfxFloatCache.set(customId, samples);
  sfxUrlCache.set(customId, URL.createObjectURL(new Blob([wavBuf], { type: "audio/wav" })));

  let updatedEntry: CustomSfxEntry | null = null;
  const next = existing.map((item) => {
    if (item.id !== customId) return item;
    updatedEntry = { ...item, durationSec, updatedAt: Date.now() };
    return updatedEntry;
  });
  saveCustomSfxEntries(next);
  notifySfxLibraryChanged();
  return updatedEntry;
}

/**
 * Deletes a custom SFX entry and its cached IndexedDB WAV blob.
 */
export async function deleteCustomSfxEntry(customId: `custom:${string}`): Promise<void> {
  stopLiveSfxPreview();
  evictSfxMemoryCache(customId);
  await deleteCachedAudio(`sfx_blob::${customId}`);
  const next = listCustomSfxEntries().filter((item) => item.id !== customId);
  saveCustomSfxEntries(next);
  notifySfxLibraryChanged();
}

/**
 * Replaces a built-in SFX preset locally in browser IndexedDB without altering its ID,
 * so all existing story segments using that preset play and export the replacement immediately.
 */
export async function replaceBuiltinSfxFile(
  builtinId: BuiltinSfxId,
  file: File
): Promise<BuiltinSfxOverrideMeta> {
  const preset = getSfxPresetById(builtinId);
  if (!preset) {
    throw new Error("Không tìm thấy mã hiệu ứng mặc định.");
  }

  const { samples, wavBuf, durationSec } = await decodeAndNormalizeAudioFile(file, preset.mode);
  await setCachedAudio(`sfx_override::${builtinId}`, wavBuf);

  evictSfxMemoryCache(builtinId);
  sfxFloatCache.set(builtinId, samples);
  sfxUrlCache.set(builtinId, URL.createObjectURL(new Blob([wavBuf], { type: "audio/wav" })));

  const meta: BuiltinSfxOverrideMeta = {
    fileName: file.name,
    durationSec,
    updatedAt: Date.now(),
  };
  const overrides = listBuiltinSfxOverrides();
  overrides[builtinId] = meta;
  saveBuiltinSfxOverrides(overrides);
  notifySfxLibraryChanged();
  return meta;
}

/**
 * Restores a single overridden built-in SFX back to its original studio-mastered WAV.
 */
export async function restoreBuiltinSfx(builtinId: BuiltinSfxId): Promise<void> {
  stopLiveSfxPreview();
  evictSfxMemoryCache(builtinId);
  await deleteCachedAudio(`sfx_override::${builtinId}`);

  const overrides = listBuiltinSfxOverrides();
  if (overrides[builtinId]) {
    delete overrides[builtinId];
    saveBuiltinSfxOverrides(overrides);
  }
  notifySfxLibraryChanged();
}

/**
 * Restores all overridden built-in SFX presets back to factory originals.
 */
export async function restoreAllBuiltinSfxOverrides(): Promise<void> {
  stopLiveSfxPreview();
  const overrides = listBuiltinSfxOverrides();
  const ids = Object.keys(overrides) as BuiltinSfxId[];
  for (const id of ids) {
    evictSfxMemoryCache(id);
    await deleteCachedAudio(`sfx_override::${id}`);
  }
  saveBuiltinSfxOverrides({});
  notifySfxLibraryChanged();
}

/**
 * Ensures a built-in (checking local override first) or custom SFX clip is fetched,
 * decoded into 24kHz Float32 (for offline WAV mixing), and ready as a Blob URL.
 */
export async function ensureSfxLoaded(sfxId: SfxId): Promise<Float32Array | null> {
  const cached = sfxFloatCache.get(sfxId);
  if (cached) return cached;

  const existingPromise = sfxLoadPromises.get(sfxId);
  if (existingPromise) return existingPromise;

  const loadPromise = (async (): Promise<Float32Array | null> => {
    try {
      let wavBuffer: ArrayBuffer | null = null;
      if (sfxId.startsWith("custom:")) {
        wavBuffer = await getCachedAudio(`sfx_blob::${sfxId}`);
        if (wavBuffer && !sfxUrlCache.has(sfxId)) {
          sfxUrlCache.set(
            sfxId,
            URL.createObjectURL(new Blob([wavBuffer], { type: "audio/wav" }))
          );
        }
      } else {
        const preset = getSfxPresetById(sfxId);
        if (!preset) return null;

        // Check browser-local override first before falling back to static asset
        if (getBuiltinSfxOverride(sfxId)) {
          wavBuffer = await getCachedAudio(`sfx_override::${sfxId}`);
        }

        if (!wavBuffer) {
          const resp = await fetch(versionedPresetUrl(preset.url));
          if (!resp.ok) return null;
          const ct = resp.headers.get("content-type") || "";
          if (ct.includes("text/html")) return null;
          wavBuffer = await resp.arrayBuffer();
        }

        if (!sfxUrlCache.has(sfxId)) {
          sfxUrlCache.set(
            sfxId,
            URL.createObjectURL(new Blob([wavBuffer], { type: "audio/wav" }))
          );
        }
      }

      if (!wavBuffer || wavBuffer.byteLength < 60) return null;
      let samples = pcmWavBufferToFloat32(wavBuffer);
      if (samples.length === 0) {
        const ctx = getSharedSfxAudioContext();
        if (ctx) {
          try {
            const decoded = await ctx.decodeAudioData(wavBuffer.slice(0));
            const ch0 = decoded.getChannelData(0);
            const mono = new Float32Array(ch0.length);
            if (decoded.numberOfChannels > 1) {
              const ch1 = decoded.getChannelData(1);
              for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
            } else {
              mono.set(ch0);
            }
            const targetSr = 24000;
            const outLen = Math.max(
              1,
              Math.round((mono.length / decoded.sampleRate) * targetSr)
            );
            const resampled = new Float32Array(outLen);
            const ratio = mono.length / outLen;
            for (let i = 0; i < outLen; i++) {
              const pos = i * ratio;
              const i0 = Math.floor(pos);
              const i1 = Math.min(mono.length - 1, i0 + 1);
              const frac = pos - i0;
              resampled[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
            }
            samples = resampled;
          } catch {
            return null;
          }
        }
      }
      if (samples.length === 0) return null;
      sfxFloatCache.set(sfxId, samples);
      return samples;
    } catch {
      return null;
    } finally {
      sfxLoadPromises.delete(sfxId);
    }
  })();

  sfxLoadPromises.set(sfxId, loadPromise);
  return loadPromise;
}

export function getSfxFloat32Cached(sfxId: SfxId): Float32Array | null {
  return sfxFloatCache.get(sfxId) || null;
}

function resolveSfxPlaybackUrl(sfxId: SfxId): string | null {
  const cachedUrl = sfxUrlCache.get(sfxId);
  if (cachedUrl) return cachedUrl;
  // If a built-in sound has a browser-local override, force async load from IndexedDB first
  if (!sfxId.startsWith("custom:") && getBuiltinSfxOverride(sfxId)) {
    return null;
  }
  const preset = getSfxPresetById(sfxId);
  return preset ? versionedPresetUrl(preset.url) : null;
}

// Tiny silent WAV data URI for unlocking fallback HTMLAudioElement inside user gesture
const SFX_SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

let sharedSfxCtx: AudioContext | null = null;
let sharedSfxFallbackAudio: HTMLAudioElement | null = null;

function getSharedSfxAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedSfxCtx || sharedSfxCtx.state === "closed") {
    sharedSfxCtx = new AudioCtx();
  }
  return sharedSfxCtx;
}

function getSharedSfxFallbackAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") return null;
  if (!sharedSfxFallbackAudio) {
    sharedSfxFallbackAudio = new Audio();
    sharedSfxFallbackAudio.preload = "auto";
  }
  return sharedSfxFallbackAudio;
}

/**
 * Unlocks Web Audio AudioContext (and fallback HTMLAudioElement) synchronously
 * inside a user click gesture so live segment SFX, delayed middle/end one-shots,
 * and async-loaded SFX previews are never blocked by browser autoplay policies.
 */
export function unlockSfxAudioContext(): void {
  const ctx = getSharedSfxAudioContext();
  if (ctx) {
    try {
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 24000);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore
    }
  }

  const el = getSharedSfxFallbackAudio();
  if (el && el.paused) {
    try {
      el.muted = true;
      el.src = SFX_SILENT_WAV_DATA_URI;
      const p = el.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (el.src === SFX_SILENT_WAV_DATA_URI) {
            el.pause();
            el.muted = false;
          }
        }).catch(() => {
          el.muted = false;
        });
      } else {
        el.muted = false;
      }
    } catch {
      el.muted = false;
    }
  }
}

interface WebAudioPlayHandle {
  stop: (fadeOutSec?: number) => void;
}

function startFloat32OnSharedWebAudio(
  samples: Float32Array,
  opts: {
    gain: number;
    loop?: boolean;
    fadeInSec?: number;
    onEnded?: () => void;
  }
): WebAudioPlayHandle | null {
  const ctx = getSharedSfxAudioContext();
  if (!ctx || samples.length === 0) return null;

  let stopped = false;
  let source: AudioBufferSourceNode | null = null;
  let gainNode: GainNode | null = null;
  let cleanupTimer: number | null = null;

  const stop = (fadeOutSec = 0) => {
    if (stopped) return;
    stopped = true;
    if (cleanupTimer !== null) {
      window.clearTimeout(cleanupTimer);
      cleanupTimer = null;
    }
    const srcRef = source;
    const gainRef = gainNode;
    if (!srcRef || !gainRef) return;

    srcRef.onended = null;

    if (fadeOutSec > 0.01 && ctx.state === "running") {
      try {
        const now = ctx.currentTime;
        gainRef.gain.cancelScheduledValues(now);
        gainRef.gain.setValueAtTime(Math.max(0.0001, gainRef.gain.value), now);
        gainRef.gain.linearRampToValueAtTime(0.0001, now + fadeOutSec);
        cleanupTimer = window.setTimeout(() => {
          try {
            srcRef.stop();
            srcRef.disconnect();
            gainRef.disconnect();
          } catch {
            // Already stopped
          }
        }, Math.round(fadeOutSec * 1000) + 30);
        source = null;
        gainNode = null;
        return;
      } catch {
        // Fall through to immediate stop
      }
    }

    try {
      srcRef.stop();
      srcRef.disconnect();
      gainRef.disconnect();
    } catch {
      // Already stopped
    }
    source = null;
    gainNode = null;
  };

  const launch = () => {
    if (stopped) return;
    try {
      const buffer = ctx.createBuffer(1, samples.length, 24000);
      buffer.getChannelData(0).set(samples);
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      src.buffer = buffer;
      src.loop = Boolean(opts.loop);

      const now = ctx.currentTime;
      const targetGain = Math.max(0.01, Math.min(1.35, opts.gain));
      if (opts.fadeInSec && opts.fadeInSec > 0.01) {
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(targetGain, now + opts.fadeInSec);
      } else {
        g.gain.setValueAtTime(targetGain, now);
      }

      src.connect(g);
      g.connect(ctx.destination);
      source = src;
      gainNode = g;

      src.onended = () => {
        if (source === src) {
          source = null;
          gainNode = null;
        }
        if (!stopped) {
          stopped = true;
          opts.onEnded?.();
        }
      };

      src.start(0);
    } catch {
      if (!stopped) {
        stopped = true;
        opts.onEnded?.();
      }
    }
  };

  if (ctx.state === "suspended") {
    ctx
      .resume()
      .then(launch)
      .catch(() => {
        if (!stopped) {
          stopped = true;
          opts.onEnded?.();
        }
      });
  } else {
    launch();
  }

  return { stop };
}

// Active live preview & playback controllers
let previewAudioEl: HTMLAudioElement | null = null;
let previewWebAudioHandle: WebAudioPlayHandle | null = null;
let previewStopTimer: number | null = null;
let previewOnEndedCb: (() => void) | null = null;
let previewPlayToken = 0;

export function stopLiveSfxPreview(): void {
  previewPlayToken += 1;
  if (previewStopTimer !== null) {
    window.clearTimeout(previewStopTimer);
    previewStopTimer = null;
  }
  if (previewWebAudioHandle) {
    previewWebAudioHandle.stop(0.04);
    previewWebAudioHandle = null;
  }
  if (previewAudioEl) {
    previewAudioEl.onended = null;
    previewAudioEl.onerror = null;
    previewAudioEl.pause();
    previewAudioEl.src = "";
    previewAudioEl = null;
  }
  const cb = previewOnEndedCb;
  previewOnEndedCb = null;
  if (cb) cb();
}

export async function playLiveSfxPreview(
  sfx: SegmentSfx,
  options?: { onEnded?: () => void }
): Promise<void> {
  stopLiveSfxPreview();
  unlockSfxAudioContext();

  const myToken = previewPlayToken;
  previewOnEndedCb = options?.onEnded || null;

  const samples = await ensureSfxLoaded(sfx.sfxId);
  if (previewPlayToken !== myToken) return;

  const baseGain = getSfxGain(sfx.mode, sfx.level || "medium");
  const previewBoost = sfx.mode === "ambience" ? 1.85 : 1.15;
  const targetGain = Math.min(1.25, baseGain * previewBoost);

  if (samples && samples.length > 0) {
    const handle = startFloat32OnSharedWebAudio(samples, {
      gain: targetGain,
      loop: sfx.mode === "ambience",
      fadeInSec: sfx.mode === "ambience" ? 0.14 : 0,
      onEnded: () => {
        if (previewPlayToken === myToken) {
          stopLiveSfxPreview();
        }
      },
    });
    if (handle) {
      previewWebAudioHandle = handle;
      // Cap ambience previews neatly to 3.4s so users hear the loop clearly
      if (sfx.mode === "ambience") {
        previewStopTimer = window.setTimeout(() => {
          if (previewPlayToken === myToken) {
            stopLiveSfxPreview();
          }
        }, 3400);
      }
      return;
    }
  }

  // Fallback to HTMLAudioElement if Web Audio is unavailable
  const url = resolveSfxPlaybackUrl(sfx.sfxId);
  if (!url) {
    if (previewPlayToken === myToken) {
      stopLiveSfxPreview();
    }
    return;
  }

  const audio = getSharedSfxFallbackAudio() || new Audio();
  audio.muted = false;
  audio.loop = sfx.mode === "ambience";
  audio.volume = Math.min(1, targetGain);
  audio.src = url;
  previewAudioEl = audio;

  audio.onended = () => {
    if (previewPlayToken === myToken) {
      stopLiveSfxPreview();
    }
  };
  audio.onerror = () => {
    if (previewPlayToken === myToken) {
      stopLiveSfxPreview();
    }
  };

  audio.play().catch(() => {
    if (previewPlayToken === myToken) {
      stopLiveSfxPreview();
    }
  });

  if (sfx.mode === "ambience") {
    previewStopTimer = window.setTimeout(() => {
      if (previewPlayToken === myToken) {
        stopLiveSfxPreview();
      }
    }, 3400);
  }
}

export interface LiveSfxPlaybackHandle {
  stop: (options?: { keepOneshotTail?: boolean }) => void;
}

let activeSegmentSfxHandle: LiveSfxPlaybackHandle | null = null;
const trailingOneshotCleanups = new Set<() => void>();

function clearTrailingOneshots(): void {
  trailingOneshotCleanups.forEach((fn) => fn());
  trailingOneshotCleanups.clear();
}

export function stopActiveSegmentSfx(options?: { keepOneshotTail?: boolean }): void {
  if (!options?.keepOneshotTail) {
    clearTrailingOneshots();
  }
  if (activeSegmentSfxHandle) {
    const handle = activeSegmentSfxHandle;
    activeSegmentSfxHandle = null;
    handle.stop(options);
  }
}

/**
 * Starts live playback of a segment's SFX synchronized with narration:
 * - Ambience: loops gently under the narration with smooth fade-in & fade-out.
 * - One-shot: triggers crisply at start, middle (~36% duration), or end via
 *   the pre-unlocked Web Audio context (never silently blocked by autoplay).
 */
export function startLiveSegmentSfx(
  sfx: SegmentSfx,
  estimatedDurationSec: number
): LiveSfxPlaybackHandle {
  stopActiveSegmentSfx();

  let stopped = false;
  let launched = false;
  let triggerTimer: number | null = null;
  let fadeInterval: number | null = null;
  let webHandle: WebAudioPlayHandle | null = null;
  let audioEl: HTMLAudioElement | null = null;

  const targetGain = Math.min(1.15, getSfxGain(sfx.mode, sfx.level || "medium"));

  const hardStopResources = (fadeOutSec = 0) => {
    if (triggerTimer !== null) {
      window.clearTimeout(triggerTimer);
      triggerTimer = null;
    }
    if (fadeInterval !== null) {
      window.clearInterval(fadeInterval);
      fadeInterval = null;
    }
    if (webHandle) {
      const h = webHandle;
      webHandle = null;
      h.stop(fadeOutSec);
    }
    if (audioEl) {
      const el = audioEl;
      audioEl = null;
      if (fadeOutSec > 0.05 && !el.paused && el.volume > 0.03) {
        const startV = el.volume;
        let step = 0;
        const steps = 6;
        const outTimer = window.setInterval(() => {
          step += 1;
          el.volume = Math.max(0, startV * (1 - step / steps));
          if (step >= steps) {
            window.clearInterval(outTimer);
            el.pause();
            el.src = "";
          }
        }, 30);
      } else {
        el.pause();
        el.src = "";
      }
    }
  };

  const launchAudio = async (capTailMs?: number) => {
    if (stopped || launched) return;
    launched = true;

    const samples = await ensureSfxLoaded(sfx.sfxId);
    if (stopped) return;

    if (samples && samples.length > 0) {
      const h = startFloat32OnSharedWebAudio(samples, {
        gain: targetGain,
        loop: sfx.mode === "ambience",
        fadeInSec: sfx.mode === "ambience" ? 0.22 : 0,
        onEnded: () => {
          webHandle = null;
        },
      });
      if (h) {
        webHandle = h;
        if (capTailMs && sfx.mode === "oneshot") {
          let tailTimer: number | null = null;
          const killTail = () => {
            if (tailTimer !== null) {
              window.clearTimeout(tailTimer);
              tailTimer = null;
            }
            trailingOneshotCleanups.delete(killTail);
            h.stop(0.08);
          };
          trailingOneshotCleanups.add(killTail);
          tailTimer = window.setTimeout(killTail, capTailMs);
        }
        return;
      }
    }

    // Fallback to HTMLAudioElement if Web Audio is unavailable
    const url = resolveSfxPlaybackUrl(sfx.sfxId);
    if (!url || stopped) return;

    const el = new Audio(url);
    audioEl = el;
    if (sfx.mode === "ambience") {
      el.loop = true;
      el.volume = 0.02;
      el.play().catch(() => {});
      let step = 0;
      const steps = 8;
      fadeInterval = window.setInterval(() => {
        if (stopped || !audioEl) {
          if (fadeInterval !== null) window.clearInterval(fadeInterval);
          return;
        }
        step += 1;
        el.volume = Math.min(1, targetGain * (step / steps));
        if (step >= steps && fadeInterval !== null) {
          window.clearInterval(fadeInterval);
          fadeInterval = null;
        }
      }, 30);
    } else {
      el.loop = false;
      el.volume = Math.min(1, targetGain);
      el.play().catch(() => {});
    }
  };

  const cleanup = (opts?: { keepOneshotTail?: boolean }) => {
    if (stopped) return;

    // On natural segment end (onended), allow short/mid oneshot SFX to finish
    // ringing out cleanly instead of cutting them off mid-sound!
    if (opts?.keepOneshotTail && sfx.mode === "oneshot") {
      if (triggerTimer !== null) {
        // Pending "middle" oneshot on a very short line: trigger immediately with a brief tail cap
        window.clearTimeout(triggerTimer);
        triggerTimer = null;
        void launchAudio(1450);
        return;
      }
      if (webHandle) {
        const activeWeb = webHandle;
        webHandle = null;
        stopped = true;
        let tailTimer: number | null = null;
        const killTail = () => {
          if (tailTimer !== null) {
            window.clearTimeout(tailTimer);
            tailTimer = null;
          }
          trailingOneshotCleanups.delete(killTail);
          activeWeb.stop(0.14);
        };
        trailingOneshotCleanups.add(killTail);
        tailTimer = window.setTimeout(killTail, 1500);
        return;
      }
      if (audioEl && !audioEl.paused) {
        const activeEl = audioEl;
        audioEl = null;
        stopped = true;
        let tailTimer: number | null = null;
        const killTail = () => {
          if (tailTimer !== null) {
            window.clearTimeout(tailTimer);
            tailTimer = null;
          }
          trailingOneshotCleanups.delete(killTail);
          activeEl.pause();
          activeEl.src = "";
        };
        trailingOneshotCleanups.add(killTail);
        activeEl.onended = killTail;
        tailTimer = window.setTimeout(killTail, 1500);
        return;
      }
    }

    stopped = true;
    hardStopResources(sfx.mode === "ambience" ? 0.2 : 0);
  };

  if (sfx.mode === "ambience") {
    void launchAudio();
  } else {
    const timing = sfx.timing || "start";
    if (timing === "end") {
      // End-of-segment SFX plays AFTER narration finishes via playEndSegmentSfxAsync
      // so it is never cut short by onended or mis-timed by browser speech estimates.
      void ensureSfxLoaded(sfx.sfxId);
      const noopHandle: LiveSfxPlaybackHandle = { stop: cleanup };
      activeSegmentSfxHandle = noopHandle;
      return noopHandle;
    }

    const safeDur = Math.max(0.6, estimatedDurationSec || 2.2);
    const delayMs =
      timing === "middle"
        ? Math.max(
            140,
            Math.min(
              Math.round(safeDur * 0.36 * 1000),
              Math.round(Math.max(0.2, safeDur - 0.35) * 1000)
            )
          )
        : 0;

    if (delayMs <= 20) {
      void launchAudio();
    } else {
      void ensureSfxLoaded(sfx.sfxId);
      triggerTimer = window.setTimeout(() => {
        triggerTimer = null;
        if (!stopped) void launchAudio();
      }, delayMs);
    }
  }

  const handle: LiveSfxPlaybackHandle = { stop: cleanup };
  activeSegmentSfxHandle = handle;
  return handle;
}

/**
 * Plays a one-shot SFX cleanly RIGHT AFTER a spoken segment finishes,
 * awaiting its full dramatic ring-out (capped safely at 2.85s with smooth fade-out)
 * before the player advances to the next segment.
 * Calling stopActiveSegmentSfx() immediately stops playback and resolves cleanly.
 */
export function playEndSegmentSfxAsync(sfx: SegmentSfx): {
  promise: Promise<void>;
  cancel: () => void;
} {
  stopActiveSegmentSfx();

  let settled = false;
  let webHandle: WebAudioPlayHandle | null = null;
  let audioEl: HTMLAudioElement | null = null;
  let capTimer: number | null = null;
  let fadeTimer: number | null = null;
  let resolvePromise: () => void = () => {};

  const finish = () => {
    if (settled) return;
    settled = true;
    if (capTimer !== null) {
      window.clearTimeout(capTimer);
      capTimer = null;
    }
    if (fadeTimer !== null) {
      window.clearInterval(fadeTimer);
      fadeTimer = null;
    }
    if (webHandle) {
      webHandle.stop(0.04);
      webHandle = null;
    }
    if (audioEl) {
      audioEl.onended = null;
      audioEl.onerror = null;
      audioEl.pause();
      audioEl.src = "";
      audioEl = null;
    }
    if (activeSegmentSfxHandle === handle) {
      activeSegmentSfxHandle = null;
    }
    resolvePromise();
  };

  const handle: LiveSfxPlaybackHandle = { stop: finish };
  activeSegmentSfxHandle = handle;

  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;

    const run = async () => {
      const samples = await ensureSfxLoaded(sfx.sfxId);
      if (settled) return;

      const targetGain = Math.min(1.15, getSfxGain("oneshot", sfx.level || "medium"));

      if (samples && samples.length > 0) {
        const h = startFloat32OnSharedWebAudio(samples, {
          gain: targetGain,
          loop: false,
          onEnded: () => finish(),
        });
        if (h) {
          webHandle = h;
          // Safety cap at 2.85s (smooth 200ms fade-out from 2.65s)
          capTimer = window.setTimeout(() => {
            if (settled || !webHandle) return;
            webHandle.stop(0.2);
            webHandle = null;
            window.setTimeout(finish, 210);
          }, 2650);
          return;
        }
      }

      // Fallback to HTMLAudioElement if Web Audio unavailable
      const url = resolveSfxPlaybackUrl(sfx.sfxId);
      if (!url || settled) {
        finish();
        return;
      }

      const el = new Audio(url);
      audioEl = el;
      el.loop = false;
      el.volume = Math.min(1, targetGain);
      el.onended = () => finish();
      el.onerror = () => finish();

      capTimer = window.setTimeout(() => {
        if (settled || !audioEl) return;
        const startVol = audioEl.volume;
        let step = 0;
        const steps = 6;
        fadeTimer = window.setInterval(() => {
          step += 1;
          if (audioEl) {
            audioEl.volume = Math.max(0, startVol * (1 - step / steps));
          }
          if (step >= steps) {
            finish();
          }
        }, 30);
      }, 2650);

      try {
        await el.play();
      } catch {
        finish();
      }
    };

    void run();
  });

  return { promise, cancel: finish };
}

/**
 * Mixes either an ambient soundscape (looped with fade-in/out) or a one-shot
 * sound effect (at start / middle / end) into a spoken segment's Float32 PCM
 * buffer for offline .wav export, using soft limiting to prevent clipping.
 * For timing === "end", the sound effect fires right as the line finishes (with a
 * 60ms natural blend) and rings out cleanly up to 2.85s before the next pause,
 * matching live playback 1:1.
 */
export function mixSfxIntoSegmentFloat32(
  voiceSamples: Float32Array,
  sampleRate: number,
  sfx: SegmentSfx,
  sfxSamples: Float32Array
): Float32Array {
  if (!sfxSamples || sfxSamples.length < 64) return voiceSamples;

  const baseGain = getSfxGain(sfx.mode, sfx.level || "medium");
  const gain =
    sfx.mode === "oneshot" && (sfx.level || "medium") === "strong"
      ? baseGain * 1.14
      : baseGain;

  const softLimit = (x: number): number => {
    if (x > 0.88) return 0.88 + 0.12 * Math.tanh((x - 0.88) / 0.18);
    if (x < -0.88) return -0.88 - 0.12 * Math.tanh((-x - 0.88) / 0.18);
    return x;
  };

  if (sfx.mode === "ambience") {
    const out = new Float32Array(voiceSamples.length);
    const fadeInSamples = Math.min(
      Math.round(sampleRate * 0.24),
      Math.floor(out.length / 4)
    );
    const fadeOutSamples = Math.min(
      Math.round(sampleRate * 0.3),
      Math.floor(out.length / 4)
    );
    const sfxLen = sfxSamples.length;

    for (let i = 0; i < out.length; i++) {
      let env = 1.0;
      if (i < fadeInSamples) {
        env = i / Math.max(1, fadeInSamples);
      } else if (i > out.length - fadeOutSamples) {
        env = (out.length - i) / Math.max(1, fadeOutSamples);
      }
      const mixed = voiceSamples[i] + sfxSamples[i % sfxLen] * gain * env;
      out[i] = softLimit(mixed);
    }
    return out;
  }

  // One-shot SFX placement: start / middle / end (post-speech beat)
  const timing = sfx.timing || "start";
  let offset = 0;
  let maxExtraTail = Math.round(sampleRate * 0.85);
  if (timing === "middle") {
    offset = Math.floor(voiceSamples.length * 0.42);
  } else if (timing === "end") {
    // Trigger right at the tail of the spoken line (~60ms blend) and let full SFX ring out (up to 2.85s)
    offset = Math.max(0, voiceSamples.length - Math.round(sampleRate * 0.06));
    maxExtraTail = Math.round(sampleRate * 2.85);
  }

  const desiredEnd = Math.min(
    voiceSamples.length + maxExtraTail,
    Math.max(voiceSamples.length, offset + sfxSamples.length)
  );
  const out = new Float32Array(desiredEnd);
  out.set(voiceSamples);

  const usableSfxLen = Math.min(sfxSamples.length, out.length - offset);
  const tailFade = Math.min(Math.round(sampleRate * 0.14), Math.floor(usableSfxLen / 4));

  for (let i = 0; i < usableSfxLen; i++) {
    let env = 1.0;
    if (i > usableSfxLen - tailFade) {
      env = (usableSfxLen - i) / Math.max(1, tailFade);
    }
    const idx = offset + i;
    out[idx] = softLimit(out[idx] + sfxSamples[i] * gain * env);
  }

  return out;
}
