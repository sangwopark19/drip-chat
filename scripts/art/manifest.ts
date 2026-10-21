import { COVER_LABEL } from "../../src/lib/chat-format";

/**
 * 시드 이미지(캐릭터 표지·감정 이미지, 배너, 크리에이터 아바타) 정의.
 * `pnpm art:generate`가 이 프롬프트로 Venice 이미지를 만들어 public/seed/ 에 저장하고,
 * 시드(`pnpm db:seed`)와 기존 DB 반영(`pnpm db:art`)은 여기서 정한 경로를 쓴다.
 *
 * 캐릭터 이미지 순서: 표지(한글 타이틀 로고 포함) → 기본 → 감정 변형.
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
  "yoon-seoha": {
    spicy: true,
    title: "윤서하",
    titleStyle: "soft pink-and-cream handwritten romantic brush lettering with a tiny coffee cup and heart ornament",
    callout: "감정 이미지 5종",
    base: [
      "A beautiful adult Korean woman barista, 26 years old, shoulder-length soft brown bob hair, warm brown eyes, shy smile with blushing cheeks, curvy mature figure.",
      "She wears an oversized cream off-shoulder knit sweater slipping off one bare shoulder and a dark brown canvas apron with small paint stains tied tightly at the waist, accentuating her chest and hips.",
      "She hugs a small sketchbook to her chest while leaning forward over the wooden counter of a cozy cafe at night, warm amber pendant lights, espresso machine and pastries softly blurred behind her.",
      "Romantic, alluring mood with soft sensual lighting. Fully clothed, no nudity.",
    ].join(" "),
    emotions: [
      { label: "웃음", file: "smile", prompt: "a bright happy laugh with eyes curved into crescents, one hand waving cheerfully" },
      { label: "당황", file: "flustered", prompt: "deeply flustered with a bright red face and wide eyes, hiding the sketchbook behind her back, a sweat drop on her temple" },
      { label: "화남", file: "angry", prompt: "pouting angrily with puffed cheeks and furrowed brows, hands on her hips" },
      { label: "슬픔", file: "sad", prompt: "teary eyes and a sad small smile, holding a warm coffee cup with both hands, rain streaking the window behind her" },
    ],
  },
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
  "luna-roommate": {
    title: "루나",
    titleStyle: "bubbly sparkling purple magical lettering with stars and a little wand",
    callout: "폭발 주의!",
    base: [
      "A cheerful young adult elf mage woman with silver twin-tails, pointed ears and big violet eyes, wearing a slightly singed oversized purple wizard cloak over a neat magic academy uniform.",
      "She proudly holds up a smoking wand with a confident grin and a smudge of soot on her cheek, purple magic smoke and sparkles bursting around her in a messy dormitory room full of potion bottles and spellbooks.",
      "Fun comedic fantasy mood, wholesome.",
    ].join(" "),
    emotions: [
      { label: "신남", file: "excited", prompt: "ecstatic with sparkling eyes, both fists raised in triumph, colorful firework magic exploding behind her" },
      { label: "당황", file: "flustered", prompt: "panicking with sweat drops and puffed-up frizzy hair as a magic explosion goes off right behind her" },
      { label: "슬픔", file: "sad", prompt: "crying comically with big streaming tears, clutching a crumpled exam paper" },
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
  "arche-dungeon": {
    title: "던전 도시 아르케",
    titleStyle: "golden epic fantasy RPG game logo with an engraved sword and gem",
    callout: "RPG 시뮬레이터",
    calloutStyle: "blue game UI badge",
    base: [
      "Fantasy RPG key visual: a cheerful adult guild receptionist woman with chestnut hair in a fitted guild vest stands in the foreground holding a quill and a registration form with a welcoming wink.",
      "Behind her, a bustling medieval fantasy adventurer city is built atop a gigantic glowing dungeon entrance, with adventurers, a dwarf blacksmith at a forge, a bard with a lute, banners and floating lanterns.",
      "Epic adventurous mood, golden hour light.",
    ].join(" "),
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
  "station-a17": {
    title: "에코",
    subtitle: "A-17 관제 AI",
    titleStyle: "glowing cyan holographic sci-fi tech font with scanline effects",
    callout: "산소 잔량 72시간",
    calloutStyle: "red emergency warning label",
    base: [
      "Sci-fi survival key visual inside a dark orbital space station corridor lit by red emergency lights: a lone astronaut in a white spacesuit just awakened beside an open cryo pod,",
      "and floating beside them a glowing cyan holographic AI with a gentle abstract feminine face made of light, data rings and particles.",
      "Earth glows through a large panoramic window. Tense but hopeful mood, cinematic lighting.",
    ].join(" "),
  },
  "fox-teahouse": {
    spicy: true,
    title: "여우 찻집 달무리",
    titleStyle: "elegant oriental golden brush calligraphy with a crescent moon and maple leaf ornament",
    callout: "오늘의 차 한 잔",
    base: [
      "A gorgeous adult nine-tailed fox spirit woman (gumiho) who looks in her late twenties, long silky black hair with golden fox ears, amber eyes, gentle teasing smile, voluptuous figure.",
      "Nine fluffy golden tails fan out behind her. She wears an elegant off-shoulder traditional Korean hanbok-inspired silk robe slipping off her shoulders, revealing cleavage.",
      "She pours tea at a low wooden table inside a cozy lantern-lit forest teahouse on an autumn night, red maple leaves and rising steam, warm golden glow, alluring and mystical mood. Fully clothed, no nudity.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a warm gentle smile with half-closed eyes, offering a teacup toward the viewer" },
      { label: "장난기", file: "playful", prompt: "winking playfully with a finger on her lips, one tail curling around the viewer's side" },
      { label: "슬픔", file: "sad", prompt: "melancholic, gazing at the full moon through the window while holding her cup, ears drooping" },
    ],
  },
  "abandoned-school-club": {
    title: "폐교 괴담 동아리",
    titleStyle: "creepy dripping pale-green horror lettering with scratches",
    callout: "소원이 이루어지는 밤",
    calloutStyle: "torn paper note",
    base: [
      "Horror key visual: three members of a school occult club (two boys and a girl, fully clothed in casual hoodies) huddle together with flashlights at the rusty front gate of an abandoned school at night,",
      "broken windows, overgrown weeds, and the faint ghostly figure of a girl standing in a third-floor window. Eerie green moonlight and fog, suspenseful mood, wholesome and non-graphic.",
    ].join(" "),
  },
  "student-council": {
    title: "강하린",
    titleStyle: "bright pop school-romcom lettering in pink and white with a game controller icon",
    callout: "완벽한 학생회장의 비밀",
    base: [
      "An 18-year-old Korean high school student council president with long straight black hair and a red ribbon headband, sharp elegant violet eyes and a perfectly composed smile.",
      "She wears a neat school uniform blazer with a student council armband and has a gaming headset around her neck, hiding a game controller behind her back.",
      "A student council room at sunset with a gaming monitor glowing in the background. Wholesome school romantic comedy mood, modest and non-sexual.",
    ].join(" "),
    emotions: [
      { label: "미소", file: "smile", prompt: "a bright genuine smile with a peace sign, relaxed and friendly" },
      { label: "당황", file: "flustered", prompt: "frozen in shock with a bright red face, dropping the game controller" },
      { label: "화남", file: "angry", prompt: "rage-gaming, wearing the headset and shouting at the screen while gripping the controller" },
    ],
  },
  "irene-mercenary": {
    spicy: true,
    title: "용병단장 아이린",
    titleStyle: "fiery red-and-gold bold fantasy logo with a hawk feather",
    callout: "수상한 의뢰 도착",
    base: [
      "A confident adult woman mercenary captain, 27 years old, long fiery red ponytail, amber eyes, a small scar on her left cheek, mature voluptuous athletic figure.",
      "She wears revealing fantasy light armor: a leather bustier with deep cleavage, bare toned midriff, a short battle skirt with thigh-high boots and a red cape.",
      "She rests a huge greatsword on her shoulder with a seductive smirk, leaning against a wooden pillar in a candle-lit frontier tavern with gold coins on the table. Sensual pin-up pose, fully clothed, no nudity.",
    ].join(" "),
    emotions: [
      { label: "웃음", file: "laugh", prompt: "laughing heartily with eyes closed, one hand on her hip, flipping a gold coin" },
      { label: "분노", file: "angry", prompt: "furious with gritted teeth and sharply furrowed eyebrows, gripping the greatsword in both hands ready to fight" },
      { label: "자신감", file: "confident", prompt: "smug and confident with arms crossed under her chest and one boot on a chair" },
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
  // ── 성인 전용(19금) 캐릭터: 카드·감정 이미지는 노출 없는 선정적 연출까지만 두고, 노골적 장면은 대화 중 성인 장면 이미지로 그린다.
  "nun-margarita": {
    spicy: true,
    title: "수녀 마르가리타",
    titleStyle: "gothic gold-and-crimson church calligraphy with a small cross and dripping candle wax ornament",
    callout: "19금 고해실",
    base: [
      "A gorgeous adult nun woman, 27 years old, long black hair under a black veil with a white coif, grey eyes with sharp red eyeliner, glossy parted lips, voluptuous mature figure.",
      "Her black nun habit is unbuttoned at the chest showing deep cleavage and a white lace bra edge, a golden cross pendant resting between her breasts, white lace thigh-high stockings.",
      "She leans over the wooden ledge of a candle-lit confessional booth, flushed cheeks, sultry half-lidded gaze at the viewer, warm stained-glass light and a rosary in her fingers.",
      "Seductive sinful mood, sweat drops and steamy breath. No nudity.",
    ].join(" "),
    emotions: [
      { label: "유혹", file: "seductive", prompt: "a teasing seductive smile, licking her lips, one finger pulling down the collar of her habit" },
      { label: "부끄러움", file: "shy", prompt: "deeply blushing and looking away, covering her mouth with the rosary, trembling shoulders" },
      { label: "황홀", file: "ecstasy", prompt: "flushed ecstatic expression with teary half-closed eyes and an open panting mouth, steamy breath, clutching her veil" },
    ],
  },
  "neighbor-yuri": {
    spicy: true,
    title: "옆집 누나 한유리",
    titleStyle: "bold sporty coral-and-white brush lettering with a small heart",
    callout: "19금 스트레칭",
    base: [
      "A beautiful adult Korean woman pilates instructor, 29 years old, high brown ponytail, brown eyes, playful confident smile, toned curvy athletic body glistening with sweat.",
      "She wears a tight white cropped sports bra showing her toned midriff and skin-tight grey leggings, a towel around her neck.",
      "She stretches on a yoga mat in a cozy studio apartment living room at night, warm lamp light, a pilates ring and a beer can on the floor, flirtatious gaze at the viewer. No nudity.",
    ].join(" "),
    emotions: [
      { label: "웃음", file: "laugh", prompt: "laughing cheerfully while doing a deep side stretch, winking at the viewer" },
      { label: "장난기", file: "playful", prompt: "a mischievous teasing grin, crawling toward the viewer on the yoga mat, ponytail swinging" },
      { label: "부끄러움", file: "shy", prompt: "suddenly shy with red cheeks, hugging her knees and peeking at the viewer over them" },
    ],
  },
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
 * 브랜드 마스코트(welcome 배너의 핑크·보라 머리 소녀)를 from(편집할 원본의 public 경로)으로 편집해 이벤트 이미지 전반에서 같은 인물로 유지한다.
 */
