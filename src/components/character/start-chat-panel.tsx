"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { MessageCircle, Plus, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { startChat } from "@/app/(main)/chat/actions";
import type { StartingScenario } from "@/db/schema";
import { MessageBody } from "@/components/chat/message-body";
import { SituationBody } from "@/components/chat/situation-body";
import { fillPlaceholders } from "@/lib/chat-format";
import { NO_BODY_IMAGES } from "@/lib/chat-markdown";

/** 시작 상황 선택 + 인트로 미리보기 */
export function ScenarioPreview({
  scenarios,
  value,
  onChange,
  names,
}: {
  scenarios: StartingScenario[];
  value: number;
  onChange: (index: number) => void;
  names: { user: string; char: string };
}) {
  const scenario = scenarios[value];
  if (!scenario) return null;
  const fill = (t: string) => fillPlaceholders(t, names);
  return (
    <div className="flex flex-col gap-3">
      {scenarios.length > 1 && (
        <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {scenarios.map((s, i) => (
              <SelectItem key={s.id} value={String(i)}>
                {s.title || `시작 상황 ${i + 1}`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <div className="flex flex-col gap-3 rounded-xl bg-muted/50 p-4 text-sm">
        {(scenario.date || scenario.location) && (
          <p className="text-xs text-muted-foreground">{[scenario.date, scenario.location].filter(Boolean).join(" · ")}</p>
        )}
        {scenario.situation && (
          <SituationBody text={fill(scenario.situation)} images={NO_BODY_IMAGES} className="leading-relaxed" />
        )}
        {scenario.firstMessage && <MessageBody text={fill(scenario.firstMessage)} images={NO_BODY_IMAGES} className="leading-relaxed" />}
      </div>
      {scenario.playGuide && <p className="text-xs text-muted-foreground">💡 {fill(scenario.playGuide)}</p>}
    </div>
  );
}

function SubmitButton({ children, variant }: { children: React.ReactNode; variant?: "default" | "outline" }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      disabled={pending}
      variant={variant}
      className={variant === "outline" ? "h-12 rounded-xl" : "bg-brand h-12 flex-1 rounded-xl text-base font-semibold text-white"}
    >
      {children}
    </Button>
  );
}

export function StartChatActions({
  characterId,
  scenarioIndex,
  scenarioId,
  hasRooms,
}: {
  characterId: string;
  scenarioIndex: number;
  scenarioId: string;
  hasRooms: boolean;
}) {
  return (
    <div className="flex flex-1 gap-2">
      {hasRooms && (
        <form action={startChat}>
          <input type="hidden" name="characterId" value={characterId} />
          <input type="hidden" name="scenarioIndex" value={scenarioIndex} />
          <input type="hidden" name="scenarioId" value={scenarioId} />
          <input type="hidden" name="newRoom" value="1" />
          <SubmitButton variant="outline">
            <Plus className="size-4" /> 새로 시작
          </SubmitButton>
        </form>
      )}
      <form action={startChat} className="flex flex-1">
        <input type="hidden" name="characterId" value={characterId} />
        <input type="hidden" name="scenarioIndex" value={scenarioIndex} />
        <input type="hidden" name="scenarioId" value={scenarioId} />
        <SubmitButton>
          <MessageCircle className="size-5" /> {hasRooms ? "이어서 대화하기" : "대화 시작하기"}
        </SubmitButton>
      </form>
    </div>
  );
}

/**
 * 상세 화면 하단: 시나리오 선택 상태를 공유한다.
 * personaHint: 관계 장르가 원하는 페르소나 성별(BL 남성·HL 여성)인데 맞는 페르소나가 없을 때 안내한다.
 */
export function CharacterStartSection({
  characterId,
  scenarios,
  hasRooms,
  likeButton,
  names,
  personaHint,
}: {
  characterId: string;
  scenarios: StartingScenario[];
  hasRooms: boolean;
  likeButton: React.ReactNode;
  names: { user: string; char: string };
  personaHint?: "male" | "female" | null;
}) {
  const [index, setIndex] = useState(0);
  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">시작 설정</h2>
        <ScenarioPreview scenarios={scenarios} value={index} onChange={setIndex} names={names} />
        {personaHint && (
          <p className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2.5 text-xs leading-relaxed text-foreground/90">
            <UserRound className="mt-px size-3.5 shrink-0 text-primary" />
            <span>
              {personaHint === "male"
                ? "BL 캐릭터예요. 남성 페르소나를 만들어 두면 대화를 시작할 때 자동으로 골라 드려요."
                : "HL 캐릭터예요. 여성 페르소나를 만들어 두면 대화를 시작할 때 자동으로 골라 드려요."}{" "}
              <Link href="/me/personas" className="font-semibold text-primary hover:underline">
                페르소나 만들기
              </Link>
            </span>
          </p>
        )}
      </section>
      <div className="sticky bottom-0 z-10 -mx-4 mt-2 flex gap-2 border-t border-border/60 bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0 lg:py-0">
        {likeButton}
        <StartChatActions characterId={characterId} scenarioIndex={index} scenarioId={scenarios[index]?.id ?? ""} hasRooms={hasRooms} />
      </div>
    </>
  );
}
