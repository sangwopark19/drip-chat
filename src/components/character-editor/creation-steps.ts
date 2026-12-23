import type { CreationType } from "@/lib/creation";
import type { EditorTab } from "@/lib/validation/character";

export type GuideStep = {
  section: string;
  title: string;
  text: string;
  tab: EditorTab;
  simple?: boolean;
  target?: string;
  appNote?: "local" | "save";
};

const transfer: GuideStep[] = [
  { section: "원문", title: "내 작품의 설정 준비하기", tab: "profile", target: "transfer-source",
    text: "직접 만들었거나 옮길 허락을 받은 작품의 설정을 붙여 넣으세요. 파일로 가지고 있다면 TXT, MD, JSON 중 하나를 고르세요. 작품 주소만으로는 가져올 수 없어요." },
  { section: "원문", title: "이름과 대화 상대 구분하기", tab: "profile", target: "transfer-names",
    text: "원문에 이름, 작품 소개, 설정, 첫 상황, 첫 대사 같은 제목을 붙이면 더 잘 나눌 수 있어요. {{user}}는 독자, {{char}}는 작품의 이름으로 바뀌어요." },
  { section: "변환", title: "원문을 어떻게 나눌까요?", appNote: "local", tab: "profile", target: "transfer-convert",
    text: "변환 미리보기는 이 기기에서 처리해요. 항목 구분이 없는 글은 비공개 설정으로 들어가요. AI 정리를 선택하면 확인 후 원문을 AI에 보내요. 요약 과정에서 내용이 달라질 수 있어요." },
  { section: "변환", title: "추천을 보고 직접 고르기", tab: "profile", target: "transfer-convert",
    text: "인물의 감정과 관계를 그리려면 캐릭터챗을, 수치나 소지품을 관리하려면 채팅 게임을 고르세요. 추천과 다르게 선택할 수 있어요." },
  { section: "적용", title: "공개해도 되는 문장만 골라요", tab: "profile", target: "transfer-apply",
    text: "작품 소개와 첫 장면은 독자가 읽어요. 반전이나 비밀은 비공개 설정에만 두세요. 원본은 따로 보관하고, 가져올 항목에 체크해 적용하세요." },
  { section: "적용", title: "이식한 초안을 저장해요", appNote: "save", tab: "profile", target: "transfer-apply",
    text: "적용한 뒤 편집기에서 이미지를 넣고 추가 장면과 등장인물을 확인하세요. 임시 저장해야 나중에 이어 쓸 수 있어요. 이용 대상과 공개 범위는 등록 단계에서 확인하세요." },
];

