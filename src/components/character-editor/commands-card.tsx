"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CommandList, commandOptions } from "@/components/chat/command-palette";
import { commandNameProblem, CREATOR_COMMAND_LIMITS, creatorCommands, normalizeCommandName, publicCommands } from "@/lib/chat-commands";
import { CommandTemplateField, TEMPLATE_EXAMPLES } from "./command-template-field";
import { FORMAT_LABEL, REPLY_FORMATS, commandFormat } from "@/lib/reply-layout";
import { cn } from "@/lib/utils";
import { newDraftId, type DraftCommand } from "@/lib/validation/character";
import { ConfirmDialog } from "./confirm-dialog";
import { BoxedTextarea, boxedInputClass, Field, InputBox } from "./field";
import { hasProblem, type TabProps } from "./types";

/*
 * 기타 설정의 '단축어' 카드: 제작자가 작품 전용 /단축어를 만든다 (lib/chat-commands.ts).
 * 독자가 메시지 앞에 /이름을 붙여 보내면 그 답변에만 지시가 더해진다. 지시문은 독자에게 보이지 않는다.
 */

const LIMITS = CREATOR_COMMAND_LIMITS;

const INFO = `독자가 입력창에 /를 치면 '이 작품 단축어'로 보여요.
단축어를 붙여 보낸 그 답변에만 지시가 적용되고, 다음 답변부터는 적용되지 않아요.
지시는 기본 단축어처럼 캐릭터 설정·시작 상황·로어북보다 앞서지 않아요.
지시 내용은 독자에게 보이지 않아요.`;

const EXAMPLE = {
  name: "챕터2",
  description: "2장 '폭풍 전야'로 넘어가요",
  instruction: "2장 '폭풍 전야'로 장면을 넘겨 줘. 시간은 사흘 뒤 밤, 장소는 항구 창고.",
};