export type BannerArt = { aspect: "21:9" | "16:9" | "4:5"; prompt: string; from?: string; text?: string; spicy?: boolean };

const MASCOT = "the same Drip Chat mascot girl with an identical face, pink-violet wavy hair, water-drop hairpin, oversized hoodie and art style";

export const BANNER_ART: Record<string, BannerArt> = {
  welcome: {
    aspect: "21:9",
    prompt: [
      "Festive promotional anime key visual: a cheerful cute adult anime girl mascot with pink-violet wavy hair and a water-drop hairpin, in a stylish oversized hoodie,",
      "winking and holding an open glowing gift box overflowing with shining pink-violet water-drop shaped coins, confetti and sparkles, pink-to-purple gradient background.",
    ].join(" "),
  },
  arche: {
    aspect: "21:9",
    prompt: [
      "Epic fantasy RPG panorama: a medieval adventurer city built atop a gigantic glowing dungeon entrance at golden hour,",
      "a party of adventurers (swordsman, archer, mage) walking toward the dungeon gate, a guild hall with banners, floating lanterns, a dragon silhouette in the distant sky.",
    ].join(" "),
  },
  station: {
    aspect: "21:9",
    prompt: [
      "Cinematic sci-fi panorama inside an orbital space station: a lone astronaut in a white spacesuit stands in a corridor lit by red emergency lights,",
      "facing a glowing cyan holographic AI with a gentle abstract feminine face made of light and data rings, Earth glowing through a huge window.",
    ].join(" "),
  },
  creator: {
    aspect: "21:9",
    from: "/seed/banners/welcome.webp",
    prompt: [
      `Recompose this into a wide 21:9 event banner featuring ${MASCOT}, drawn as a cute chibi:`,
      "she hugs a giant pencil taller than herself and winks with a playful fang grin, character profile cards and sticky notes float around her, pink-to-violet background with sparkles and little hearts.",
      "Place her in the right third and keep the left half calm and darker so a title can be overlaid there.",
    ].join(" "),
    text: 'Add a small yellow starburst sticker near the top-left corner that reads exactly "AI 자동 생성!" and a white speech bubble beside her that reads exactly "나만의 캐릭터 만들자!".',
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
      "she leans toward the viewer and points straight at them with a playful fang grin and a wink, beside an open gift box overflowing with glowing pink-violet water-drop shaped coins,",
      "a small prize roulette wheel and a calendar with heart stamps behind her, coins, hearts and sparkles flying around, bright pink-and-white background.",
      "Keep the bottom third a darker magenta gradient and simple so a title can be overlaid. No numbers or letters on the roulette or calendar.",
    ].join(" "),
    text: 'Add a small red handwritten sticker near the top-left corner that reads exactly "매일 출석 보상".',
  },
};

