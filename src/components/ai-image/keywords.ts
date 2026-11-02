/*
 * 일반 생성 추천 키워드 (자체 작성). 고른 한국어 키워드를 그대로 보내고, 그릴 때 서버가 이미지 모델용 영어로 옮긴다.
 * 영어 표현(value)은 옮김 결과를 맞춰 볼 때 참고로 남겨 둔다.
 */

export type ImageKeyword = { label: string; value: string };

export type KeywordGroup = { id: string; label: string; items: ImageKeyword[] };

const k = (label: string, value: string): ImageKeyword => ({ label, value });

export const KEYWORD_GROUPS: KeywordGroup[] = [
  {
    id: "expression",
    label: "표정",
    items: [
      k("환한 미소", "bright smile"),
      k("수줍은 미소", "shy smile"),
      k("장난스러운 윙크", "playful wink"),
      k("살짝 붉어진 볼", "light blush"),
      k("무표정", "expressionless face"),
      k("눈물 맺힌 눈", "teary eyes"),
      k("놀란 표정", "surprised expression"),
      k("뾰로통한 얼굴", "pouting"),
      k("자신만만한 미소", "confident smirk"),
      k("졸린 눈", "sleepy eyes"),
      k("화난 표정", "angry glare"),
      k("다정한 눈빛", "gentle gaze"),
      k("크게 웃는 얼굴", "laughing out loud"),
      k("생각에 잠긴 표정", "thoughtful expression"),
      k("당황한 표정", "flustered expression"),
    ],
  },
  {
    id: "pose",
    label: "포즈",
    items: [
      k("정면 응시", "looking at viewer"),
      k("뒤돌아보기", "looking back over shoulder"),
      k("턱 괴기", "chin resting on hand"),
      k("팔짱 끼기", "arms crossed"),
      k("손 흔들기", "waving hand"),
      k("앉아 있는", "sitting"),
      k("벽에 기대기", "leaning against a wall"),
      k("걷는 중", "walking"),
      k("손 내밀기", "reaching out a hand"),
      k("머리 넘기기", "brushing hair back"),
      k("상반신", "upper body shot"),
      k("전신", "full body shot"),
      k("클로즈업", "close-up portrait"),
      k("하이 앵글", "high angle shot"),
      k("로우 앵글", "low angle shot"),
    ],
  },
  {
    id: "outfit",
    label: "의상",
    items: [
      k("캐주얼 후드티", "casual hoodie"),
      k("정장 수트", "tailored suit"),
      k("니트 스웨터", "knit sweater"),
      k("셔츠와 넥타이", "dress shirt and tie"),
      k("원피스", "one-piece dress"),
      k("한복", "traditional korean hanbok"),
      k("기사 갑옷", "knight armor"),
      k("마법사 로브", "wizard robe"),
      k("카페 앞치마", "cafe apron"),
      k("가죽 재킷", "leather jacket"),
      k("파티 드레스", "evening gown"),
      k("운동복", "sportswear"),
      k("잠옷", "cozy pajamas"),
      k("트렌치코트", "trench coat"),
      k("안경", "wearing glasses"),
    ],
  },
  {
    id: "background",
    label: "배경",
    items: [
      k("햇살 드는 카페", "sunlit cafe interior"),
      k("비 오는 거리", "rainy city street"),
      k("밤의 네온사인", "neon lights at night"),
      k("벚꽃길", "cherry blossom road"),
      k("바닷가 노을", "beach at sunset"),
      k("도서관", "quiet library"),
      k("교실", "classroom"),
      k("옥상", "rooftop"),
      k("궁전 홀", "grand palace hall"),
      k("숲속", "deep forest"),
      k("눈 내리는 마을", "snowy village"),
      k("사무실", "modern office"),
      k("침실", "cozy bedroom"),
      k("우주 정거장", "space station"),
      k("단색 배경", "simple plain background"),
    ],
  },
  {
    id: "mood",
    label: "분위기",
    items: [
      k("따뜻한 조명", "warm lighting"),
      k("몽환적인", "dreamy atmosphere"),
      k("시네마틱", "cinematic lighting"),
      k("역광", "backlit"),
      k("파스텔 톤", "pastel colors"),
      k("고채도", "vivid colors"),
      k("흑백", "monochrome"),
      k("빈티지 필름", "vintage film grain"),
      k("부드러운 빛", "soft light"),
      k("극적인 그림자", "dramatic shadows"),
      k("반짝이는 효과", "sparkles"),
      k("황금빛 시간", "golden hour"),
      k("차가운 색감", "cool color palette"),
      k("아늑한", "cozy mood"),
      k("고급스러운", "luxurious"),
    ],
  },
];

/** 그룹에서 n개를 무작위로 뽑는다 ("새로 받기") */
/** 추천 키워드 맨 앞에 늘 두는 키워드 (투킷 일반 생성과 같다) */
const BASE_KEYWORDS = ["남자", "여자"];

/** 일반 생성 추천 키워드: 기본 키워드 뒤에 모든 묶음에서 섞어 고른다 (seed가 같으면 같은 결과, 이미 고른 키워드는 뺀다). */
export function recommendKeywords(n: number, seed: number, exclude: string[]) {
  const items = [...BASE_KEYWORDS, ...KEYWORD_GROUPS.flatMap((g) => g.items.map((i) => i.label))].filter((k) => !exclude.includes(k));
  const base = items.filter((k) => BASE_KEYWORDS.includes(k));
  const rest = items.filter((k) => !BASE_KEYWORDS.includes(k));
  let s = Math.floor(seed * 2 ** 31) || 1;
  for (let i = rest.length - 1; i > 0; i--) {
    s = (s * 48271) % 2147483647;
    const j = s % (i + 1);
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [...base, ...rest].slice(0, n);
}
