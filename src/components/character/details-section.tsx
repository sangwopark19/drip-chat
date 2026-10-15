"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { CharacterDetails } from "@/db/schema";
import { cn } from "@/lib/utils";

const LABELS: [keyof CharacterDetails, string][] = [
  ["gender", "성별"],
  ["age", "나이"],
  ["height", "키"],
  ["weight", "몸무게"],
  ["job", "직업"],
  ["appearance", "외모"],
  ["personality", "성격"],
  ["speechStyle", "말투"],
  ["likes", "좋아하는 것"],
  ["dislikes", "싫어하는 것"],
  ["interests", "관심사"],
];

export function DetailsSection({ details, creatorComment }: { details: CharacterDetails; creatorComment: string }) {
  const [open, setOpen] = useState(false);
  const rows = LABELS.filter(([k]) => details[k]?.trim());
  if (!rows.length && !creatorComment) return null;
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 items-center justify-center gap-1 rounded-xl border border-border text-sm text-muted-foreground hover:bg-accent"
        aria-expanded={open}
      >
        상세 정보 {open ? "접기" : "더 보기"} <ChevronDown className={cn("size-4 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-4 rounded-xl bg-muted/40 p-4">
          {rows.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {rows.map(([k, label]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="whitespace-pre-wrap">{details[k]}</dd>
                </div>
              ))}
            </dl>
          )}
          {creatorComment && (
            <div className="text-sm">
              <p className="mb-1 text-xs font-semibold text-muted-foreground">제작자 코멘트</p>
              <p className="whitespace-pre-wrap">{creatorComment}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
