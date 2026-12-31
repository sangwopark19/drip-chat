"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { PREVIEW_CHAT_LIMIT } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { DraftScenario } from "@/lib/validation/character";
import { inspectReply, nextCheck, PREVIEW_SHORT_TURNS, type PreviewOptions } from "./scene-plan";
import { TAP } from "./tap";

const manualChecks = [
  "약 15회 대화 뒤에 처음 정한 호칭과 역할이 그대로인지 확인했어요.",
  "처음 거절한 행동을 이미 한 일로 쓰거나, 독자의 결정을 대신하지 않았어요.",
  "다음 날 같은 방을 열어 약속한 장소나 다음 행동을 물었을 때 앞선 선택을 기억했어요.",
  "새로운 선택을 해도 이전 장면의 결말이 뒤바뀌지 않았어요.",
];

/** 답변은 메모리에만 둔다. 점검 단어를 모델·분석 요청에 넣거나 자동으로 메시지를 보내지 않는다. */
export function PreviewChecks({ scenario, settings, onChange, adult, locked, answers }: {
  scenario?: DraftScenario;
  settings: PreviewOptions;
  onChange: (value: PreviewOptions) => void;
  adult: boolean;
  locked: boolean;
  answers: { text: string; short?: boolean; firstMs?: number; endMs?: number }[];
}) {
  const [needle, setNeedle] = useState("");
  const roles = scenario?.recommendedPersonas ?? [];
  return (
    <details className="group max-h-[35%] shrink-0 overflow-y-auto border-b px-3.5 text-xs leading-relaxed" data-track-mask>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        장면 연결 점검
        <span className="text-muted-foreground">{settings.shortMode && !adult ? "짧게 → 일반" : "일반"}</span>
        <ChevronDown aria-hidden className="ml-auto size-4 group-open:rotate-180" />
      </summary>
      <div className="grid gap-2 pb-3">
        {roles.length > 0 && (
          <label className="grid gap-1">
            테스트 역할
            <select value={settings.personaIndex ?? ""} disabled={locked}
              onChange={e => onChange({ ...settings, personaIndex: e.target.value ? Number(e.target.value) : undefined })}
              className="h-11 min-w-0 rounded-lg border bg-card px-2 text-sm">
              <option value="">기본</option>
              {roles.map((role, i) => role.name.trim() && role.description.trim() && <option key={i} value={i}>{role.name}</option>)}
            </select>
          </label>
        )}
        {!adult && (
          <label className="flex min-h-11 items-center gap-2.5">
            <Checkbox className={TAP} checked={settings.shortMode ?? false} disabled={locked}
              onCheckedChange={v => onChange({ ...settings, shortMode: v === true })} />
            처음 {PREVIEW_SHORT_TURNS}회는 짧게, 그 뒤에는 일반 분량으로
          </label>
        )}
        <p className="text-muted-foreground">
          {locked && "대화를 초기화하면 설정을 바꿀 수 있어요. "}
          테스트용 모델로 비교해요. 실제 체험이나 회원 대화와 답변, 속도가 다를 수 있어요.
        </p>
        <p className="font-medium">{nextCheck(answers.length)}</p>
        {answers.length > 0 && (
          <>
            <input aria-label="답변에서 찾을 말" placeholder="약속한 장소나 호칭 찾기" value={needle}
              onChange={e => setNeedle(e.target.value)} maxLength={40}
              className="h-11 min-w-0 rounded-lg border bg-background px-2 text-sm" />
            <p className="text-muted-foreground">{answers.some(a => a.firstMs !== undefined || a.endMs !== undefined) && "서버에서 잰 첫 응답과 완료 시간이에요. "}단어가 없어도 맥락을 읽고 확인하세요.</p>
            <ol className="divide-y tabular-nums">
              {answers.map(({ text, short, firstMs, endMs }, i) => {
                const { length, found } = inspectReply(text, needle);
                return (
                  <li key={i} className="flex flex-wrap gap-x-2 py-1">
                    <span className="font-semibold">{i + 1}회 · {short ? "짧게" : "일반"} · {length}자</span>
                    {firstMs !== undefined && <span>첫 응답 {(firstMs / 1000).toFixed(1)}초</span>}
                    {endMs !== undefined && <span>완료 {(endMs / 1000).toFixed(1)}초</span>}
                    {found !== null && <span className="text-primary">{found ? "단어 있음" : "단어 없음"}</span>}
                  </li>
                );
              })}
            </ol>
          </>
        )}
        <details className="border-t pt-1">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">15회 이후와 다음 방문 점검</summary>
          <p className="mb-2 text-muted-foreground">
            여기서는 {PREVIEW_CHAT_LIMIT}회까지 가능해요. 본인이 만든 시험 대화로 확인한 항목만 표시하세요.
            일반 방은 크라운을 쓸 수 있어요. 체크는 이 화면에만 남아요.
          </p>
          {manualChecks.map(item => (
            <label key={item} className="flex min-h-11 items-start gap-2.5 py-2.5">
              <Checkbox className={cn(TAP, "mt-0.5")} />
              {item}
            </label>
          ))}
        </details>
      </div>
    </details>
  );
}
