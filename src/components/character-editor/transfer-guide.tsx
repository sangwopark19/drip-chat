import { useEffect, useRef } from "react";
import { Check, ChevronRight } from "lucide-react";
import { CREATOR_COMMAND_LIMITS } from "@/lib/chat-commands";
import { CAST_MAX, CAST_CARD_MAX_CHARS, CAST_TURN_MAX_CARDS, CAST_TURN_MAX_CHARS, CHARACTER_IMAGES_MAX, KEYWORD_BOOKS_MAX, SCENARIOS_MAX } from "@/lib/config";
import { WORLD_PROMPT_MAX } from "@/lib/worlds/shared";
import { introLimit } from "@/lib/intro-design";
import { isEmptyCastMember, castProblems } from "@/lib/validation/cast";
import { reveal } from "./problem-target";
import { DRAFT_LIMITS, isEmptyCommand, isEmptyKeywordBook, isEmptyScenario, type CharacterDraft, type EditorTab } from "@/lib/validation/character";

type Step = { tab: EditorTab; label: string; hint: string; done: boolean; target: string; activate?: boolean };

function steps(d: CharacterDraft): Step[] {
  const books = d.keywordBooks.filter(b => !isEmptyKeywordBook(b));
  const cast = d.cast.filter(m => !isEmptyCastMember(m));
  const commands = d.chatSettings.commands?.filter(c => !isEmptyCommand(c)) ?? [];
  const scenarios = d.scenarios.filter((s, i) => !i || !isEmptyScenario(s));
  return [
    { tab: "details", label: "공통 배경 → 내 세계관", target: "transfer-world", done: !!d.worldId,
      hint: `설정 ${WORLD_PROMPT_MAX.toLocaleString("ko-KR")}자 · 원문 비공개 · AI가 참고함` },
    { tab: "cast", label: "개별 인물 → 등장인물 가져오기", target: "transfer-cast", activate: true,
      done: cast.length > 0 && !castProblems(cast, d.name).length,
      hint: `${CAST_MAX}명 · 카드당 ${CAST_CARD_MAX_CHARS.toLocaleString("ko-KR")}자 · 이름·역할·공개 얼굴은 독자에게 보임 · AI가 한 답변에서 상세 카드 최대 ${CAST_TURN_MAX_CARDS}명, 합계 ${CAST_TURN_MAX_CHARS.toLocaleString("ko-KR")}자까지 참고함` },
    { tab: "keyword", label: "키워드 설정 → 로어북 일괄 가져오기", target: "transfer-lorebook", activate: true,
      done: books.length > 0 && books.every(b => b.content.trim() && b.keywords.length),
      hint: `${KEYWORD_BOOKS_MAX}개 · 본문 ${DRAFT_LIMITS.lorebookContent}자 · 원문 비공개 · 키워드가 나오면 AI가 참고함` },
    { tab: "profile", label: "작품 설명 → 작품 소개", target: "character-description",
      done: !!d.description.trim() && d.description.length <= introLimit(d.introFormat),
      hint: `${introLimit(d.introFormat).toLocaleString("ko-KR")}자 · 독자에게 보임 · AI에 전달하지 않음` },
    { tab: "start", label: "도입부 → 시작 상황", target: "transfer-opening", activate: true,
      done: scenarios.length > 0 && scenarios.every(s => s.title.trim() && s.situation.trim() && s.firstMessage.trim()
        && s.situation.length <= DRAFT_LIMITS.situation && s.firstMessage.length <= DRAFT_LIMITS.firstMessage),
      hint: `${SCENARIOS_MAX}개 · 첫 상황 2,000자와 첫 대사 500자 · 독자에게 보임 · AI가 참고함` },
    { tab: "other", label: "명령어 → 단축어", target: "transfer-command",
      done: commands.length > 0 && commands.every(c => c.name.trim() && c.instruction.trim()),
      hint: `${CREATOR_COMMAND_LIMITS.count}개 · 지시 2,000자 · 이름과 설명은 독자에게 보임 · 실행할 때만 AI가 지시를 참고함` },
    { tab: "asset", label: "이미지 → 에셋", target: "transfer-asset",
      done: d.images.length > 0 && d.images.every(i => i.emotion.trim()),
      hint: `${CHARACTER_IMAGES_MAX}장 · 감정·상황 20자 · 공개 그림은 독자에게 보임 · AI는 설정에 따라 감정·코드를 참고함` },
  ];
}

// 진행률은 초안에서 다시 계산한다. 기기에는 작품별 목록 펼침 여부만 둔다.
export function rememberTransfer(id: string, open: boolean) {
  try {
    const key = "areun:transfer:v1:" + id;
    if (open) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch { /* 기기 저장을 차단해도 목록과 임시 저장은 쓸 수 있다. */ }
}

export function TransferGuide({ draft, characterId, onTab }: {
  draft: CharacterDraft;
  characterId?: string | null;
  onTab: (tab: EditorTab) => void;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const list = steps(draft);
  useEffect(() => {
    if (characterId && panel.current) {
      try { panel.current.open = localStorage.getItem("areun:transfer:v1:" + characterId) === "1"; } catch {}
    }
  }, [characterId]);

  function go(step: Step) {
    onTab(step.tab);
    requestAnimationFrame(() => {
      const field = document.getElementById(step.target);
      if (!field) return;
      reveal(field);
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: "center", behavior: "instant" });
      if (!step.activate) return;
      // 로어북 「가져오기」 메뉴는 이 표시를 보고 메뉴 대신 일괄 가져오기 창을 바로 연다.
      field.dataset.transfer = "";
      field.click();
      delete field.dataset.transfer;
    });
  }

  return (
    <details id="transfer-guide" ref={panel} className="group/guide mb-4 text-sm"
      onToggle={e => { if (characterId) rememberTransfer(characterId, e.currentTarget.open); }}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <ChevronRight className="size-4 transition-transform group-open/guide:rotate-90" />
        다른 작품 옮기기
        <span className="ml-auto hidden text-xs text-primary group-open/guide:inline">입력 완료 {list.filter(s => s.done).length} / {list.length}</span>
      </summary>
      <p className="pb-3 text-xs leading-relaxed text-muted-foreground">
        필요한 항목만 골라 옮기세요. 한 작품에서만 쓰는 배경은 캐릭터 설정의 상세 프롬프트에 적어 주세요. 저장한 항목은 다시 열어도 표시돼요.
      </p>
      <ol className="divide-y rounded-xl border px-3">
        {list.map((s, i) => <li key={s.tab}>
          <button type="button" onClick={() => go(s)} className="flex w-full items-center gap-3 py-3 text-left hover:text-primary">
            {s.done ? <Check aria-label="입력 완료" className="size-4 shrink-0 text-primary" /> : <span className="w-4 shrink-0 text-center text-muted-foreground">{i + 1}</span>}
            <span className="flex-1 font-medium">{s.label}
              <span className="mt-1 block text-xs leading-relaxed font-normal text-muted-foreground">{s.hint}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </li>)}
      </ol>
    </details>
  );
}
