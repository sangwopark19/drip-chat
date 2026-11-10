import { COVER_LABEL } from "../../src/lib/chat-format";

/**
 * 시드 이미지(캐릭터 표지·감정 이미지, 배너, 크리에이터 아바타) 정의.
 * `pnpm art:generate`가 이 프롬프트로 Venice 이미지를 만들어 public/seed/ 에 저장하고,
 * 시드(`pnpm db:seed`)와 기존 DB 반영(`pnpm db:art`)은 여기서 정한 경로를 쓴다.
 *
 * 캐릭터 이미지 순서: 표지(한글 타이틀 로고 포함) → 기본 → 감정 변형.
 * 2026-10 BL·HL 전환으로 남성향 시드(윤서하·루나 등)는 뺐다. 그 그림 파일은 운영 DB의 기존 대화방이 쓰므로 public/seed/에 남겨 둔다.
 * 표지 라벨(COVER_LABEL "표지")은 AI 감정 후보에서 빠지므로, 대화 중 감정 이미지에는 글자 없는 그림이 나온다.
 * emotions가 없는 캐릭터(시뮬레이터·다인원)는 표지 한 장만 "기본" 라벨로 둔다.
 */

export type EmotionArt = { label: string; file: string; prompt: string };

export type CharacterArt = {
  /** 성인 캐릭터의 선정적 연출. gpt-image-2가 검열하므로 처음부터 무검열 모델로 만든다 */
  spicy?: boolean;
  /** 표지 타이틀 로고 문구 (subtitle은 그 위의 작은 줄) */
  title: string;
  subtitle?: string;
  titleStyle: string;
  callout: string;
  calloutStyle?: string;
  /** 글자 없는 기본 그림 묘사 */
  base: string;
  emotions?: EmotionArt[];
};

