import { STATUS_WINDOW_LIMITS } from "@/lib/status-window";
import type { IdeaDraft } from "@/lib/ai/transfer";
import type { CharacterDraft, DraftChatSettings, DraftScenario } from "@/lib/validation/character";

const character = {
  name: "이서안",
  description: "첫눈이 내리면 딱 하루 문을 여는 사진관. 잃어버린 필름을 찾으러 간 그곳에서, 오래전 연락이 끊긴 {{char}}과 마주쳤다.",
  systemPrompt: "{{char}}은 29세 사진관 주인이다. 오랜 친구인 {{user}}에게 무심한 반말을 쓰지만 작은 버릇까지 기억한다. 필름에 두 사람이 함께한 마지막 겨울이 담겼다는 사실은 사진을 인화할 때까지 숨긴다.",
  situation: "사진관 문을 열자 작은 종이 울렸다. 암실에서 나온 {{char}}이 {{user}}의 코트에 내려앉은 눈을 털어 준다.",
  firstMessage: '"늦었네. 필름은 아직 가지고 있어?"',
};

const game = {
  name: "새벽 4시의 종착역",
  description: "막차가 지도에 없는 역에 멈췄다. 해가 뜨기 전에 사라진 기관사를 찾아 열차를 출발시키자.",
  systemPrompt: "안개가 짙어지는 지하철역에서 {{user}}가 기관사를 찾는 탐색극이다. 역무원은 거짓말을 못 하지만 질문은 한 번만 받는다. 선로와 분실물 보관소에 단서를 나누고, 위험한 선택을 하기 전에 반드시 징후를 보여 준다. 행동은 {{user}}가 결정한다.",
  situation: "객실에 불이 꺼지자 안내 방송이 끊겼다. 열려 있는 문 너머로 역무원이 손짓한다. 반대편 선로에서는 금속을 긁는 소리가 들린다.",
  firstMessage: '@역무원@ "제가 답해 드릴 수 있는 건 딱 하나예요. 뭘 묻겠어요?"',
};

export function simpleExample(isGame: boolean) {
  return isGame ? game : character;
}

/** 채팅 테스트에서 선택한 장면만 수정한다. 순서를 옮기거나 생성 중 지운 장면은 ID로 구분한다. */
export function patchOpening(draft: CharacterDraft, id: string, change: Partial<Pick<DraftScenario, "title" | "situation" | "firstMessage">>) {
  return { scenarios: draft.scenarios.map(s => s.id === id ? { ...s, ...change } : s) };
}

/** 일반 글의 빈 칸 다섯 개만 한 번에 채운다. 한 글자라도 수정하면 예시 지우기도 숨긴다. */
export function exampleAction(draft: CharacterDraft, isGame: boolean) {
  if (draft.scenarios.length !== 1 || draft.introFormat !== "plain") return null;
  const scene = draft.scenarios[0];
  const example = simpleExample(isGame);
  const empty = !draft.name && !draft.description && !draft.systemPrompt && !scene.situation && !scene.firstMessage;
  const unchanged = draft.name === example.name && draft.description === example.description &&
    draft.systemPrompt === example.systemPrompt && scene.situation === example.situation && scene.firstMessage === example.firstMessage;
  if (!empty && !unchanged) return null;
  return {
    empty,
    label: empty ? "예시로 시작" : "예시 지우기",
    patch: {
      name: empty ? example.name : "",
      description: empty ? example.description : "",
      systemPrompt: empty ? example.systemPrompt : "",
      ...patchOpening(draft, scene.id, {
        situation: empty ? example.situation : "",
        firstMessage: empty ? example.firstMessage : "",
      }),
    },
  };
}

/** 응답을 기다리는 동안 다른 작업이 채운 칸이나 사용자가 만든 게임 수치를 바꾸지 않는다. */
export function ideaChanges(draft: CharacterDraft, data: IdeaDraft, kind: "game" | "character"): Partial<CharacterDraft> {
  const game = draft.chatSettings.game;
  if (Boolean(game) !== (kind === "game") || draft.introFormat !== "plain" || draft.scenarios.length !== 1) return {};
  const scene = draft.scenarios[0];
  return {
    name: draft.name || data.name,
    description: draft.description || data.publicDescription,
    systemPrompt: draft.systemPrompt || data.systemPrompt,
    ...patchOpening(draft, scene.id, { situation: scene.situation || data.situation, firstMessage: scene.firstMessage || data.firstMessage }),
    ...(game && { chatSettings: { ...draft.chatSettings, game: {
      ...game, goal: game.goal || data.goal || "", rules: game.rules || data.rules || "",
    } } }),
  };
}

const AFFINITY_RANGE = "0~100 정수.";
export const CONDITION_MAX = STATUS_WINDOW_LIMITS.hint - AFFINITY_RANGE.length - 1;
const mood = { id: "mood", label: "감정", initial: "평온", hint: "{{char}}의 현재 감정을 한 단어로 표현한다." };

type Affinity = { enabled: boolean; initial: number; condition: string };

/** 직접 꾸민 상태창은 간편 모드에서 교체하거나 끄지 않는다. */
export function readAffinity(settings: DraftChatSettings): Affinity | null {
  if (settings.game) return null;
  const status = settings.statusWindow;
  if (!status) return { enabled: false, initial: 30, condition: "신뢰가 쌓이면 조금 오르고 실망하면 조금 내려간다." };
  const [score, emotion] = status.fields;
  if (status.title || status.template || status.buttons?.length || status.fields.length !== 2 ||
    score.id !== "affinity" || score.label !== "호감도" || score.source || (score.hint !== AFFINITY_RANGE && !score.hint?.startsWith(AFFINITY_RANGE + " ")) ||
    !score.initial || !/^(?:0|[1-9]\d?|100)$/.test(score.initial) || emotion.source || emotion.id !== mood.id ||
    emotion.label !== mood.label || emotion.hint !== mood.hint || emotion.initial !== mood.initial) return null;
  return { enabled: status.enabled, initial: Number(score.initial), condition: score.hint.slice(AFFINITY_RANGE.length).replace(/^ /, "") };
}

export function patchAffinity(settings: DraftChatSettings, change: Partial<Affinity>): DraftChatSettings {
  const current = readAffinity(settings);
  if (!current) return settings;
  const { enabled, initial, condition } = { ...current, ...change };
  if (!Number.isInteger(initial) || initial < 0 || initial > 100 || condition.length > CONDITION_MAX) return settings;
  const hint = condition ? AFFINITY_RANGE + " " + condition : AFFINITY_RANGE;
  // 끄더라도 작성한 조건과 시작 값을 보존해 두고, 다시 켤 때 복원한다.
  return { ...settings, statusWindow: {
    enabled, fields: [{ id: "affinity", label: "호감도", initial: String(initial), hint }, { ...mood }],
  } };
}
