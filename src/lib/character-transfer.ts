import {
  CHARACTER_AI_SUMMARY_MAX, CHARACTER_DESCRIPTION_MAX, CHARACTER_NAME_MAX, CHARACTER_PROMPT_MAX,
  CHARACTER_TAGLINE_MAX, CHARACTER_TAGS_MAX, KEYWORD_BOOKS_MAX, SCENARIOS_MAX,
} from "@/lib/config";
import { cropSources } from "@/lib/character-files";
import { introLimit, storedIntroduction } from "@/lib/intro-design";
import { openingSplit, suggestedBoundary } from "@/lib/opening-input";
import { fixPlaceholderSlips } from "@/lib/placeholder-slips";
import {
  checkDraft, DEFAULT_SCENARIO_TITLE, DRAFT_LIMITS, emptyScenario, importedLorebookSchema, isEmptyScenario, newDraftId,
  normalizeTag, type CharacterDraft, type DraftScenario, type ImportedLorebook,
} from "@/lib/validation/character";
import { emptyGame, gameSchema, type GameConfig } from "@/lib/validation/game";

/** 기본 변환은 이 기기에서 처리한다. URL·소유권·공개/성인 여부·모델·ID 등은 절대 초안으로 복사하지 않는다. */
export const TRANSFER_MAX_BYTES = 1024 * 1024;

const fields = {
  name: ["캐릭터 이름", CHARACTER_NAME_MAX],
  tagline: ["한 줄 소개", CHARACTER_TAGLINE_MAX],
  description: ["작품 소개", CHARACTER_DESCRIPTION_MAX],
  aiSummary: ["AI용 인물 요약", CHARACTER_AI_SUMMARY_MAX],
  systemPrompt: ["상세 프롬프트", CHARACTER_PROMPT_MAX],
  situation: ["첫 상황", DRAFT_LIMITS.situation],
  firstMessage: ["첫 대사", DRAFT_LIMITS.firstMessage],
  playGuide: ["플레이 가이드", DRAFT_LIMITS.playGuide],
} as const;

type Field = keyof typeof fields;
type Scene = Pick<DraftScenario, "title" | "situation" | "firstMessage" | "playGuide" | "replySuggestions" | "date" | "location">;
type Source = Partial<Record<Field, string>> & {
  format: string;
  markedAdult?: boolean;
  tags?: string[];
  books?: unknown[];
  scenes?: unknown[];
  assetUrls?: string[];
  game?: unknown;
  warnings: string[];
};

type RowData =
  | { key: Field }
  | { key: "tags"; tags: string[] }
  | { key: "scene"; scene: Scene }
  | { key: "game"; game: GameConfig }
  | { key: "book"; book?: ImportedLorebook };

export type TransferRow = RowData & {
  label: string;
  text: string;
  private?: boolean;
  previous?: string;
  notice?: string;
  manual?: boolean;
  error?: string;
};

export type TransferMode = "character" | "game";

/** AI가 공개 항목에 원문의 비밀을 옮길 수 있으므로 이 경우 제작자가 직접 선택하게 한다. */
export function initialTransferChoices(rows: TransferRow[], ai: boolean, slots = SCENARIOS_MAX) {
  return rows.map(row => {
    if (row.error || row.previous || row.manual || (ai && !row.private)) return false;
    if (row.key !== "scene") return true;
    return slots-- > 0;
  });
}

function recommendTransfer(rows: TransferRow[]): { mode: TransferMode; reason: string } {
  if (rows.some(row => row.key === "game")) {
    return { mode: "game", reason: "게임 규칙과 수치 설정이 있어요. 채팅 게임에서만 이 항목을 옮길 수 있어요." };
  }
  const text = rows.map(row => row.text).join("\n");
  const matches = text.match(/게임\s*(?:목표|규칙)|(?:승리|실패|패배|엔딩)\s*조건|인벤토리|스탯|퀘스트|아이템|레벨\s*업|경험치|턴제|체력\s*[:：]|\b(?:hp|mp|exp|xp)\b/gi);
  if (matches) {
    const words = [...new Set(matches.map(m => m.trim()))].slice(0, 3);
    return { mode: "game", reason: words.join(" · ") + " 같은 표현이 있어요. 수치와 소지품을 관리할 수 있어요." };
  }
  return { mode: "character", reason: "게임 규칙을 나타내는 단어가 없어 대화와 관계 중심의 캐릭터챗을 추천해요." };
}

