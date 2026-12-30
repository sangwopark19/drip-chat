"use client";

import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fixDraftPlaceholders, placeholderSpots } from "@/lib/placeholder-slips";
import type { CharacterDraft, EditorTab } from "@/lib/validation/character";
import type { DraftUpdate } from "./types";

/** 목록에 보여 줄 칸 수 (나머지는 「외 N곳」) */
const SHOWN = 5;

/**
 * 이름 자리 표기 점검 (lib/placeholder-slips.ts). [user]·{user}·<user>·{{유저}}처럼 아른이 바꾸지 않는 표기를 쓰면
 * 편집기 위에 알려 주고, 제작자가 누를 때만 {{user}}·{{char}}로 고친다. 「그대로 둘게요」는 지금 목록에만 적용하고,
 * 새로 잘못 쓴 표기가 생기면 다시 알린다.
 */
export function PlaceholderNotice({
  draft,
  update,
  tabLabel,
  onOpenTab,
}: {
  draft: CharacterDraft;
  update: (update: DraftUpdate) => void;
  tabLabel: (tab: EditorTab) => string;
  onOpenTab: (tab: EditorTab) => void;
}) {
  const spots = useMemo(() => placeholderSpots(draft), [draft]);
  const signature = spots.map((s) => `${s.where}:${s.slips.map((slip) => slip.written).join(",")}`).join("|");
  const [dismissed, setDismissed] = useState("");
  if (!spots.length || dismissed === signature) return null;

  const count = spots.reduce((sum, s) => sum + s.slips.length, 0);
  const written = [...new Set(spots.flatMap((s) => s.slips.map((slip) => slip.written.replace(/\s+/g, ""))))].slice(0, 4);

  const fixAll = () => {
    update((d) => fixDraftPlaceholders(d));
    toast.success(`${count}곳을 {{user}}·{{char}}로 고쳤어요`, { description: "저장해야 대화와 캐릭터 페이지에 반영돼요." });
  };

  return (
    <div role="status" className="mb-4 flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs leading-relaxed text-amber-900 dark:text-amber-100">
      <p className="flex items-start gap-1.5 font-semibold text-amber-800 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        이름 자리 표기를 확인해 주세요
      </p>
      <p>
        아른은 <code className="font-mono">{"{{user}}"}</code>·<code className="font-mono">{"{{char}}"}</code>만 독자·캐릭터 이름으로
        바꿔요. {written.map((w) => `「${w}」`).join(" ")} 같은 표기는 대화와 캐릭터 페이지에 글자 그대로 보여요.
      </p>
      <ul className="flex flex-col gap-0.5">
        {spots.slice(0, SHOWN).map((spot) => (
          <li key={`${spot.tab}-${spot.where}-${spot.slips[0].index}`}>
            <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => onOpenTab(spot.tab)}>
              {tabLabel(spot.tab)} › {spot.where}
            </button>{" "}
            <span className="text-amber-900/70 dark:text-amber-100/70">
              {spot.slips
                .slice(0, 3)
                .map((slip) => `${slip.written} → ${slip.fixed}`)
                .join(", ")}
              {spot.slips.length > 3 && ` 외 ${spot.slips.length - 3}개`}
            </span>
          </li>
        ))}
        {spots.length > SHOWN && <li className="text-amber-900/70 dark:text-amber-100/70">외 {spots.length - SHOWN}곳</li>}
      </ul>
      <div className="flex flex-wrap gap-2 pt-0.5">
        <Button type="button" variant="outline" size="sm" onClick={fixAll}>
          모두 {"{{user}}"}·{"{{char}}"}로 고치기
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setDismissed(signature)}>
          그대로 둘게요
        </Button>
      </div>
    </div>
  );
}
