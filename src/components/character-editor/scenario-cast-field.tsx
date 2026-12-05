"use client";

import { UserRound } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { firstSpeakerOptions } from "@/lib/cast-format";
import { isCustomTemplate } from "@/lib/system-template";
import { cn } from "@/lib/utils";
import type { CharacterDraft, DraftScenario } from "@/lib/validation/character";
import { Field } from "./field";

/*
 * 시작 상황 탭의 시작 설정마다 고르는 「시작 장면 등장인물」과 「첫 대사 화자」.
 * 인물 카드(등장인물 탭)가 있는 작품에만 보인다. 고른 인물의 카드는 대화를 시작할 때 먼저 불러오고(lib/ai/cast.ts의 opening),
 * 첫 대사 화자는 첫 대사 말풍선의 이름·얼굴과 모델에 보내는 첫 장면의 화자 표시가 된다.
 * 첫 대사 화자는 캐릭터 본인과 이 시작 설정의 시작 장면 등장인물 중에서만 고른다(firstSpeakerOptions). 장면에서 빼면 화자도 비운다.
 */

/** Radix Select는 빈 값을 받지 않는다 */
const MAIN_SPEAKER = "__main__";

export function ScenarioCastField({
  draft,
  scenario,
  onChange,
}: {
  draft: CharacterDraft;
  scenario: DraftScenario;
  onChange: (patch: Pick<DraftScenario, "castIds" | "firstSpeakerId">) => void;
}) {
  const members = draft.cast.filter((m) => m.name.trim());
  if (!members.length) return null;

  const named = new Set(members.map((m) => m.id));
  const speaker = members.find((m) => m.id === scenario.firstSpeakerId);
  const present = new Set((scenario.castIds ?? []).filter((id) => named.has(id)));
  // 첫 대사 화자는 시작 장면에 늘 있다.
  if (speaker) present.add(speaker.id);
  // 이름을 아직 쓰지 않은 카드는 여기 보이지 않는다. 그 카드를 가리키는 값은 다른 인물을 고르는 동안 사라지지 않게 그대로 둔다
  // (이름을 쓰면 다시 보이고, 손댄 곳이 없는 카드와 지워진 카드를 가리키는 값은 저장할 때 정리한다).
  const unnamed = new Set(draft.cast.filter((m) => !named.has(m.id)).map((m) => m.id));
  const hidden = (scenario.castIds ?? []).filter((id) => unnamed.has(id));
  const hiddenSpeaker = scenario.firstSpeakerId && unnamed.has(scenario.firstSpeakerId) ? scenario.firstSpeakerId : undefined;
  /** 명단 순서로 저장한다 */
  const idsOf = (ids: Set<string>) => {
    const all = new Set([...ids, ...hidden]);
    const list = draft.cast.filter((m) => all.has(m.id)).map((m) => m.id);
    return list.length ? list : undefined;
  };

  function toggle(id: string) {
    const next = new Set(present);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    // 화자를 장면에서 빼면 첫 대사 화자도 비운다.
    onChange({ castIds: idsOf(next), firstSpeakerId: speaker ? (next.has(speaker.id) ? speaker.id : undefined) : hiddenSpeaker });
  }

  function setSpeaker(value: string) {
    if (value === MAIN_SPEAKER || !present.has(value)) return onChange({ castIds: idsOf(present), firstSpeakerId: undefined });
    onChange({ castIds: idsOf(present), firstSpeakerId: value });
  }

  // 첫 대사 화자 후보: 캐릭터 본인 + 시작 장면 등장인물 (이름 있는 카드)
  const speakerOptions = firstSpeakerOptions(scenario, members);

  // 시뮬레이션·커스텀 작품은 캐릭터 이름이 작품 제목일 수 있어, 화자를 정하지 않으면 화자 표시를 붙이지 않는다.
  const narrated = draft.systemTemplate === "simulation" || isCustomTemplate(draft.systemTemplate);
  const mainLabel = narrated ? "정하지 않음" : `${draft.name.trim() || "캐릭터"} (캐릭터 본인)`;

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card/60 p-4">
      <Field
        label="시작 장면 등장인물"
        description="첫 장면에 함께 있는 인물을 골라 주세요. 대화를 시작할 때 이 인물들의 카드를 먼저 불러와요"
        action={
          <span className="text-xs tabular-nums text-muted-foreground">
            {present.size}/{members.length}
          </span>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {members.map((m) => {
            const on = present.has(m.id);
            const image = m.imageId ? draft.images.find((img) => img.id === m.imageId) : undefined;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => toggle(m.id)}
                aria-pressed={on}
                className={cn(
                  "flex h-9 max-w-full items-center gap-1.5 rounded-full border pl-1 pr-3 text-sm transition-colors",
                  on ? "border-primary bg-primary/10 font-medium text-foreground" : "border-border text-muted-foreground hover:bg-accent/50",
                )}
              >
                <span className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {image ? <img src={image.url} alt="" className="size-full object-cover" /> : <UserRound className="size-3.5" />}
                </span>
                <span className="truncate">{m.name.trim()}</span>
              </button>
            );
          })}
        </div>
      </Field>

      <Field
        label="첫 대사 화자"
        htmlFor={`scenario-speaker-${scenario.id}`}
        description={
          speakerOptions.length
            ? "첫 대사를 말하는 인물이에요. 고르면 첫 대사 말풍선에 그 인물의 이름과 얼굴이 보여요"
            : "첫 대사를 말하는 인물이에요. 위에서 시작 장면 등장인물을 고르면 그 인물도 고를 수 있어요"
        }
      >
        <Select value={speaker?.id ?? MAIN_SPEAKER} onValueChange={setSpeaker}>
          <SelectTrigger id={`scenario-speaker-${scenario.id}`} className="w-full data-[size=default]:h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value={MAIN_SPEAKER}>{mainLabel}</SelectItem>
            {speakerOptions.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name.trim()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