const labels = new Map<string, Field | "tags">([
  ["이름", "name"], ["게임제목", "name"], ["캐릭터이름", "name"], ["캐릭터명", "name"], ["name", "name"],
  ["한줄소개", "tagline"], ["작품소개", "description"], ["공개소개", "description"], ["소개", "description"],
  ["ai용인물요약", "aiSummary"], ["설정", "systemPrompt"], ["캐릭터설정", "systemPrompt"],
  ["프롬프트", "systemPrompt"], ["상세프롬프트", "systemPrompt"], ["시스템프롬프트", "systemPrompt"],
  ["비공개", "systemPrompt"], ["비공개설정", "systemPrompt"], ["비밀설정", "systemPrompt"], ["숨겨진설정", "systemPrompt"],
  ["첫상황", "situation"], ["시작상황", "situation"], ["도입부", "situation"],
  ["첫대사", "firstMessage"], ["첫메시지", "firstMessage"], ["시작메시지", "firstMessage"], ["플레이가이드", "playGuide"],
  ["태그", "tags"], ["해시태그", "tags"],
]);

/** 마크다운 강조 안팎에 붙인 콜론과 제목만 있는 줄 모두 처리한다. 본문은 직접 고치지 않는다. */
function textHeading(line: string) {
  const body = line.trim().replace(/^[-+*]\s+/, "");
  const depth = /^(#{1,6})\s+/.exec(body)?.[1].length ?? 0;
  const title = depth ? body.slice(depth).trimStart() : body;
  const decorated = /^(?:\*\*([^*]{1,40})\*\*|__([^_]{1,40})__|\[([^\]]{1,40})\])\s*[:：]?\s*/.exec(title);
  const colon = !decorated && /^([^:：]{1,40})[:：]\s*/.exec(title);
  const raw = decorated?.[1] ?? decorated?.[2] ?? decorated?.[3] ?? (colon ? colon[1] : title);
  const label = raw.length <= 40 ? raw.replace(/[\s:：]/g, "").toLowerCase() : "";
  if (/^(user|char|유저|사용자|이용자)$/.test(label)) return null;
  const prefix = decorated || colon;
  const hidden = /^(?:비공개|비밀|숨김|숨겨진|시스템|상세|ai전용)(?:설정|정보|프롬프트)?$/.test(label);
  if (!prefix && !depth && !hidden) return null;
  const key = labels.get(label);
  // 의미를 알 수 없는 제목은 그 줄부터 비공개 설정으로 보존한다.
  return {
    key: key ?? "systemPrompt" as const, value: !key ? line : prefix ? title.slice(prefix[0].length) : "",
    depth, hidden, label,
  };
}