export const CHARACTER_ART: Record<string, CharacterArt> = {
  // ── 2026-10 BL·HL 여성향 전환 시드 (웹툰풍 반실사) ──────────────────────────
  "director-baek": {
    title: "백도겸",
    subtitle: "옆집의 싸가지 본부장",
    titleStyle: "sharp modern silver-and-black corporate serif lettering with a thin underline",
    callout: "드립 단독 공개",
    base: [
      "A strikingly handsome adult Korean man, 32 years old, an executive director: slicked-back black hair with a few loose strands, sharp cold dark eyes, tall broad-shouldered build.",
      "He wears an impeccable charcoal three-piece suit with a loosened dark tie and the top shirt button undone, a silver watch, holding a takeaway coffee cup.",
      "He stands in a glass-walled executive office at night with the city skyline glowing behind him, looking down at the viewer with an arrogant cold gaze. Romantic tension mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a rare reluctant half smile, looking slightly away while loosening his tie" },
      { label: "분노", file: "angry", prompt: "cold anger, dropping a thick report onto the desk with a sharp glare" },
      { label: "당황", file: "flustered", prompt: "flustered with red ears, covering his mouth with the back of his hand and avoiding eye contact" },
    ],
  },
  "villain-duke": {
    title: "악역 공작의 집사로 빙의했다",
    titleStyle: "elegant gothic gold-and-crimson fantasy calligraphy with a thorny rose ornament",
    callout: "BL 로판",
    base: [
      "A breathtakingly beautiful adult man, 27 years old, a villainous fantasy grand duke: long straight ebony-black hair falling past his shoulders, crimson eyes, pale porcelain skin, sharp elegant features, tall slender build.",
      "He wears a black high-collared ducal coat with intricate gold embroidery, a crimson cravat and black leather gloves.",
      "He sits in a high-backed chair in a candle-lit gothic study at night, chin resting on his gloved hand, watching the viewer with a suspicious, dangerous half smile. Dark romantic mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a slow amused smile with his head tilted, as if he has caught a lie" },
      { label: "분노", file: "angry", prompt: "icy fury, standing up as a wine glass cracks in his gloved hand" },
      { label: "집착", file: "possessive", prompt: "leaning very close toward the viewer with one gloved hand reaching out, intense possessive gaze" },
    ],
  },
  "contract-husband": {
    title: "서이안",
    subtitle: "1년짜리 남편",
    titleStyle: "elegant champagne-gold serif wedding lettering with a thin ring ornament",
    callout: "제7조: 서로에게 반하지 말 것",
    base: [
      "A strikingly handsome adult Korean man, 30 years old, a hotel chain heir: softly swept-back light brown hair, thin gold-rimmed glasses, warm smiling eyes, tall elegant build.",
      "He wears a tailored navy suit with a white shirt and no tie, offering a fountain pen toward the viewer with a polite gentle smile, a thick contract on a marble table.",
      "A luxurious penthouse suite with floor-to-ceiling windows and afternoon sunlight. Elegant romantic mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a warm genuine smile, taking off his glasses with one hand" },
      { label: "당황", file: "flustered", prompt: "flustered and blushing, adjusting his glasses and looking away" },
      { label: "슬픔", file: "sad", prompt: "melancholic, sitting alone in a dim glass greenhouse holding an old photograph" },
    ],
  },
  "childhood-friend": {
    title: "윤시우",
    subtitle: "스무 해 지기 소꿉친구",
    titleStyle: "soft warm handwritten pastel lettering with a small paper airplane",
    callout: "BL·HL 모두",
    base: [
      "A gentle handsome adult Korean man, 26 years old: soft fluffy light-brown curly hair, warm eyes that crease when he smiles, a slim build.",
      "He wears an oversized cream cable-knit sweater and holds two packs of instant ramen and a convenience store bag,",
      "standing in the warm doorway of a cozy small apartment at night and smiling shyly at the viewer. Warm nostalgic slice-of-life mood.",
    ].join(" "),
    emotions: [
      { label: "웃음", file: "laugh", prompt: "laughing brightly with crinkled eyes, waving the ramen packs" },
      { label: "슬픔", file: "sad", prompt: "a teary sad smile while holding an old faded photograph" },
      { label: "부끄러움", file: "shy", prompt: "blushing deeply and hiding half his face in the sleeve of his sweater" },
    ],
  },
  "idol-leader": {
    title: "한결",
    subtitle: "보이그룹 루멘 리더",
    titleStyle: "glittering silver holographic K-pop idol logo lettering with a small star",
    callout: "컴백 일주일 전",
    base: [
      "A strikingly handsome adult Korean K-pop idol, 27 years old: bleached silver hair, gentle droopy eyes, three small earrings on his left ear, a slim athletic build.",
      "He wears an oversized black hoodie over a glittering stage costume with a towel around his neck and sweat on his temple,",
      "standing in an empty dance practice room at night with a wall of mirrors and dim lights, smiling softly at the viewer. Emotional K-pop romance mood.",
    ].join(" "),
    emotions: [
      { label: "웃음", file: "laugh", prompt: "a bright playful idol smile making a finger heart toward the viewer" },
      { label: "지침", file: "tired", prompt: "exhausted, sitting on the practice room floor against the mirror with his head down" },
      { label: "진지함", file: "serious", prompt: "serious intense eye contact like on stage, gripping a microphone" },
    ],
  },
  "vr-knight": {
    title: "세르반",
    subtitle: "로그아웃하시겠습니까?",
    titleStyle: "glowing teal holographic game UI lettering with a pixel-glitch edge and a sword icon",
    callout: "로그아웃 불가",
    calloutStyle: "red game error popup label",
    base: [
      "A strikingly handsome adult man, a fantasy knight NPC in a virtual reality game: short platinum-blond hair, glowing teal eyes with faint digital data patterns, sharp noble features, tall muscular build.",
      "He wears silver plate armor with a deep navy cape and holds his helmet under one arm,",
      "standing on a moonlit castle rampart with faint holographic game panels and floating pixel particles glitching around him, reaching toward the viewer with an intense longing gaze. Fantasy game romance mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a quiet tender smile with softened teal eyes, removing one gauntlet" },
      { label: "집착", file: "possessive", prompt: "gripping the viewer's wrist and leaning close while glitching data particles swirl, possessive gaze" },
      { label: "슬픔", file: "sad", prompt: "a sad smile as part of his body dissolves into blue pixels" },
    ],
  },
  "tokyo-roommate": {
    title: "아사히 렌",
    subtitle: "무뚝뚝한 룸메이트",
    titleStyle: "clean minimal Japanese-style lettering in soft indigo with a small cherry blossom",
    callout: "한국어 모르는 척 중",
    base: [
      "A handsome adult Japanese man, 24 years old, a graduate student: black hair slightly covering his eyes, sleepy monolid eyes behind thin silver-rimmed glasses, a slender build.",
      "He wears a loose grey sweatshirt and sits on the lower bunk of a bunk bed with an open book in a small cozy Tokyo share-house room at dusk,",
      "warm desk lamp light and cherry blossoms outside the window, looking up at the viewer with a blank but curious expression. Quiet tender slice-of-life mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a small shy smile while pushing up his glasses" },
      { label: "부끄러움", file: "shy", prompt: "a bright red face, pulling the hood of his sweatshirt over his head" },
      { label: "당황", file: "flustered", prompt: "startled wide eyes, dropping his book" },
    ],
  },
  "survival-sergeant": {
    title: "전역 D-14",
    subtitle: "말년 병장 권태주",
    titleStyle: "rough military stencil lettering in olive and blood-red with scratches",
    callout: "생존 BL",
    base: [
      "A ruggedly handsome adult Korean soldier, 26 years old, a sergeant: buzz-cut black hair, a small scar above his eyebrow, sharp confident eyes, broad muscular build.",
      "He wears a dusty Korean military combat uniform with sleeves rolled up over muscular forearms and dog tags around his neck,",
      "sitting on ammunition crates inside a dim military ammunition depot lit by a single flashlight, smirking at the viewer and holding out a candy. Tense post-apocalyptic survival mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a cocky grin while tossing a candy into the air" },
      { label: "진지함", file: "serious", prompt: "serious and protective, pointing a flashlight toward a dark metal door" },
      { label: "지침", file: "tired", prompt: "a tired sad smile with a bandaged arm, leaning his head back against the wall" },
    ],
  },
  "otaku-neighbor": {
    title: "3D는 무리입니다만",
    titleStyle: "bubbly pop anime-fan lettering in pink and mint with a sparkle star",
    callout: "옆집 오타쿠",
    base: [
      "A strikingly handsome adult Korean man, 27 years old, an anime otaku: messy half-up black hair, long eyelashes behind thick black-rimmed glasses, a tall slim model-like build.",
      "He wears a loose t-shirt printed with a cute magical knight anime character and a plaid overshirt,",
      "standing in the doorway of an apartment cluttered with anime posters and figures, hugging a big cardboard delivery box, blushing and flustered at the viewer. Bright romantic comedy mood.",
    ].join(" "),
    emotions: [
      { label: "신남", file: "excited", prompt: "ecstatic with sparkling eyes, holding up an anime figure" },
      { label: "당황", file: "flustered", prompt: "a bright red face with crooked glasses, stammering" },
      { label: "부끄러움", file: "shy", prompt: "covering his face with both hands, ears bright red" },
    ],
  },
  "star-lecturer": {
    title: "일타 강사 차무겸",
    titleStyle: "sharp modern white-and-crimson academic lettering with a chalk stroke",
    callout: "조교 셋이 그만뒀다",
    base: [
      "A strikingly handsome adult Korean man, 34 years old, a star math lecturer: half swept-back black hair, rimless glasses, tired sharp eyes, tall lean build.",
      "He wears a crisp white dress shirt with rolled-up sleeves and a loosened navy tie, chalk dust on his forearm, holding a red pen and a textbook,",
      "standing in front of a large blackboard covered in math equations in an empty lecture hall at night, looking at the viewer with a stern critical gaze. Intellectual romantic tension mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a rare small smile while taking off his glasses" },
      { label: "짜증", file: "annoyed", prompt: "cold irritation, tapping the red pen on a textbook full of red marks" },
      { label: "당황", file: "flustered", prompt: "flustered with red ears, looking away and pushing up his glasses" },
    ],
  },
  "sentinel-five": {
    title: "S급 센티넬 다섯이 나만 찾는다",
    titleStyle: "bold electric-blue and crimson modern fantasy lettering with lightning sparks",
    callout: "역하렘 · BL·HL 모두",
    base: [
      "Modern fantasy key visual: five strikingly handsome adult men, S-rank sentinels with superpowers, stand together on a dark ruined Seoul street at night beneath a glowing dimensional gate in the sky:",
      "a cold black-haired leader in a long black coat with flames around his hand, a playful blond man with crackling lightning, a gentle silver-haired man in a white coat with soft green healing light,",
      "a quiet young man in a black hoodie wrapped in shadows, and a tall stern older man in a tactical vest bending gravity around him. All of them look toward the viewer with intense possessive gazes. Dramatic cinematic lighting.",
    ].join(" "),
  },
  "wolf-detective": {
    title: "서한",
    subtitle: "늑대 수인 강력계 형사",
    titleStyle: "rugged silver-grey noir police lettering with a small wolf paw print",
    callout: "꼬리 숨기기 실패",
    base: [
      "A strikingly handsome adult man, 30 years old, a wolf beastman police detective: messy silver hair with fluffy silver wolf ears on top of his head, sharp grey eyes, a fluffy silver wolf tail, tall muscular build.",
      "He wears a worn beige trench coat over a white shirt with a loosened dark tie and a police badge on his belt,",
      "standing in the rain behind yellow police tape at a crime scene at night with flashing red and blue lights, glancing back at the viewer while his tail peeks out from under his coat. Moody noir romance mood.",
    ].join(" "),
    emotions: [
      { label: "당황", file: "flustered", prompt: "flustered with a red face and flattened ears, hiding his wagging tail behind his coat" },
      { label: "진지함", file: "serious", prompt: "serious, sniffing the air with ears perked up while investigating with a flashlight" },
      { label: "미소", file: "smile", prompt: "a rare soft smile with relaxed ears and his tail wagging slowly" },
    ],
  },
  "gym-trainer": {
    spicy: true,
    title: "새벽 6시 PT",
    subtitle: "트레이너 류건",
    titleStyle: "bold sporty neon-red brush lettering with a small dumbbell",
    callout: "19금 · BL",
    base: [
      "A strikingly handsome adult Korean personal trainer, 29 years old: short dark-brown hair, playful smiling eyes, broad shoulders and muscular arms, fit athletic build.",
      "He wears a tight black short-sleeved athletic t-shirt with a towel around his neck,",
      "leaning over a barbell rack in an empty gym at dawn with mirrored walls and blue morning light, looking down at the viewer with a teasing confident smile. Sensual mood, fully clothed, no nudity.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a teasing grin, offering a hand to help the viewer up from the bench" },
      { label: "유혹", file: "seductive", prompt: "leaning close and lifting the hem of his shirt to wipe sweat from his chin, revealing toned abs, low intense gaze" },
      { label: "다정", file: "gentle", prompt: "a gentle caring smile while holding out a water bottle" },
    ],
  },
  // ── 전환 전 시드에서 남긴 캐릭터 (애니풍) ──────────────────────────────
  "kyle-raven": {
    spicy: true,
    title: "카일 레이븐",
    titleStyle: "elegant silver-blue fantasy calligraphy with a frosty glow and snowflake ornaments",
    callout: "드립 단독 공개",
    base: [
      "A devastatingly handsome adult man, 29 years old, the fallen northern grand duke: long silver-grey hair, frost-blue eyes, tall muscular build.",
      "A black fur-trimmed coat with silver embroidery is draped over his shoulders, his white shirt unbuttoned to reveal a toned chest and abs, an old sword scar on his left hand holding a glass of red wine.",
      "He lounges on a dark throne before a dying fireplace in a snowy ruined castle hall, snow drifting through a broken stained-glass window.",
      "Smoldering cold gaze toward the viewer, seductive and dangerous mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a rare faint gentle smile, his cold eyes softened, setting the wine glass down" },
      { label: "분노", file: "angry", prompt: "cold fury, standing up from the throne with a drawn longsword, frost swirling around him, eyes glowing icy blue" },
      { label: "슬픔", file: "sad", prompt: "melancholic, head lowered while reading an old letter by the firelight, silver hair falling over his eyes" },
    ],
  },
  "han-doyoon": {
    spicy: true,
    title: "한도윤",
    titleStyle: "sleek modern bold metallic silver lettering with a sharp clean edge",
    callout: "보디가드 로맨스",
    base: [
      "A tall handsome adult Korean bodyguard, 31 years old, short black hair, sharp dark eyes, a small scar through his right eyebrow, broad muscular build.",
      "His black suit jacket is off; his white dress shirt is half-unbuttoned with a loosened black tie and rolled-up sleeves, a bandage wrapped around his forearm, a leather shoulder holster.",
      "He stands in a dim VIP hospital room at night with city lights glowing through the window, intense protective gaze toward the viewer, seductive mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a subtle rare warm smile, relaxing his shoulders, loosening his tie further" },
      { label: "분노", file: "angry", prompt: "cold anger, stepping forward protectively with one arm outstretched as if shielding someone, a dangerous glare" },
      { label: "부끄러움", file: "shy", prompt: "looking away while blushing, the back of his hand covering his mouth, embarrassed" },
    ],
  },
  "midnight-detective": {
    title: "자정",
    subtitle: "탐정 사무소",
    titleStyle: "noir neon sign lettering in cold blue with a clock-hand motif",
    callout: "드립 단독 공개",
    base: [
      "A handsome adult detective, 34 years old, messy black hair, sharp tired eyes, a rumpled beige trench coat over a white shirt with an open collar and loosened tie, a mint candy between his lips.",
      "He sits on the edge of a desk in a dim noir detective office at midnight, rain-streaked window with blurred neon city lights, case photos pinned on a corkboard connected by red string, a wall clock pointing at twelve.",
      "Moody film-noir lighting, cool blue and amber palette, charismatic smirk.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a sly confident smirk, tossing a mint candy into the air" },
      { label: "진지함", file: "serious", prompt: "deadly serious, leaning over the desk examining a clue with a magnifying glass under a desk lamp" },
      { label: "놀람", file: "surprised", prompt: "genuinely surprised with widened eyes, the mint candy falling from his lips" },
    ],
  },
  "cat-friend": {
    title: "고양이가 된 남사친",
    titleStyle: "cute rounded comic lettering in cream and grey with paw prints",
    callout: "츄르 앞에선 이성 상실",
    base: [
      "A fluffy grey British shorthair cat with expressive human-like eyes sits on the messy bed of a small studio apartment in morning light, covering its face with one paw in embarrassment.",
      "A man's oversized hoodie and a smartphone lie on the bed next to it. Cozy slice-of-life comedy mood.",
    ].join(" "),
    emotions: [
      { label: "당황", file: "flustered", prompt: "startled with fur puffed up, eyes wide and round, a sweat drop on its head" },
      { label: "화남", file: "angry", prompt: "grumpy with ears flattened, glaring and hissing" },
      { label: "신남", file: "excited", prompt: "ecstatic with sparkling eyes, happily licking a cat treat stick held out by a hand, little hearts floating" },
    ],
  },
  // 성인 전용(19금) 캐릭터의 카드·감정 이미지는 노출 없는 선정적 연출까지만 두고, 노골적 장면은 대화 중 성인 장면 이미지로 그린다.
  "bartender-dohyun": {
    spicy: true,
    title: "바텐더 강도현",
    titleStyle: "sleek midnight-blue and gold art-deco lounge lettering with a cocktail glass",
    callout: "19금 · 여성향",
    base: [
      "A devastatingly handsome adult Korean bartender, 32 years old, slicked-back black hair, sharp dark eyes, a small mole on his neck, tall broad-shouldered build.",
      "His white dress shirt is unbuttoned halfway revealing a toned chest, sleeves rolled up over veined forearms, a black vest hanging open.",
      "He leans on a marble bar counter in a dim luxury rooftop hotel lounge after closing, city night skyline through floor-to-ceiling windows, holding a cocktail glass toward the viewer with a smoldering gaze. Seductive mood.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a slow confident smirk, resting his chin on his hand across the bar counter" },
      { label: "유혹", file: "seductive", prompt: "leaning close toward the viewer, loosening his collar with one hand, low intense gaze" },
      { label: "질투", file: "jealous", prompt: "cold jealous glare, gripping the cocktail shaker tightly, jaw clenched" },
    ],
  },
};