export function CommandsCard({ draft, update, problems, allowTemplate = true }: TabProps & { allowTemplate?: boolean }) {
  const commands = draft.chatSettings.commands ?? [];
  const full = commands.length >= LIMITS.count;
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // 독자 "/" 목록 미리보기: 서버와 같은 기준으로 이름·지시를 채운 단축어만 보여 준다.
  const preview = commandOptions(publicCommands(creatorCommands({ commands })), null);

  function setCommands(next: (list: DraftCommand[]) => DraftCommand[]) {
    update((d) => ({ chatSettings: { ...d.chatSettings, commands: next(d.chatSettings.commands ?? []) } }));
  }

  function patch(id: string, value: Partial<DraftCommand>) {
    setCommands((list) => list.map((c) => (c.id === id ? { ...c, ...value } : c)));
  }

  function add() {
    setCommands((list) =>
      list.length >= LIMITS.count ? list : [...list, { id: newDraftId(), name: "", description: "", instruction: "" }],
    );
  }

  function move(index: number, delta: number) {
    setCommands((list) => {
      const to = index + delta;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  }

  return (
    <div id="transfer-command" tabIndex={-1} className="flex flex-col gap-4 rounded-2xl border border-border bg-card/60 p-4">
      <Field
        label="단축어"
        info={INFO}
        description={"독자가 /이름으로 부르면 이번 답변에만 적용할 지시를 정해요\n챕터 이동·엔딩·상태창처럼 작품만의 장치를 만들 수 있어요"}
        action={
          <span className={cn("text-xs tabular-nums text-muted-foreground", full && "text-primary")}>
            {commands.length}/{LIMITS.count}
          </span>
        }
      >
        {commands.length === 0 && (
          <p className="rounded-xl border border-dashed border-border px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
            예) <span className="font-medium text-foreground">/{EXAMPLE.name}</span> → {EXAMPLE.instruction}
          </p>
        )}

        <div className="flex flex-col gap-3" data-track-mask>
          {commands.map((c, index) => {
            const nameProblem = c.name ? commandNameProblem(c.name, commands.slice(0, index).map((o) => o.name)) : null;
            const nameInvalid = Boolean(nameProblem) || hasProblem(problems, "commandName", index);
            const instructionInvalid = hasProblem(problems, "commandInstruction", index) && !c.instruction.trim();
            const title = c.name ? `/${c.name}` : `단축어 ${index + 1}`;
            return (
              <div
                key={c.id}
                className={cn(
                  "flex flex-col gap-3 rounded-xl border p-3",
                  nameInvalid || instructionInvalid ? "border-destructive/70" : "border-border",
                )}
              >
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    aria-label={`${title} 위로 옮기기`}
                  >
                    <ChevronUp />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => move(index, 1)}
                    disabled={index === commands.length - 1}
                    aria-label={`${title} 아래로 옮기기`}
                  >
                    <ChevronDown />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => (c.name || c.description || c.instruction ? setDeleteId(c.id) : setCommands((l) => l.filter((o) => o.id !== c.id)))}
                    aria-label={`${title} 삭제`}
                  >
                    <Trash2 />
                  </Button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`command-name-${c.id}`} className="text-xs font-medium">
                    이름 <span className="text-primary">*</span>
                  </label>
                  <InputBox count={c.name.length} max={LIMITS.name} invalid={nameInvalid}>
                    <div className="flex items-center">
                      <span className="pl-3 pt-2 text-sm text-muted-foreground" aria-hidden>
                        /
                      </span>
                      <input
                        id={`command-name-${c.id}`}
                        value={c.name}
                        maxLength={LIMITS.name}
                        onChange={(e) => patch(c.id, { name: normalizeCommandName(e.target.value) })}
                        placeholder={EXAMPLE.name}
                        aria-invalid={nameInvalid || undefined}
                        aria-describedby={nameProblem ? `command-name-error-${c.id}` : undefined}
                        className={boxedInputClass("pl-0.5")}
                      />
                    </div>
                  </InputBox>
                  {nameProblem ? (
                    <p id={`command-name-error-${c.id}`} className="text-xs text-destructive">
                      {nameProblem}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">한글·영문·숫자만, 띄어쓰기 없이 써 주세요</p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`command-description-${c.id}`} className="text-xs font-medium">
                    설명 <span className="font-normal text-muted-foreground">(독자에게 보여요)</span>
                  </label>
                  <InputBox count={c.description.length} max={LIMITS.description}>
                    <input
                      id={`command-description-${c.id}`}
                      value={c.description}
                      maxLength={LIMITS.description}
                      onChange={(e) => patch(c.id, { description: e.target.value })}
                      placeholder={EXAMPLE.description}
                      className={boxedInputClass()}
                    />
                  </InputBox>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-3 text-sm">
                    출력 양식
                    <select
                      value={c.format ?? "chat"}
                      onChange={(e) => {
                        const format = commandFormat(e.target.value);
                        patch(c.id, { format, ...(format === "custom" && !c.template && { template: TEMPLATE_EXAMPLES[0].html }) });
                      }}
                      className="min-h-10 rounded-lg border border-border bg-background px-3"
                    >
                      {REPLY_FORMATS.filter(f => allowTemplate || f !== "custom").map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
                    </select>
                  </label>
                  {allowTemplate && c.format === "custom" && <CommandTemplateField id={c.id} source={c.template ?? ""} onChange={template => patch(c.id, { template })} />}
                  {c.format && c.format !== "chat" && c.format !== "custom" && (
                    <p className="mb-2 text-xs leading-relaxed text-muted-foreground">
                      {c.format === "board" ? "게시글과 SNS를 제목·본문·댓글로 나눠요." : c.format === "messenger" ? "보낸 사람과 내용을 한 줄씩 보여 줘요." : "일기·편지에 표와 인용문을 쓸 수 있어요."}
                      {" "}인용문은 말풍선이나 음성으로 바꾸지 않아요. 양식이 맞지 않으면 문서로 보여 줘요.
                    </p>
                  )}
                  <label htmlFor={`command-instruction-${c.id}`} className="text-xs font-medium">
                    AI 지시 <span className="text-primary">*</span>{" "}
                    <span className="font-normal text-muted-foreground">(독자에게 보이지 않아요)</span>
                  </label>
                  <InputBox count={c.instruction.length} max={LIMITS.instruction} invalid={instructionInvalid}>
                    <BoxedTextarea
                      id={`command-instruction-${c.id}`}
                      value={c.instruction}
                      maxLength={LIMITS.instruction}
                      onChange={(e) => patch(c.id, { instruction: e.target.value })}
                      placeholder={EXAMPLE.instruction}
                      aria-invalid={instructionInvalid || undefined}
                      className="min-h-20 max-h-60"
                    />
                  </InputBox>
                  <p className="text-xs text-muted-foreground">
                    단축어를 쓴 그 답변에만 적용돼요. {"{{char}}"}·{"{{user}}"}는 캐릭터·독자 이름으로 바뀌어요.
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <Button type="button" variant="outline" onClick={add} disabled={full} className="h-11 text-sm">
          <Plus /> {full ? `단축어는 ${LIMITS.count}개까지 만들 수 있어요` : "단축어 추가"}
        </Button>
      </Field>

      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-muted-foreground">독자 입력창의 / 목록 미리보기</p>
        <CommandList options={preview} className="shadow-none" />
        {preview.every((o) => o.group === "builtin") && (
          <p className="text-xs text-muted-foreground">이름과 AI 지시를 채운 단축어가 기본 단축어 위에 보여요.</p>
        )}
      </div>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="단축어 삭제"
        description={
          <>
            이 단축어를 삭제할까요?
            <br />
            저장하면 독자가 더 쓸 수 없고, 지난 대화에는 이름만 남아요.
          </>
        }
        confirmLabel="삭제"
        destructive
        onConfirm={() => deleteId && setCommands((list) => list.filter((c) => c.id !== deleteId))}
      />
    </div>
  );
}