export function creationSteps(kind: CreationType): GuideStep[] {
  if (kind === "transfer") return transfer;
  const game = kind === "game";
  const setup = game ? "게임 규칙" : "인물 설정";
  const steps: GuideStep[] = [
    { section: "기본", title: game ? "독자가 이루고 싶은 목표부터" : "둘이 만나는 이유부터", tab: "profile", simple: true,
      text: game ? "플레이어가 첫 장면에서 할 일을 한 문장으로 정해 보세요. 예를 들어 막차가 떠나기 전에 사라진 기관사를 찾아야 해요." : "두 사람의 관계와 오늘 만난 이유를 정해 보세요. 막막할 땐 빈 초안에서 ‘예시로 시작’을 눌러 완성된 첫 장면을 읽어 보세요." },
    { section: "기본", title: "한 줄로 초안 만들기", tab: "profile", simple: true,
      text: "빈 작품에서 ‘AI 초안’을 누르고 장르와 첫 장면을 짧게 적어 보세요. 공개 소개와 비공개 설정이 잘 나뉘었는지 읽은 뒤 빈칸에 적용하세요. 예시로 시작한 경우 예시를 지우면 다시 쓸 수 있어요." },
    { section: "기본", title: "독자가 보는 이름과 소개", tab: "profile", simple: true, target: "character-name",
      text: "이름과 작품 소개는 목록과 상세 화면에 보여요. 소개에는 독자가 들어갈 상황을 적고 반전은 남겨 두세요. AI가 꼭 알아야 하는 내용은 비공개 설정에 적어요." },
    { section: "기본", title: "첫인상을 정하는 대표 이미지", tab: "profile", simple: true, target: "character-main-image",
      text: "사용할 권리가 있는 이미지를 올려 주세요. 대표 이미지는 채팅 테스트와 등록에 필요해요. 상세 모드의 프로필에서 목록용 썸네일과 한 줄 소개도 따로 정할 수 있어요." },
    { section: setup, title: game ? "세계관과 등장인물" : "말투와 비밀을 AI에 알려 주세요", tab: "profile", simple: true, target: "character-prompt",
      text: game ? "세계의 배경과 인물별 역할, 알려지지 않은 진실을 적어요. 플레이어가 직접 결정할 행동은 비워 두세요." : "‘낯을 가린다’에 더해 ‘긴장하면 존댓말을 쓴다’처럼 행동을 적으세요. {{user}}는 독자, {{char}}는 캐릭터 이름으로 바뀌어요. 이 칸의 원문은 공개 소개에 나오지 않아요." },
  ];
  if (game) steps.push(
    { section: setup, title: "목표와 판정 기준", tab: "details", target: "game-goal",
      text: "무엇을 하면 끝나는지, 실패하면 어떤 일이 생기는지 적어요. 진행 규칙에 위험한 행동의 대가와 보상 기준을 정하면 AI가 장면을 진행할 때 참고해요." },
    { section: setup, title: "능력치와 레벨", tab: "details", target: "game-stats",
      text: "체력 같은 능력치에 시작 값과 최댓값을 정하세요. 누적 경험치가 설정한 기준을 넘을 때마다 레벨이 올라요. 항목 이름과 현재 수치는 독자의 게임 현황에 보여요." },
    { section: setup, title: "아이템과 상점", tab: "details", target: "game-items",
      text: "회복약을 몇 개 들고 시작할지, 썼을 때 어떤 효과가 있는지 적어 보세요. 상점을 쓰려면 화폐와 초기 잔액, 아이템 가격도 정하세요. 게임 안에서만 쓰는 화폐예요." },
    { section: setup, title: "적과 퀘스트", tab: "details", target: "game-events",
      text: "적이 나타나는 조건과 특징, 퀘스트 완료 조건과 보상을 정해요. 테스트에서 아이템을 쓰거나 퀘스트를 끝냈을 때 AI가 의도대로 수치를 바꾸는지 확인하세요." },
  );
  else steps.push(
    { section: setup, title: "호감도에 따른 반응", tab: "profile", simple: true, target: "simple-affinity",
      text: "호감도와 감정을 보여 주려면 표시를 켜고 시작 값과 변화 조건을 정하세요. 직접 꾸민 상태창이 있다면 상세 모드의 캐릭터 설정에서 수정할 수 있어요." },
  );
  steps.push(
    { section: "장면", title: "첫 상황과 첫 대사", tab: "profile", simple: true, target: "scenario-situation",
      text: "장소와 사건은 첫 상황에, 독자가 답할 만한 말은 첫 대사에 적으세요. 두 칸은 독자가 읽고 AI도 참고해요. 시작 설정을 더 만들면 독자가 첫 장면을 고를 수 있어요." },
    { section: "장면", title: "독자가 고를 첫 행동", tab: "start", target: "scenario-first-message",
      text: "상세 모드의 시작 상황에서 추천 답변을 적어 두면 독자가 첫 마디를 고를 수 있어요. 질문하기, 물건 살피기처럼 서로 다른 선택을 넣어 보세요." },
    { section: "장면", title: "한 장면에 여러 인물 배치하기", tab: "cast", target: "transfer-cast",
      text: "상세 모드에서 인물마다 이름과 역할을 정하고 말투와 관계를 따로 적어요. 시작 상황에서 등장인물과 첫 대사를 할 사람을 고르세요." },
    { section: "장면", title: "장면에 어울리는 그림", tab: "asset", target: "transfer-asset",
      text: "감정이나 상황별 그림을 추가하고 구분할 이름을 붙이세요. 공개 미리보기에서 독자가 볼 수 있는 그림을 확인하세요." },
    { section: "장면", title: "특정 단어에 연결할 설정", tab: "keyword", target: "transfer-lorebook",
      text: "로어북의 키워드에 장소나 사건 이름을 넣고 본문에 AI가 참고할 설정을 적어요. 예를 들어 ‘분실물 보관소’가 나올 때만 사물함의 비밀을 알려 줄 수 있어요." },
    { section: "등록", title: "공개 화면과 대화 확인하기", tab: "start",
      text: "공개 미리보기로 소개를 확인하고 채팅 테스트에서 독자처럼 대화해 보세요. 시작 상황을 여러 개 썼다면 하나씩 골라 첫 대사를 확인하세요." },
    { section: "등록", title: "단축어로 자주 쓰는 동작 만들기", tab: "other", target: "transfer-command",
      text: "독자가 직접 실행할 단축어는 이름과 설명을 정하고 AI가 수행할 행동을 적어요. 예를 들어 /일기는 지금까지 있었던 사건을 인물의 시점으로 정리해요." },
    { section: "등록", title: "임시 저장과 등록", tab: "other", target: "character-visibility",
      text: "나중에 이어 쓰려면 임시 저장을 누르세요. 등록할 때는 공개 범위, 이용 대상, 카테고리, 태그와 권장 모델을 확인하세요. 비공개로 등록하면 혼자 대화할 수 있어요." },
  );
  return steps;
}