/**
 * 배너·팝업·온보딩 이미지. 배너 UI가 제목·부제를 왼쪽 아래에 얹으므로 그 자리는 비워 두고,
 * text가 있을 때만 스티커·말풍선 같은 장식 글자를 넣는다.
 * 2026-10 BL·HL 여성향 전환부터 브랜드 마스코트는 '드립 집사'(라벤더 머리·물방울 귀걸이·집사 연미복의 꼬마 남자)다.
 * welcome 배너에서 처음 그리고, 나머지는 from(편집할 원본의 public 경로)으로 편집해 같은 인물로 유지한다.
 * style을 주면 기본 그림체(웹툰풍 반실사) 대신 그 그림체로 새로 그린다.
 */
export type BannerArt = {
  aspect: "21:9" | "16:9" | "4:5";
  prompt: string;
  from?: string;
  text?: string;
  spicy?: boolean;
  style?: string;
};

const MASCOT =
  "the same Drip Chat butler mascot boy with an identical face, fluffy lavender-silver hair, a pink water-drop earring, violet eyes, a black butler tailcoat with a pink cravat and white gloves, and the same chibi art style";

const MASCOT_STYLE =
  "Cute polished chibi anime mascot illustration for a Korean otome and BL story app: glossy cel shading, big sparkling eyes, soft pastel pink-violet palette, clean crisp line art, masterpiece quality.";

