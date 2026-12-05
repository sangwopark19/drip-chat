"use client";

import { DRAFT_LIMITS, type DraftScenario } from "@/lib/validation/character";
import { boxedInputClass, Field, InputBox } from "./field";

/*
 * 시작 상황 탭의 「시작 날짜·시간」·「시작 장소」 (시작 설정마다). 이전에는 캐릭터 설정 탭의 상세 정보 카드에 있어
 * AI에 쓰이지 않는 칸처럼 보였다. 이 값은 AI 프롬프트의 시작 시점·장소와 첫 답변의 날짜·장소 칩이 된다.
 */

function AiBadge() {
  return <span className="rounded-md bg-primary/15 px-1.5 py-px text-[10px] font-semibold text-primary">AI에 전달돼요</span>;
}

export function ScenarioStartFields({
  scenario,
  onChange,
}: {
  scenario: Pick<DraftScenario, "date" | "location">;
  onChange: (patch: Pick<DraftScenario, "date" | "location">) => void;
}) {
  const date = scenario.date ?? "";
  const location = scenario.location ?? "";
  return (
    <div className="flex flex-col gap-3" role="group" aria-labelledby="scenario-start-heading">
      <div className="flex flex-col gap-1">
        <span id="scenario-start-heading" className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">
          시작 시간과 장소 <AiBadge />
        </span>
        <p className="text-xs leading-relaxed text-muted-foreground">
          AI가 대화를 시작하는 시간·장소로 쓰고, 첫 답변 위의 날짜·장소 표시에도 보여요
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="시작 날짜·시간" htmlFor="scenario-date">
          <InputBox count={date.length} max={DRAFT_LIMITS.detailShort}>
            <input
              id="scenario-date"
              value={date}
              maxLength={DRAFT_LIMITS.detailShort}
              onChange={(e) => onChange({ date: e.target.value, location })}
              placeholder="예) 3월 2일 오후 4시"
              className={boxedInputClass()}
            />
          </InputBox>
        </Field>
        <Field label="시작 장소" htmlFor="scenario-location">
          <InputBox count={location.length} max={DRAFT_LIMITS.detailShort}>
            <input
              id="scenario-location"
              value={location}
              maxLength={DRAFT_LIMITS.detailShort}
              onChange={(e) => onChange({ date, location: e.target.value })}
              placeholder="예) 골목 끝 서점"
              className={boxedInputClass()}
            />
          </InputBox>
        </Field>
      </div>
    </div>
  );
}