/** 이름·태그는 한 줄만. 분류할 수 없는 소제목과 일반 원문은 공개 소개 대신 비공개 설정으로 보낸다. */
function readText(text: string): Source {
  const parts: Partial<Record<Field | "tags", string[]>> = {};
  let field: Field | "tags" = "systemPrompt";
  let headed = false;
  let privateDepth: number | undefined;
  for (const line of text.split("\n")) {
    const heading = textHeading(line);
    if (heading) {
      // 비공개 묶음 안의 이름·소개·태그는 작품 정보가 아닌 인물 설정일 수 있다.
      // 하위 제목·목록은 원문 그대로 지키고, 동급 제목이나 명확한 공개 항목에서만 전환한다.
      if (privateDepth !== undefined) {
        const nested = /^(?:\s|[-+*]\s)/.test(line) || (privateDepth > 0 && heading.depth > privateDepth);
        const sibling = privateDepth > 0 && heading.depth > 0 && heading.depth <= privateDepth;
        const publicField = /^(?:공개|공개소개|작품소개)$/.test(heading.label)
          || heading.key === "situation" || heading.key === "firstMessage" || heading.key === "playGuide";
        if (nested || (!sibling && !publicField)) {
          (parts.systemPrompt ??= []).push(line);
          continue;
        }
        privateDepth = undefined;
      }
      if (heading.hidden) privateDepth = heading.depth;
      field = heading.key;
      headed = true;
    }
    const value = heading ? heading.value : line;
    if (heading && !value) continue;
    (parts[field] ??= []).push(value);
    if (value.trim() && (field === "name" || field === "tagline" || field === "tags")) field = "systemPrompt";
  }
  const source: Source = { format: headed ? "항목별 원문" : "일반 원문", warnings: [] };
  for (const key of Object.keys(fields) as Field[]) source[key] = parts[key]?.join("\n").trim();
  source.tags = parts.tags?.join(" ").split(/[,，#＃\s]+/).filter(Boolean);
  return source;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

const str = (value: unknown) => typeof value === "string" ? value.trim() : "";

/** 카드의 description과 scenario는 AI가 읽는 비공개 설정이다. 공개 소개로 쓸 필드는 명시적으로 구분한다. */
function readJson(json: unknown): Source {
  const root = object(json);
  const areun = root.format === "areun-character";
  const card = root.spec === "chara_card_v2" || root.spec === "chara_card_v3";
  const data = object(card ? root.data : root.character ?? root.data ?? root);
  const start = object(Array.isArray(data.scenarios) ? data.scenarios[0] : data);
  const source: Source = {
    format: card ? "캐릭터 카드" : areun ? "아른 내보내기" : "캐릭터 JSON",
    name: str(data.name) || str(data.title), tagline: str(data.tagline), aiSummary: str(data.aiSummary),
    description: str(areun ? data.description : data.publicDescription),
    systemPrompt: [
      str(data.systemPrompt), str(data.system_prompt), str(data.prompt), areun ? "" : str(data.description),
      str(data.personality), str(data.scenario), str(data.mes_example), str(data.post_history_instructions),
    ].filter(Boolean).join("\n\n"),
    situation: str(start.situation),
    firstMessage: str(start.firstMessage) || str(data.first_mes),
    playGuide: str(start.playGuide),
    warnings: [],
  };
  // 장면마다 독자에게 공개되는 글만 읽는다. 원본의 화자·인물 ID, 추천 페르소나, 파일 주소는 복사하지 않는다.
  if (Array.isArray(data.scenarios) && data.scenarios.length) source.scenes = data.scenarios;
  else if (Array.isArray(data.alternate_greetings) && data.alternate_greetings.length) {
    source.scenes = source.firstMessage ? [{ situation: source.situation, firstMessage: source.firstMessage, playGuide: source.playGuide }, ...data.alternate_greetings] : data.alternate_greetings;
  }
  if (source.scenes) {
    delete source.situation;
    delete source.firstMessage;
    delete source.playGuide;
  }
  // 원본의 그림을 옮기지 않으면 공개 화면에서 비공개 주소를 다시 가릴 단서도 사라진다.
  // 원본에 포함된 그림 주소가 글에 남아 있는지 적용 전에 검사한다.
  source.assetUrls = [
    str(data.avatar), str(data.coverImage), ...cropSources(data.imageCrops),
    ...(Array.isArray(data.images) ? data.images.map(image => str(object(image).url)) : []),
  ].filter(url => /^(?:https?:|data:image|blob:|\/)/i.test(url));
  source.game = object(data.chatSettings).game;
  if (Array.isArray(data.tags)) {
    source.tags = data.tags.map(str).filter(Boolean);
    if (source.tags.length !== data.tags.length) source.warnings.push("글자로 된 태그만 읽었어요.");
  }
  if (Array.isArray(data.keywordBooks)) source.books = data.keywordBooks;
  else {
    const entries = object(data.character_book).entries;
    if (Array.isArray(entries)) {
      source.books = entries.filter(e => object(e).enabled !== false).map(entry => {
        const { name, comment, keys, content } = object(entry);
        return { title: str(name) || str(comment) || (Array.isArray(keys) && str(keys[0])), keywords: keys, content };
      });
      source.warnings.push("로어북은 켜진 항목에서 제목과 키워드, 본문만 읽었어요. 발동 조건은 다시 확인해 주세요.");
    }
  }
  source.markedAdult = [data, root].some(record => record.isAdult === true || record.nsfw === true || record.isNsfw === true);
  if (source.markedAdult) source.warnings.push("성인 작품이에요. 등록 전에 이용 대상을 꼭 확인해 주세요.");
  if (source.description && (data.introFormat === "html" || data.introFormat === "markdown")) {
    source.warnings.push("작품 소개는 서식과 이미지를 뺀 표시용 글만 가져와요.");
    if (source.description.length <= introLimit(data.introFormat)) {
      source.description = storedIntroduction({ description: source.description, introFormat: data.introFormat, images: [] }).description;
    }
  }
  if (card || areun || Array.isArray(data.scenarios)) {
    source.warnings.push("인물 카드, 세계관, 단축어 등 목록에 없는 설정은 직접 옮겨 주세요.");
  }
  return source;
}

/** 빈 기본 장면만 채우고 편집하던 장면은 그대로 둔다. */
function vacant(scene?: DraftScenario) {
  return !!scene && (!scene.title || scene.title === DEFAULT_SCENARIO_TITLE) && !scene.firstSpeakerId && !scene.castIds?.length
    && isEmptyScenario({ ...scene, title: "" });
}

function sceneSlots(draft: CharacterDraft) {
  return SCENARIOS_MAX - draft.scenarios.length + Number(vacant(draft.scenarios[0]));
}

function sceneKey(scene: Scene) {
  return JSON.stringify([scene.situation.trim(), scene.firstMessage.trim()]);
}

function sceneRows(entries: unknown[], draft: CharacterDraft, fix: boolean, warnings: string[]): TransferRow[] {
  const seen = new Set(draft.scenarios.filter(s => !vacant(s)).map(sceneKey));
  // 1MB 안에 빈 값이 수만 개 들어 있어도 미리보기가 지나치게 커지지 않도록 제한한다.
  const maxReview = 50;
  if (entries.length > maxReview) warnings.push(`시작 장면은 앞에서 ${maxReview}개까지 검토해요. 나머지는 원본을 나눠서 확인해 주세요.`);
  const read = (v: unknown) => typeof v === "string" ? v : "";
  const correct = (value: string, max: number) => fix && value.length <= max ? fixPlaceholderSlips(value) : value;
  const limits = DRAFT_LIMITS;
  return entries.slice(0, maxReview).map((entry, i) => {
    const item = object(entry);
    let situation = read(item.situation);
    let firstMessage = typeof entry === "string" ? entry : read(item.firstMessage);
    if (!situation.trim() && firstMessage.length <= limits.situation + limits.firstMessage) {
      const split = openingSplit(firstMessage, suggestedBoundary(firstMessage));
      if (split.valid) ({ situation, firstMessage } = split);
    }
    const replies = item.replySuggestions ?? [];
    const scene: Scene = {
      title: str(item.title) || (i === 0 ? DEFAULT_SCENARIO_TITLE : `시작 장면 ${i + 1}`),
      situation: correct(situation, limits.situation),
      firstMessage: correct(firstMessage, limits.firstMessage),
      playGuide: correct(str(item.playGuide), limits.playGuide),
      date: correct(str(item.date), limits.detailShort),
      location: correct(str(item.location), limits.detailShort),
      replySuggestions: Array.isArray(replies) ? replies.slice(0, limits.replySuggestions).map(r => correct(str(r), limits.replySuggestion)) : [],
    };
    const key = sceneKey(scene);
    const error = !scene.situation.trim() && !scene.firstMessage.trim() ? "첫 상황과 첫 대사가 모두 비어 있어요."
      : !Array.isArray(replies) || replies.length > limits.replySuggestions || replies.some(r => typeof r !== "string")
        ? `추천 답변은 글로 ${limits.replySuggestions}개까지 넣을 수 있어요.`
      : scene.title.length > limits.scenarioTitle || scene.situation.length > limits.situation || scene.firstMessage.length > limits.firstMessage
        || scene.playGuide.length > limits.playGuide || (scene.date?.length ?? 0) > limits.detailShort || (scene.location?.length ?? 0) > limits.detailShort
        || scene.replySuggestions.some(r => r.length > limits.replySuggestion) ? "시작 장면의 글자 수 한도를 초과했어요. 원문을 줄여 주세요."
      : seen.has(key) ? "첫 상황과 첫 대사가 같은 장면이 있어요." : undefined;
    if (!error) seen.add(key);
    const text = [
      [scene.date, scene.location].filter(Boolean).join(" · "),
      scene.situation && "첫 상황 · " + scene.situation,
      scene.firstMessage && "첫 대사 · " + scene.firstMessage,
      scene.playGuide && "가이드 · " + scene.playGuide,
      ...scene.replySuggestions.filter(Boolean).map(r => "추천 답변 · " + r),
    ].filter(Boolean).join("\n");
    const notice = !scene.situation.trim() ? "등록 전에 첫 상황을 직접 입력해 주세요."
      : !scene.firstMessage.trim() ? "등록 전에 첫 대사를 직접 입력해 주세요." : undefined;
    return { key: "scene", scene, label: "시작 장면 · " + scene.title, text, error, notice };
  });
}

/** 구조화된 원문의 공개 칸은 모델이 비밀 설정을 요약하거나 새로 쓰지 못하게 직접 읽는다. */
export function explicitTransferFields(source: string) {
  const input = source.trim().replace(/\r\n?/g, "\n");
  let parsed: Source;
  if (input.startsWith("{") && !input.startsWith("{{")) {
    try { parsed = readJson(JSON.parse(input)); }
    catch { return { tags: undefined }; }
  } else {
    parsed = readText(input);
    if (!input.split("\n").some(line => textHeading(line)?.hidden)) return { tags: parsed.tags };
  }
  const first = parsed.scenes?.[0];
  return {
    tags: parsed.tags, name: parsed.name || undefined, publicDescription: parsed.description || undefined,
    situation: parsed.situation || str(object(first).situation) || undefined,
    firstMessage: parsed.firstMessage || str(object(first).firstMessage) || str(first) || undefined,
  };
}

export function reviewTransfer(raw: string, draft: CharacterDraft, fixNames = false, jsonFile = false) {
  if (raw.length > TRANSFER_MAX_BYTES || new TextEncoder().encode(raw).length > TRANSFER_MAX_BYTES) {
    throw new Error("원문이 너무 커요. 1MB 이하로 나눠 주세요.");
  }
  const input = raw.trim().replace(/\r\n?/g, "\n");
  if (!input) throw new Error("가져올 원문을 입력해 주세요.");
  if (input.includes("\0") || input.includes("\uFFFD")) throw new Error("UTF-8로 저장한 텍스트나 JSON 파일을 사용해 주세요.");
  if (/^https?:\/\/\S+$/i.test(input)) throw new Error("작품 주소로는 가져올 수 없어요. 직접 작성한 설정을 붙여 넣어 주세요.");
  const json = jsonFile || /^(?:\{(?!\{|\s*(?:char|user)\s*\})|\[\s*(?:\{|\]|"))/i.test(input);
  let source: Source;
  if (json) {
    try { source = readJson(JSON.parse(input)); }
    catch { throw new Error("JSON 형식을 확인해 주세요. 따옴표와 괄호가 짝을 이루어야 해요."); }
  } else source = readText(input);

  if (!source.situation && source.firstMessage && source.firstMessage.length <= DRAFT_LIMITS.situation + DRAFT_LIMITS.firstMessage) {
    const split = openingSplit(source.firstMessage, suggestedBoundary(source.firstMessage));
    if (split.valid) {
      source.situation = split.situation;
      source.firstMessage = split.firstMessage;
      source.warnings.push("마지막 대사 앞에서 첫 상황과 첫 대사를 나눴어요. 경계를 확인해 주세요.");
    }
  }

  const rows: TransferRow[] = [];
  if (source.game != null) {
    const parsed = gameSchema.safeParse(source.game);
    if (parsed.success) {
      const game = parsed.data;
      if (fixNames) {
        game.goal = fixPlaceholderSlips(game.goal);
        game.rules = fixPlaceholderSlips(game.rules);
        for (const entry of [...game.stats, ...game.items]) entry.hint = fixPlaceholderSlips(entry.hint);
        if (game.enemy) {
          game.enemy.name = fixPlaceholderSlips(game.enemy.name);
          game.enemy.condition = fixPlaceholderSlips(game.enemy.condition);
          game.enemy.traits = fixPlaceholderSlips(game.enemy.traits);
        }
        if (game.quest) {
          game.quest.condition = fixPlaceholderSlips(game.quest.condition);
          game.quest.reward = fixPlaceholderSlips(game.quest.reward);
        }
        if (game.shop) game.shop.location = fixPlaceholderSlips(game.shop.location);
      }
      const text = [
        "목표 · " + (game.goal || "미정"), "규칙 · " + (game.rules || "미정"),
        "레벨당 경험치 · " + game.xpPerLevel,
        ...game.stats.map(s => `능력치 · ${s.name} ${s.initial}/${s.max} ${s.hint}`),
        ...game.items.map(i => `아이템 · ${i.name} ${i.initial}개 ${i.hint}${i.price ? " · 가격 " + i.price : ""}`),
        game.enemy && `적 · ${game.enemy.name} ${game.enemy.condition} ${game.enemy.traits}`,
        game.quest && `퀘스트 · ${game.quest.condition} · 보상 ${game.quest.reward}`,
        game.shop && `상점 · ${game.shop.location} · ${game.shop.currency} ${game.shop.initial}`,
      ].filter(Boolean).join("\n");
      const error = !gameSchema.safeParse(game).success ? "이름 표기를 바꾸면 게임 설정 길이를 초과해요." : undefined;
      rows.push({ key: "game", game, label: "게임 설정", text, previous: draft.chatSettings.game ? "게임 설정" : undefined, error });
    } else source.warnings.push("게임 설정의 항목이나 수치가 올바르지 않아 제외했어요. 직접 확인해 주세요.");
  }
  for (const key of Object.keys(fields) as Field[]) {
    const value = source[key];
    if (!value) continue;
    const [label, max] = fields[key];
    const text = fixNames && key !== "name" && value.length <= max ? fixPlaceholderSlips(value) : value;
    const previous = key === "situation" || key === "firstMessage" || key === "playGuide" ? draft.scenarios[0]?.[key] : draft[key];
    const error = text.length > max ? `${text.length.toLocaleString("ko-KR")}자예요. ${max.toLocaleString("ko-KR")}자 이내로 줄여 주세요.`
      : (key === "name" || key === "tagline") && text.includes("\n") ? "한 줄로 입력해 주세요." : undefined;
    const hidden = key === "aiSummary" || key === "systemPrompt";
    // 일반 원문의 여러 줄은 구분되지 않은 비밀 문장이 섞일 수 있어 직접 확인받는다.
    const manual = !json && !hidden && text.trim().includes("\n");
    rows.push({ key, label, text, previous, private: hidden, error, ...(manual && {
      manual, notice: "여러 줄로 된 공개 문구예요. 비밀 설정이 섞이지 않았는지 확인하고 선택해 주세요.",
    }) });
  }
  const slots = sceneSlots(draft);
  if (source.scenes) rows.push(...sceneRows(source.scenes, draft, fixNames, source.warnings));
  if (source.firstMessage && !source.situation) source.warnings.push("등록 전에 첫 상황을 직접 입력해 주세요.");
  if (source.tags?.length) {
    const tags = [...new Set(source.tags.map(normalizeTag).filter(t => t && !draft.tags.includes(t)))];
    const tooLong = source.tags.some(t => t.replace(/^[#＃\s]+/, "").trim().length > DRAFT_LIMITS.tag);
    const error = tooLong ? `태그 하나당 ${DRAFT_LIMITS.tag}자까지 가능해요.`
      : draft.tags.length + tags.length > CHARACTER_TAGS_MAX ? `기존 태그를 포함해 ${CHARACTER_TAGS_MAX}개까지 가능해요.` : undefined;
    if (tags.length || error) rows.push({ key: "tags", tags, text: (error ? source.tags : tags).join(" · "), label: "해시태그 추가", error });
  }
  if (source.books?.length) {
    if (source.books.length > KEYWORD_BOOKS_MAX) {
      source.warnings.push(`로어북이 ${KEYWORD_BOOKS_MAX}개를 넘어 제외했어요. 로어북 탭에서 나눠 옮겨 주세요.`);
    } else {
      const titles = new Set(draft.keywordBooks.map(b => b.title.trim().toLowerCase()));
      source.books.forEach((entry, i) => {
        const result = importedLorebookSchema.safeParse(entry);
        if (!result.success) {
          rows.push({ key: "book", private: true, label: `로어북 ${i + 1}`, text: str(object(entry).title), error: "제목·키워드·본문의 형식과 길이를 확인해 주세요." });
          return;
        }
        const book = result.data;
        if (fixNames) book.content = fixPlaceholderSlips(book.content);
        const title = book.title.toLowerCase();
        const error = titles.has(title) ? "같은 제목이 있어요. 제목을 바꿔 주세요."
          : book.content.length > DRAFT_LIMITS.lorebookContent ? "이름 표기를 바꾸면 본문 길이를 초과해요." : undefined;
        titles.add(title);
        rows.push({ key: "book", book, private: true, label: "로어북 · " + book.title, text: book.keywords.join(", ") + "\n" + book.content, error });
      });
    }
  }
  for (const row of rows) {
    if (/\0|[\uD800-\uDFFF]/u.test(row.text + row.label)) row.error = "저장할 수 없는 문자가 있어요. 원문을 확인해 주세요.";
    const linked = /(?:https?:\/\/|blob:|data:image|\/(?:files|seed)\/|\/\/[\w.-]+\.[a-z]{2,})/i.test(row.label + "\n" + row.text);
    if (!row.error && (linked || source.assetUrls?.some(url => row.text.includes(url) || row.label.includes(url)))) {
      row.error = "링크나 이미지 주소가 들어 있어요. 글에서 주소를 지워 주세요.";
    }
  }
  if (!rows.length) throw new Error("옮길 항목을 찾지 못했어요. 이름, 설정, 첫 대사 같은 항목을 확인해 주세요.");
  if (rows.filter(row => row.key === "scene" && !row.error).length > slots) {
    source.warnings.push(`시작 장면은 기존 장면과 합쳐 ${SCENARIOS_MAX}개까지예요. 옮길 장면을 ${slots}개까지 골라 주세요.`);
  }
  return { format: source.format, markedAdult: source.markedAdult, warnings: source.warnings, rows, slots, recommendation: recommendTransfer(rows.filter(r => !r.error)) };
}

/** 선택한 텍스트만 적용한다. ID는 이 시점에 새로 만들고, 결과는 실제 저장 경로와 같은 규칙으로 검사한다. */
export function transferPatch(draft: CharacterDraft, rows: TransferRow[], mode: TransferMode): Partial<CharacterDraft> {
  if (!rows.length || rows.some(row => row.error)) throw new Error("가져올 수 있는 항목을 골라 주세요.");
  if (rows.filter(row => row.key === "scene").length > sceneSlots(draft)) throw new Error(`시작 장면은 ${SCENARIOS_MAX}개까지 가져올 수 있어요.`);
  const patch: Partial<CharacterDraft> = {};
  for (const row of rows) {
    const key = row.key;
    if (key === "game") continue;
    if (key === "scene") {
      const scenarios = patch.scenarios ??= [...draft.scenarios];
      if (vacant(scenarios[0])) scenarios[0] = { ...row.scene, id: scenarios[0].id };
      else scenarios.push({ ...row.scene, id: newDraftId() });
    } else if (key === "book") {
      if (row.book) (patch.keywordBooks ??= [...draft.keywordBooks]).push({ ...row.book, id: newDraftId() });
    } else if (key === "tags") patch.tags = [...draft.tags, ...row.tags];
    else if (key === "situation" || key === "firstMessage" || key === "playGuide") {
      const scenarios = patch.scenarios ??= [...draft.scenarios];
      scenarios[0] = { ...(scenarios[0] ?? emptyScenario(DEFAULT_SCENARIO_TITLE)), [key]: row.text };
    } else {
      patch[key] = row.text;
      if (key === "description") patch.introFormat = "plain";
    }
  }
  if (mode === "game") {
    if (draft.chatSettings.statusWindow) throw new Error("기존 상태창을 유지하려면 캐릭터챗을 선택해 주세요.");
    patch.systemTemplate = "simulation";
    patch.chatSettings = { ...draft.chatSettings, game: rows.find(row => row.key === "game")?.game ?? draft.chatSettings.game ?? emptyGame() };
  } else if (draft.chatSettings.game) throw new Error("게임 설정이 있는 작품은 채팅 게임으로 계속해 주세요.");
  const checked = checkDraft({ ...draft, ...patch }, { publish: false });
  if (!checked.ok) throw new Error(checked.message);
  return patch;
}