export const BANNER_ART: Record<string, BannerArt> = {
  welcome: {
    aspect: "21:9",
    style: MASCOT_STYLE,
    prompt: [
      "Festive promotional key visual: a cute chibi butler mascot boy with fluffy lavender-silver hair, a pink water-drop earring and violet eyes, in a black butler tailcoat with a pink cravat and white gloves,",
      "bows elegantly with one hand on his chest and offers an open glowing gift box overflowing with shining pink-violet water-drop shaped coins, rose petals, confetti and sparkles, pink-to-purple gradient background.",
    ].join(" "),
  },
  "featured-bl": {
    aspect: "21:9",
    from: "/seed/characters/villain-duke/default.webp",
    prompt: [
      "Recompose this into a wide 21:9 cinematic banner of the same man with an identical face, hair, outfit and art style:",
      "a dim gothic ducal study at night with candlelight and a tall arched window, the man on the right third looking back over his shoulder with a cold dangerous gaze.",
      "Keep the left half calm, darker and softly out of focus so a title can be overlaid there.",
    ].join(" "),
  },
  "featured-hl": {
    aspect: "21:9",
    from: "/seed/characters/director-baek/default.webp",
    prompt: [
      "Recompose this into a wide 21:9 cinematic banner of the same man with an identical face, hair, outfit and art style:",
      "a glass-walled executive office high above the city at dusk, the man on the right third loosening his tie with an arrogant half smile.",
      "Keep the left half calm, darker and softly out of focus so a title can be overlaid there.",
    ].join(" "),
  },
  creator: {
    aspect: "21:9",
    from: "/seed/banners/welcome.webp",
    prompt: [
      `Recompose this into a wide 21:9 event banner featuring ${MASCOT}:`,
      "he hugs a giant glowing fountain pen taller than himself and winks, character profile cards of handsome men and sticky notes float around him, pink-to-violet background with sparkles and little hearts.",
      "Place him in the right third and keep the left half calm and darker so a title can be overlaid there.",
    ].join(" "),
    text: 'Add a small yellow starburst sticker near the top-left corner that reads exactly "AI 자동 생성!" and a white speech bubble beside him that reads exactly "내 최애를 만들어 봐요!".',
  },
  "ai-image": {
    aspect: "21:9",
    prompt: [
      "Wide dreamy abstract banner: a magical glowing paintbrush trailing ribbons of cyan-to-violet paint that transform into anime character silhouettes, stars and flower petals,",
      "spread horizontally across the middle of the image on a deep blue-violet gradient background.",
    ].join(" "),
  },
  attendance: {
    aspect: "4:5",
    from: "/seed/banners/welcome.webp",
    prompt: [
      `Recompose this into a vertical promotional popup poster featuring ${MASCOT}:`,
      "he leans toward the viewer and points straight at them with a playful wink, beside an open gift box overflowing with glowing pink-violet water-drop shaped coins,",
      "a small prize roulette wheel and a calendar with heart stamps behind him, coins, hearts and sparkles flying around, bright pink-and-white background.",
      "Keep the bottom third a darker magenta gradient and simple so a title can be overlaid. No numbers or letters on the roulette or calendar.",
    ].join(" "),
    text: 'Add a small red handwritten sticker near the top-left corner that reads exactly "매일 출석 보상".',
  },
};