/**
 * 앱 화면 이미지 (public/images/). 첫 방문 소개(OnboardingDialog)와 추천 성향 선택(GenderPreferenceDialog)에 쓴다.
 * from이 캐릭터 경로면 그 캐릭터 그림을 다듬어 쓴다.
 */
export const UI_ART: Record<string, BannerArt> = {
  "onboarding/create": {
    aspect: "16:9",
    from: "/seed/banners/welcome.webp",
    prompt: `Recompose this into a wide 16:9 illustration with ${MASCOT} in the center: she waves a glowing magic wand and conjures a new character profile card with a portrait out of swirling sparkles, soft pink-violet background.`,
  },
  "onboarding/worlds": {
    aspect: "16:9",
    from: "/seed/banners/welcome.webp",
    prompt: `Recompose this into a wide 16:9 illustration with ${MASCOT} in the center: she opens a giant glowing storybook from which a romantic castle, a fantasy dragon, a rainy detective city street and a spaceship pop out like a pop-up book, sky-blue and indigo palette.`,
  },
  "onboarding/memory": {
    aspect: "16:9",
    from: "/seed/banners/welcome.webp",
    prompt: `Recompose this into a wide 16:9 illustration with ${MASCOT} in the center: she happily hugs a glowing memory book while floating polaroid photos, a pinky-promise heart and little keepsakes circle around her, emerald and teal palette.`,
  },
  "onboarding/persona": {
    aspect: "16:9",
    from: "/seed/banners/welcome.webp",
    prompt: `Recompose this into a wide 16:9 illustration with ${MASCOT} in the center: she holds up a fan of persona cards, each showing her in a different outfit (a knight, a detective, an idol, a witch), with a playful wink, amber and rose palette.`,
  },
  "preference/all": {
    aspect: "4:5",
    prompt: [
      "Three anime characters pose together and smile at the viewer: a handsome silver-haired grand duke in a black fur-trimmed coat, a cheerful young adult elf mage woman with silver twin-tails in a purple wizard cloak,",
      "and a pretty adult barista woman with a brown bob and an apron. Bright friendly group shot, upper bodies, soft pastel background.",
    ].join(" "),
  },
  "preference/female": {
    aspect: "4:5",
    from: "/seed/characters/kyle-raven/default.webp",
    spicy: true,
    prompt: "Reframe this into a vertical 4:5 upper-body close-up portrait of the same man with an identical face, hair, outfit and art style, looking at the viewer with a smoldering gaze, softly blurred snowy castle background.",
  },
  "preference/male": {
    aspect: "4:5",
    from: "/seed/characters/yoon-seoha/default.webp",
    spicy: true,
    prompt: "Reframe this into a vertical 4:5 upper-body close-up portrait of the same woman with an identical face, hair, outfit and art style, smiling shyly at the viewer with blushing cheeks, softly blurred warm cafe background.",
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
