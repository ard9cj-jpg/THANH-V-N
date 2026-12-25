import { Story } from "../types";

const NOW = Date.now();

export const SAMPLE_STORIES: Story[] = [
  {
    id: "sample_lantern_river",
    title: "Ngọn Đèn Bến Sông Mùa Thu",
    author: "Tuyển tập Thanh Văn",
    summary:
      "Dự án truyện 2 tập kể về cuộc hội ngộ tình cờ trên chuyến đò chót cuối thu giữa ông Ba Đò, cô Út Liên và người khách trở về sau mười năm xa xứ.",
    readingPace: "natural",
    coverImage: "/src/assets/images/cover_lantern_river_1796888523553.jpg",
    characters: [
      {
        id: "narrator",
        name: "Người kể chuyện",
        role: "narrator",
        voiceName: "Kore",
        toneTag: "Dịu dàng, giàu chất thơ",
        voicePersona:
          "Giọng kể chuyện nữ ấm áp, chậm rãi tự nhiên như đang đọc truyện bên đèn khuya, biết lấy hơi nhẹ trước câu dài và buông chữ mềm mại.",
        inkColor: "#1E3A8A",
      },
      {
        id: "char_ong_ba",
        name: "Ông Ba Đò",
        role: "character",
        voiceName: "Charon",
        toneTag: "Trầm khàn, hiền hậu",
        voicePersona:
          "Giọng ông lão chèo đò ngoài sáu mươi tuổi, trầm ấm hơi khàn nhẹ, nói chậm rãi, gần gũi và tràn đầy sự bao dung.",
        inkColor: "#78350F",
      },
      {
        id: "char_ut_lien",
        name: "Cô Út Liên",
        role: "character",
        voiceName: "Zephyr",
        toneTag: "Trong trẻo, lễ phép",
        voicePersona:
          "Giọng cô gái trẻ đôi mươi trong trẻo, lễ phép, hơi thở gấp khi chạy vội và ánh lên nét vui mừng tự nhiên.",
        inkColor: "#14532D",
      },
      {
        id: "char_hai_minh",
        name: "Anh Hai Minh",
        role: "character",
        voiceName: "Fenrir",
        toneTag: "Trầm ổn, bồi hồi",
        voicePersona:
          "Giọng người đàn ông trưởng thành, ấm áp nhưng thoáng chút nghẹn ngào xúc động khi trở về quê cũ sau mười năm xa cách.",
        inkColor: "#4C1D95",
      },
    ],
    activeEpisodeId: "ep_lr_1",
    episodes: [
      {
        id: "ep_lr_1",
        title: "Tập 1: Chuyến Đò Chót",
        rawText: `Hoàng hôn buông dần trên mặt sông Thu, để lại những vệt nước loang màu chàm thẫm. Trên chiếc đò gỗ neo sát bụi tre già, ngọn đèn dầu vừa được thắp lên, rung rinh theo từng đợt gió heo may.

Ông Ba Đò khẽ kéo chiếc khăn rằn lên vai, nhìn về phía triền đê còn lác đác bóng người:
— Trời trở gió sớm quá. Chắc chuyến đò chót hôm nay chẳng còn ai sang sông nữa đâu.

Đúng lúc ông định rút sào, tiếng bước chân gấp gáp vang lên trên bậc đá rêu phong. Cô Út Liên ôm khư khư giỏ hoa cúc nhỏ, thở hổn hển gọi với xuống:
— Ông Ba ơi, chờ cháu với! Cháu mang hoa về cúng giỗ bà nội bên xóm Chùa, suýt chút nữa thì trễ mất chuyến cuối rồi.

Ông Ba bật cười hiền hậu, đưa tay đỡ lấy giỏ hoa:
— Lại đây con, cứ từ từ kẻo trượt chân. Đá bến này gặp sương đêm trơn lắm đấy.`,
        segments: [
          {
            id: "seg_lr_1",
            characterId: "narrator",
            text: "Hoàng hôn buông dần trên mặt sông Thu, để lại những vệt nước loang màu chàm thẫm. <breath> Trên chiếc đò gỗ neo sát bụi tre già, ngọn đèn dầu vừa được thắp lên, rung rinh theo từng đợt gió heo may.",
            emotion: "Kể khoan thai, dịu nhẹ, nhấn nhẹ ở hình ảnh ngọn đèn dầu",
            pauseAfterMs: 550,
          },
          {
            id: "seg_lr_2",
            characterId: "narrator",
            text: "Ông Ba Đò khẽ kéo chiếc khăn rằn lên vai, nhìn về phía triền đê còn lác đác bóng người.",
            emotion: "Tự nhiên, dẫn nhịp vào lời thoại",
            pauseAfterMs: 320,
          },
          {
            id: "seg_lr_3",
            characterId: "char_ong_ba",
            text: "<sigh> Trời trở gió sớm quá. Chắc chuyến đò chót hôm nay chẳng còn ai sang sông nữa đâu.",
            emotion: "Lẩm bẩm trầm lắng, hơi buông dài ở cuối câu",
            pauseAfterMs: 600,
          },
          {
            id: "seg_lr_4",
            characterId: "narrator",
            text: "Đúng lúc ông định rút sào, tiếng bước chân gấp gáp vang lên trên bậc đá rêu phong. <breath> Cô Út Liên ôm khư khư giỏ hoa cúc nhỏ, thở hổn hển gọi với xuống.",
            emotion: "Nhịp hơi nhanh lên một chút tạo chuyển động bất ngờ",
            pauseAfterMs: 280,
          },
          {
            id: "seg_lr_5",
            characterId: "char_ut_lien",
            text: "Ông Ba ơi, chờ cháu với! <breath> Cháu mang hoa về cúng giỗ bà nội bên xóm Chùa, suýt chút nữa thì trễ mất chuyến cuối rồi.",
            emotion: "Gọi với lên đầy gấp gáp, có nhịp thở hổn hển tự nhiên",
            pauseAfterMs: 420,
          },
          {
            id: "seg_lr_6",
            characterId: "char_ong_ba",
            text: "<laugh> Lại đây con, cứ từ từ kẻo trượt chân. Đá bến này gặp sương đêm trơn lắm đấy.",
            emotion: "Cười khẽ hiền hậu, giọng dặn dò ân cần ấm áp",
            pauseAfterMs: 580,
          },
        ],
        createdAt: NOW - 1000 * 60 * 60 * 5,
        updatedAt: NOW - 1000 * 60 * 60 * 5,
      },
      {
        id: "ep_lr_2",
        title: "Tập 2: Người Khách Phương Xa",
        rawText: `Từ phía cuối bãi bồi, một người đàn ông mặc áo khoác sẫm màu cũng bước tới, giọng trầm ấm mà hơi ngập ngừng:
— Xin lỗi bác, cho tôi quá giang sang bờ bên kia được không ạ? Đã mười năm rồi tôi mới quay lại bến đò này...

Ông Ba nâng cao ngọn đèn dầu, ánh sáng vàng dịu soi rõ gương mặt người khách lạ. Cô Út Liên khẽ kêu lên đầy bất ngờ:
— Ơ, chú Hai Minh phải không? Hôm qua má cháu vừa nhắc mãi, không biết bao giờ chú mới về thăm nhà!

Chiếc đò nhẹ nhàng tách bến. Giữa tiếng mái chèo khua nước đều đặn, những câu chuyện cũ tưởng chừng đã ngủ quên theo năm tháng lại chầm chậm thức dậy, ấm áp như chính ánh đèn nhỏ giữa dòng sông đêm.`,
        segments: [
          {
            id: "seg_lr_7",
            characterId: "narrator",
            text: "Từ phía cuối bãi bồi, một người đàn ông mặc áo khoác sẫm màu cũng bước tới, giọng trầm ấm mà hơi ngập ngừng.",
            emotion: "Lắng lại, tạo cảm giác tò mò nhẹ nhàng",
            pauseAfterMs: 350,
          },
          {
            id: "seg_lr_8",
            characterId: "char_hai_minh",
            text: "Xin lỗi bác, cho tôi quá giang sang bờ bên kia được không ạ? <breath> Đã mười năm rồi... tôi mới quay lại bến đò này.",
            emotion: "Lịch sự, trầm lắng, ngập ngừng xúc động ở vế sau",
            pauseAfterMs: 650,
          },
          {
            id: "seg_lr_9",
            characterId: "narrator",
            text: "Ông Ba nâng cao ngọn đèn dầu, ánh sáng vàng dịu soi rõ gương mặt người khách lạ. Cô Út Liên khẽ kêu lên đầy bất ngờ.",
            emotion: "Dẫn mạch mượt mà, mở sang khoảnh khắc nhận ra người quen",
            pauseAfterMs: 280,
          },
          {
            id: "seg_lr_10",
            characterId: "char_ut_lien",
            text: "<gasp> Ơ, chú Hai Minh phải không? Hôm qua má cháu vừa nhắc mãi, không biết bao giờ chú mới về thăm nhà!",
            emotion: "Bất ngờ reo lên vui sướng, giọng sáng và giàu cảm xúc",
            pauseAfterMs: 620,
          },
          {
            id: "seg_lr_11",
            characterId: "narrator",
            text: "Chiếc đò nhẹ nhàng tách bến. <breath> Giữa tiếng mái chèo khua nước đều đặn, những câu chuyện cũ tưởng chừng đã ngủ quên theo năm tháng lại chầm chậm thức dậy, ấm áp như chính ánh đèn nhỏ giữa dòng sông đêm.",
            emotion: "Kết chuyện chậm rãi, sâu lắng và ngân nhẹ đầy dư vị",
            pauseAfterMs: 700,
          },
        ],
        createdAt: NOW - 1000 * 60 * 60 * 4,
        updatedAt: NOW - 1000 * 60 * 60 * 4,
      },
    ],
    createdAt: NOW - 1000 * 60 * 60 * 5,
    updatedAt: NOW - 1000 * 60 * 60 * 4,
  },
  {
    id: "sample_tea_pavilion",
    title: "Chén Trà Sớm Nơi Quán Cổ",
    author: "Tuyển tập Thanh Văn",
    summary:
      "Buổi sáng tinh sương bên giếng đá cổ, cụ Đồ Khang dạy chú tiểu An bí quyết lắng nghe tiếng nước sôi trước khi pha một ấm trà sen.",
    readingPace: "slow",
    coverImage: "/src/assets/images/cover_tea_pavilion_1796888530485.jpg",
    characters: [
      {
        id: "narrator",
        name: "Người kể chuyện",
        role: "narrator",
        voiceName: "Charon",
        toneTag: "Điềm đạm, thanh nhã",
        voicePersona:
          "Giọng kể chuyện nam trầm nhẹ, khoan thai như đọc tản văn cổ điển, nhả chữ tròn trịa và có nhịp nghỉ thoáng đãng.",
        inkColor: "#1E3A8A",
      },
      {
        id: "char_cu_do",
        name: "Cụ Đồ Khang",
        role: "character",
        voiceName: "Charon",
        toneTag: "Khoan thai, minh triết",
        voicePersona:
          "Giọng cụ già ngoài bảy mươi, trầm ấm, hơi chậm rãi, từng lời nói toát lên sự điềm tĩnh và nét hóm hỉnh hiền từ.",
        inkColor: "#78350F",
      },
      {
        id: "char_tieu_an",
        name: "Chú Tiểu An",
        role: "character",
        voiceName: "Puck",
        toneTag: "Hồn nhiên, tò mò",
        voicePersona:
          "Giọng cậu bé mười tuổi trong trẻo, lễ phép, tràn đầy sự tò mò hồn nhiên và hào hứng khi khám phá điều mới.",
        inkColor: "#14532D",
      },
    ],
    activeEpisodeId: "ep_tp_1",
    episodes: [
      {
        id: "ep_tp_1",
        title: "Tập 1: Nghe Tiếng Nước Reo",
        rawText: `Sương sớm còn vương trên những tàu lá trúc xanh thẫm bên hiên quán trà cũ. Bên giếng đá rêu xanh, chú tiểu An đang khom lưng kéo gầu nước mát, đôi má ửng hồng vì cái lạnh đầu đông.

Cụ Đồ Khang ngồi nơi bàn gỗ lim, tay thong thả tráng ấm đất nung, khẽ gọi:
— An à, con rót nước vào siêu đồng vừa đủ thôi, đừng đầy quá kẻo lúc sôi lại trào mất hương lửa.

Chú tiểu An nhanh nhẹn bưng siêu nước đặt lên bếp than hồng, tò mò hỏi:
— Thưa cụ, sao mỗi lần pha trà cụ đều nhắm mắt nghe tiếng ấm reo ạ? Cháu thấy nước sôi thì lúc nào chẳng giống nhau.

Cụ Đồ mỉm cười, khẽ vuốt chòm râu bạc:
— Con thử lắng tai xem. Ban đầu tiếng nước nhỏ như gió lùa qua rừng thông, lát sau lại rì rào như sóng vỗ bờ cát. Đợi khi tiếng reo vừa dịu xuống một nhịp, ấy mới là lúc nước chín tới, pha trà không bị cháy lá mà hương sen lại tỏa tròn nhất.

Chú tiểu An nghiêng đầu lắng nghe thật kỹ, đôi mắt chợt sáng lên:
— Ôi, đúng thật cụ ạ! Cháu nghe như có tiếng mưa phùn rơi trên mái ngói vậy!`,
        segments: [
          {
            id: "seg_tp_1",
            characterId: "narrator",
            text: "Sương sớm còn vương trên những tàu lá trúc xanh thẫm bên hiên quán trà cũ. <breath> Bên giếng đá rêu xanh, chú tiểu An đang khom lưng kéo gầu nước mát, đôi má ửng hồng vì cái lạnh đầu đông.",
            emotion: "Êm dịu, chậm rãi, vẽ nên khung cảnh sáng sớm thanh bình",
            pauseAfterMs: 520,
          },
          {
            id: "seg_tp_2",
            characterId: "char_cu_do",
            text: "An à, con rót nước vào siêu đồng vừa đủ thôi, <breath> đừng đầy quá kẻo lúc sôi lại trào mất hương lửa.",
            emotion: "Nhẹ nhàng, ân cần, giọng trầm ấm ngân nhẹ",
            pauseAfterMs: 450,
          },
          {
            id: "seg_tp_3",
            characterId: "char_tieu_an",
            text: "Thưa cụ, sao mỗi lần pha trà cụ đều nhắm mắt nghe tiếng ấm reo ạ? Cháu thấy nước sôi thì lúc nào chẳng giống nhau.",
            emotion: "Hỏi hồn nhiên, trong trẻo, nhấn nhẹ ở cuối câu hỏi",
            pauseAfterMs: 480,
          },
          {
            id: "seg_tp_4",
            characterId: "char_cu_do",
            text: "<laugh> Con thử lắng tai xem. <breath> Ban đầu tiếng nước nhỏ như gió lùa qua rừng thông, lát sau lại rì rào như sóng vỗ bờ cát. Đợi khi tiếng reo vừa dịu xuống một nhịp, ấy mới là lúc nước chín tới, pha trà không bị cháy lá mà hương sen lại tỏa tròn nhất.",
            emotion: "Cười hiền từ, kể chậm rãi, nhấn nhá tinh tế từng hình ảnh",
            pauseAfterMs: 600,
          },
          {
            id: "seg_tp_5",
            characterId: "char_tieu_an",
            text: "<gasp> Ôi, đúng thật cụ ạ! Cháu nghe như có tiếng mưa phùn rơi trên mái ngói vậy!",
            emotion: "Ngạc nhiên reo khẽ đầy thích thú và ngây thơ",
            pauseAfterMs: 600,
          },
        ],
        createdAt: NOW - 1000 * 60 * 60 * 24,
        updatedAt: NOW - 1000 * 60 * 60 * 24,
      },
    ],
    createdAt: NOW - 1000 * 60 * 60 * 24,
    updatedAt: NOW - 1000 * 60 * 60 * 24,
  },
  {
    id: "sample_night_train",
    title: "Chuyến Tàu Đêm Qua Cầu Đá",
    author: "Tuyển tập Thanh Văn",
    summary:
      "Trên toa tàu đêm chạy ngang thung lũng sương mù, một bức ký họa bị bỏ quên nối lại câu chuyện giữa ba vị khách xa lạ.",
    readingPace: "natural",
    coverImage: "/src/assets/images/cover_night_train_1796888525734.jpg",
    characters: [
      {
        id: "narrator",
        name: "Người kể chuyện",
        role: "narrator",
        voiceName: "Kore",
        toneTag: "Trầm lắng, điện ảnh",
        voicePersona:
          "Giọng kể chuyện nữ sâu lắng, tiết tấu vừa phải, tạo không khí hoài niệm và chút bí ẩn trên chuyến tàu đêm.",
        inkColor: "#1E3A8A",
      },
      {
        id: "char_soat_ve",
        name: "Bác Soát Vé",
        role: "character",
        voiceName: "Charon",
        toneTag: "Lịch thiệp, dày dặn",
        voicePersona:
          "Giọng bác trung niên làm nghề đường sắt lâu năm, rõ ràng, lịch sự và ấm áp.",
        inkColor: "#7C2D12",
      },
      {
        id: "char_hoa_si",
        name: "Chàng Họa Sĩ",
        role: "character",
        voiceName: "Puck",
        toneTag: "Nhiệt thành, tự nhiên",
        voicePersona:
          "Giọng nam thanh niên ngoài hai lăm, hơi vội vã mừng rỡ, tự nhiên và chân thành.",
        inkColor: "#0F4C5C",
      },
      {
        id: "char_co_gai",
        name: "Cô Gái Áo Măng-tô",
        role: "character",
        voiceName: "Zephyr",
        toneTag: "Nhẹ nhàng, tinh tế",
        voicePersona:
          "Giọng nữ trẻ thanh nhẹ, nói chậm rãi đầy quan sát, có chút dịu dàng bí ẩn.",
        inkColor: "#4C1D95",
      },
    ],
    activeEpisodeId: "ep_nt_1",
    episodes: [
      {
        id: "ep_nt_1",
        title: "Tập 1: Bức Ký Họa Toa Số Bốn",
        rawText: `Đoàn tàu đêm lắc lư nhẹ khi bắt đầu tiến lên cây cầu đá cao vút giữa thung lũng sương. Tiếng bánh sắt gõ nhịp đều đều bên ngoài khung cửa kính đọng hơi lạnh.

Bác soát vé đẩy cửa toa số bốn, tay cầm chiếc đèn pin nhỏ và một tờ giấy vẽ gấp tư:
— Xin phép quý khách, có ai đánh rơi bức vẽ cầu đá này ở toa ăn không ạ?

Chàng họa sĩ trẻ ngồi cạnh cửa sổ giật mình vỗ nhẹ vào túi áo, vội vàng đứng dậy:
— Ôi may quá, của tôi đấy bác ơi! Tôi cứ tưởng để quên dưới ga rồi.

Cô gái mặc áo măng-tô ngồi đối diện khẽ nghiêng người nhìn theo nét chì trên trang giấy, mỉm cười dịu dàng:
— Anh vẽ cây cầu này từ mùa đông năm ngoái phải không? Cái bóng đèn nhỏ ở nhịp cầu thứ ba ấy, tuần trước người ta mới tháo xuống rồi.`,
        segments: [
          {
            id: "seg_nt_1",
            characterId: "narrator",
            text: "Đoàn tàu đêm lắc lư nhẹ khi bắt đầu tiến lên cây cầu đá cao vút giữa thung lũng sương. <breath> Tiếng bánh sắt gõ nhịp đều đều bên ngoài khung cửa kính đọng hơi lạnh.",
            emotion: "Kể chậm, trầm ấm, gợi cảm giác không gian đêm tĩnh lặng",
            pauseAfterMs: 500,
          },
          {
            id: "seg_nt_2",
            characterId: "char_soat_ve",
            text: "Xin phép quý khách, <breath> có ai đánh rơi bức vẽ cầu đá này ở toa ăn không ạ?",
            emotion: "Lịch sự, vang nhẹ vừa đủ trong toa tàu yên tĩnh",
            pauseAfterMs: 420,
          },
          {
            id: "seg_nt_3",
            characterId: "char_hoa_si",
            text: "<gasp> Ôi may quá, của tôi đấy bác ơi! Tôi cứ tưởng để quên dưới ga rồi.",
            emotion: "Giật mình rồi thở phào mừng rỡ, giọng sôi nổi tự nhiên",
            pauseAfterMs: 480,
          },
          {
            id: "seg_nt_4",
            characterId: "char_co_gai",
            text: "Anh vẽ cây cầu này từ mùa đông năm ngoái phải không? <breath> Cái bóng đèn nhỏ ở nhịp cầu thứ ba ấy... tuần trước người ta mới tháo xuống rồi.",
            emotion: "Nói khẽ, tinh tế, nhấn nhẹ đầy bất ngờ ở vế cuối",
            pauseAfterMs: 650,
          },
        ],
        createdAt: NOW - 1000 * 60 * 60 * 48,
        updatedAt: NOW - 1000 * 60 * 60 * 48,
      },
    ],
    createdAt: NOW - 1000 * 60 * 60 * 48,
    updatedAt: NOW - 1000 * 60 * 60 * 48,
  },
];