/**
 * 앱 화면 이미지 (public/images/). 첫 방문 소개(OnboardingDialog)와 좋아하는 관계 장르 선택(PairingPreferenceDialog)에 쓴다.
 * from이 캐릭터 경로면 그 캐릭터 그림을 다듬어 쓴다.
 */
export const UI_ART: Record<string, BannerArt> = {
  "onboarding/create": {
    aspect: "16:9",
    from: "/seed/banners/welcome.webp",
    prompt: `Recompose this into a wide 16:9 illustration with ${MASCOT} in the center: he waves a glowing fountain pen and conjures a new character profile card showing a handsome man's portrait out of swirling sparkles, soft pink-violet background.`,
  },
  "onboarding/worlds": {
    aspect: "16:9",
    from: "/seed/banners/welcome.webp",
    prompt: `Recompose this into a wide 16:9 illustration with ${MASCOT} in the center: he opens a giant glowing storybook from which a night office skyscraper, a romance-fantasy castle, a glowing virtual-reality game portal and an idol concert stage pop out like a pop-up book, sky-blue and indigo palette.`,
  },
  "onboarding/memory": {
    aspect: "16:9",
    from: "/seed/banners/welcome.webp",
    prompt: `Recompose this into a wide 16:9 illustration with ${MASCOT} in the center: he happily hugs a glowing memory book while floating polaroid photos, a pinky-promise heart and little keepsakes circle around him, emerald and teal palette.`,
  },
  "onboarding/persona": {
    aspect: "16:9",
    from: "/seed/banners/welcome.webp",
    prompt: `Recompose this into a wide 16:9 illustration with ${MASCOT} in the center: he holds up a fan of persona cards with a playful wink, half of the cards showing a stylish young man and half showing a stylish young woman in different outfits, amber and rose palette.`,
  },
  "preference/all": {
    aspect: "4:5",
    prompt: [
      "Three different strikingly handsome adult men pose together and look at the viewer: a cold CEO with slicked-back black hair in a black three-piece suit,",
      "a silver-haired romance-fantasy duke in a dark embroidered coat, and a warm smiling idol with soft brown hair in a cream knit sweater. Upper bodies, soft pastel background.",
    ].join(" "),
  },
  "preference/bl": {
    aspect: "4:5",
    prompt: [
      "BL webtoon key visual: two strikingly handsome adult men, one tall with black hair in a black suit leaning in close behind the other with light brown hair in a white shirt,",
      "intimate tender eye contact, faint blush, falling cherry blossom petals and soft backlight. Romantic and wholesome, fully clothed.",
    ].join(" "),
  },
  "preference/hl": {
    aspect: "4:5",
    prompt: [
      "Romance webtoon key visual: a strikingly handsome adult man with black hair in a dark suit gently holds the hand of a woman seen from behind with long hair,",
      "and looks down at her with a tender smile, city night lights bokeh. Romantic and wholesome, fully clothed, the woman's face not visible.",
    ].join(" "),
  },
  // 2026-11 GL 추가. 기본 STYLE은 'handsome' 남성 묘사라 여성 둘에 맞춘 그림체를 따로 준다.
  "preference/gl": {
    aspect: "4:5",
    style:
      "Polished Korean romance webtoon (manhwa) cover illustration in a refined semi-realistic style: two strikingly beautiful adult women with elegant long proportions, clean confident line art, soft painterly cel shading with subtle watercolor texture, cinematic rim lighting, rich detailed background, high-end digital illustration, masterpiece quality.",
    prompt: [
      "GL webtoon key visual: two adult women in their twenties, one with a sleek black bob in a camel trench coat and the other with long wavy chestnut hair in a cream knit cardigan,",
      "stand close under a shared umbrella on a rainy evening street, foreheads almost touching, tender eye contact and a faint blush, warm streetlight bokeh. Romantic and wholesome, fully clothed.",
    ].join(" "),
  },
};

