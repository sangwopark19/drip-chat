"use client";

import { useState } from "react";
import { toast } from "sonner";
import { DRAFT_LIMITS, emptyKeywordBook, type DraftScenario } from "@/lib/validation/character";
import { Button } from "./button";
import { InfoTip } from "./field";
import { followUpProblem } from "./scene-plan";
import type { TabProps } from "./types";

export function FollowUp({ draft, update, scenario, index }: Pick<TabProps, "draft" | "update"> & {
  scenario: DraftScenario;
  index: number;
}) {
  const [keyword, setKeyword] = useState("");
  const [content, setContent] = useState("");
  const title = `${scenario.title.trim() || "시작"} · 선택 ${index + 1}`.slice(0, DRAFT_LIMITS.lorebookTitle);
  function add() {
    const problem = followUpProblem(draft, scenario, index, keyword, content);
    if (problem) return void toast.error(problem);
    const book = { ...emptyKeywordBook(draft.keywordBooks.length + 1), title, keywords: [keyword.trim()], content: content.trim() };
    update(d => ({ keywordBooks: [...d.keywordBooks, book] }));
    setKeyword("");
    setContent("");
    toast.success("로어북에 추가했어요. 채팅 테스트에서 적용 여부를 확인하세요.");
  }
  return (
    <details className="text-xs text-muted-foreground" data-track-mask>
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">+ 선택 {index + 1}의 후속 장면 만들기</summary>
      <div className="mb-3 grid gap-2 rounded-lg border p-3 leading-relaxed">
        <p className="flex items-center gap-1">이 답변의 낱말과 다음 장면을 로어북에 추가해요.
          <InfoTip label="후속 장면이 적용되는 때">모든 시작 설정에서 최근 대화에 이 낱말이 나오면 적용 후보가 돼요. 이 답변을 고른 경우에만 일어날 일을 조건과 함께 적어 주세요.</InfoTip>
        </p>
        <input aria-label={`선택 ${index + 1}의 낱말`} value={keyword} onChange={e => setKeyword(e.target.value)}
          maxLength={DRAFT_LIMITS.lorebookKeyword} className="min-h-11 min-w-0 rounded-md border px-3 text-sm text-foreground" placeholder="예) 시간표" />
        <textarea aria-label={`선택 ${index + 1}의 후속 장면`} value={content} onChange={e => setContent(e.target.value)}
          maxLength={DRAFT_LIMITS.lorebookContent} className="min-h-20 resize-y rounded-md border p-3 text-sm text-foreground"
          placeholder="예) 상대가 시간표를 물으면 막차가 끊긴 이유를 알려 준다. 동행을 거절해도 길을 안내한다." />
        <Button type="button" variant="outline" className="h-11 justify-self-end" disabled={!keyword.trim() || !content.trim()} onClick={add}>로어북에 추가</Button>
      </div>
    </details>
  );
}
