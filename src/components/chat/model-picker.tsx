"use client";

import { useEffect, useId, useState } from "react";
import { Check } from "lucide-react";
import { FREE_DAILY_LIMIT, FREE_MEMORY_LIMIT, POINT_NAME } from "@/lib/config";
import type { FreeReplies } from "@/lib/free-replies";
import { cn } from "@/lib/utils";
import type { ChatModelInfo, ChatPass } from "./types";

const TIERS = ["free", "standard", "premium"];
const BADGE: Record<string, string> = { new: "NEW", hot: "HOT", best: "BEST", sale: "할인" };

export function costLabel(cost: number) {
  return cost === 0 ? "무료" : `${cost.toLocaleString()}${POINT_NAME}`;
}

/** 남은 시간: 2일 3시간 / 3시간 20분 / 12분 */
export function remainingLabel(expiresAt: string, now = Date.now()) {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return "곧 종료";
  const min = Math.floor(ms / 60_000);
  const days = Math.floor(min / 1440);
  const hours = Math.floor((min % 1440) / 60);
  const mins = min % 60;
  if (days > 0) return `${days}일 ${hours}시간`;
  if (hours > 0) return `${hours}시간 ${mins}분`;
  return `${Math.max(mins, 1)}분`;
}

/** 무제한 이용권 남은 시간 (1분마다 갱신) */
export function useUnlimitedPass(passes: ChatPass[]) {
  const unlimited = passes.filter((p) => p.kind === "unlimited").sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))[0];
  const expiresAt = unlimited?.expiresAt;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [expiresAt]);
  if (!unlimited || new Date(unlimited.expiresAt).getTime() <= now) return null;
  return { expiresAt: unlimited.expiresAt, remaining: remainingLabel(unlimited.expiresAt, now) };
}

type ListProps = {
  models: ChatModelInfo[];
  value: string;
  onChange: (id: string) => void;
  recommendedId: string | null;
  passes: ChatPass[];
  /** 출석한 날의 무료 답변 (운영하지 않으면 null) */
  freeReply?: FreeReplies | null;
  /** 지금 방·기기 설정 그대로 이 모델에 한 번 보낼 때의 값 (길이·생각·유저노트·세부기억 포함) */
  priceOf: (model: ChatModelInfo) => number;
};

/** 무료 답변 안내 한 줄. 어느 모델에서 오늘 몇 번 쓸 수 있는지, 그 뒤에는 얼마인지(after) 함께 알린다. */
function freeReplyNote(free: FreeReplies, after: number) {
  if (!free.ready) return `출석한 날 하루 ${free.limit}회 무료`;
  return free.left > 0 ? `오늘 무료 답변 ${free.left}회 남음 · 다 쓰면 ${costLabel(after)}` : "오늘 무료 답변을 모두 썼어요";
}

/**
 * 모델 목록 (입력창 위 값 줄의 패널·"모델 바꿔서 다시 생성"에서 함께 쓴다).
 * 줄마다 이름과 1회 값만 보여 주고, 설명과 무료·할인 안내는 지금 쓰는 모델에만 붙인다.
 */
export function ModelList({ models, value, onChange, recommendedId, passes, freeReply, priceOf }: ListProps) {
  const id = useId();
  const pass = useUnlimitedPass(passes);
  const rank = (m: ChatModelInfo) => (TIERS.indexOf(m.tier) + TIERS.length + 1) % (TIERS.length + 1);
  const sorted = [...models].sort((a, b) => rank(a) - rank(b));
  return (
    <ul aria-label="모델" className="flex flex-col">
      {sorted.map((m, i) => {
        const covered = Boolean(pass) && m.tier === "standard";
        const free = !covered && freeReply?.modelId === m.id ? freeReply : null;
        const selected = m.id === value;
        const price = priceOf(m);
        const tag = m.id === recommendedId ? "제작자 권장" : BADGE[m.badge];
        const notes = [
          m.description,
          covered && `무제한 이용권 · ${pass?.remaining} 남음`,
          free && freeReplyNote(free, m.cost + price),
          !covered && m.badge === "sale" && m.listCost && m.listCost > m.cost && `평소 ${costLabel(m.listCost + price - m.cost)}`,
          m.cost === 0 && `하루 ${FREE_DAILY_LIMIT}회까지 무료 · 최근 대화 ${FREE_MEMORY_LIMIT}개까지 기억`,
        ].filter(Boolean);
        return (
          <li key={m.id}>
            <button type="button" id={`${id}-${i}`} aria-pressed={selected} aria-label={`모델 ${m.name}`} aria-labelledby={`${id}-${i}-text`} onClick={() => onChange(m.id)}
              className={cn("flex min-h-11 w-full items-start gap-2 rounded-lg px-2.5 py-2.5 text-left hover:bg-muted", selected && "bg-muted")}>
              <Check aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-primary", !selected && "invisible")} />
              <span id={`${id}-${i}-text`} className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-sm font-semibold">{m.name}{tag && <span className="ml-1.5 text-label font-normal text-muted-foreground">{tag}</span>}</span>{" "}
                  <span className="shrink-0 text-sub text-muted-foreground tabular-nums">1회 {costLabel(price)}</span>
                </span>
                {selected && notes.map((note, j) => <span key={j} className="mt-0.5 block text-label text-muted-foreground">{note}</span>)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