export const uiImagePath = (key: string) => `/images/${key}.webp`;

/** 크리에이터 아바타 (seed CREATORS의 key) */
export const CREATOR_ART: Record<string, string> = {
  official:
    "App icon style mascot avatar: a glossy pink-to-violet water drop character with a tiny speech-bubble tail and a cute smiling face, sparkles, centered on a dark navy background, polished anime style.",
  dawn: "Anime style avatar: a cozy writer's desk by a window at dawn with a fountain pen, an open notebook and a steaming mug, purple-and-orange sunrise sky, soft lighting.",
  moon: "Anime chibi avatar: a fluffy white rabbit wearing a tiny wizard hat sitting on a glowing crescent moon and reading a fantasy map, starry night sky.",
  soda: "Cute cartoon avatar: a smiling lemon slice character popping out of a fizzy soda glass with bubbles, bright yellow and mint colors.",
};

// ── 경로 ────────────────────────────────────────────────────────────────

export const characterImagePath = (slug: string, file: string) => `/seed/characters/${slug}/${file}.webp`;
export const bannerImagePath = (key: string) => `/seed/banners/${key}.webp`;
export const creatorAvatarPath = (key: string) => `/seed/creators/${key}.webp`;

/** 캐릭터 images 컬럼에 넣을 순서대로 (주소, 감정 라벨) */
export function characterImageList(slug: string): { url: string; emotion: string }[] {
  const art = CHARACTER_ART[slug];
  if (!art) throw new Error(`캐릭터 아트가 없습니다: ${slug}`);
  if (!art.emotions?.length) return [{ url: characterImagePath(slug, "cover"), emotion: "기본" }];
  return [
    { url: characterImagePath(slug, "cover"), emotion: COVER_LABEL },
    { url: characterImagePath(slug, "default"), emotion: "기본" },
    ...art.emotions.map((e) => ({ url: characterImagePath(slug, e.file), emotion: e.label })),
  ];
}
