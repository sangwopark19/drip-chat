"use client";

import { useMemo } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { StatusWindowPanel } from "@/components/chat/status-window-panel";
import { creatorCommands, publicCommands } from "@/lib/chat-commands";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { fillPlaceholders } from "@/lib/chat-format";
import {
  initialStatusWindow,
  STATUS_WINDOW_DEFAULT_TITLE,
  STATUS_WINDOW_LABEL_FORBIDDEN,
  STATUS_WINDOW_LIMITS,
  STATUS_WINDOW_NOTE,
  STATUS_WINDOW_SOURCE_LABELS,
  STATUS_WINDOW_SOURCES,
  isStatusWindowSource,
  statusWindowKey,
  statusWindowKeyId,
  statusWindowDisplay,
  statusWindowStartValue,
} from "@/lib/status-window";
import { cn } from "@/lib/utils";
import { scenarioStart } from "@/lib/validation/character";
import {
  defaultStatusFields,
  newStatusFieldId,
  STATUS_WINDOW_NAME_REQUIRED,
  type DraftStatusWindow,
} from "@/lib/validation/status-window";
import { InfoTip } from "./field";
import { StatusButtonGroupsEditor, StatusTemplateEditor } from "./status-window-design";
import type { TabProps } from "./types";

/*
 * 「고정 상태창」 카드 (캐릭터 설정 탭): 대화 화면의 마지막 답변 아래에 보여 줄 항목(날짜·시간·호감도 …)을 제작자가 정한다.
 * 켜 두면 AI가 답변마다 값을 채우고(lib/status-window.ts), 값은 답변 하나에 모두 합쳐 300자까지다.
 * 설정은 초안의 chatSettings.statusWindow에 둔다. 꺼져 있고 내용이 없으면 키를 아예 두지 않는다.
 * 항목마다 시작 값을 직접 적거나, 대화를 시작한 시작 설정의 날짜·시간·장소에서 가져오게 고른다(source). 가져오게 고른 항목의
 * 적은 값은 그 시작 설정에 값이 없을 때만 쓴다. 미리보기는 기본 시작 설정(첫 번째)으로 보여 준다.
 * 아래에 단축어 버튼 묶음과 HTML로 꾸미기 칸이 있다(status-window-design.tsx). 둘 다 화면에만 쓰고 AI 지시는 바뀌지 않는다.
 */

type DraftField = DraftStatusWindow["fields"][number];
type FieldText = "label" | "hint" | "initial";

const LIMITS = STATUS_WINDOW_LIMITS;
const FORBIDDEN_ALL = new RegExp(STATUS_WINDOW_LABEL_FORBIDDEN.source, "g");
const PLACEHOLDER_TIP = "값 규칙과 시작 값에 {{char}}를 쓰면 캐릭터의 이름으로, {{user}}를 쓰면 유저의 이름으로 바뀌어요.";
const EMPTY: DraftStatusWindow = { enabled: false, fields: [] };
/** Radix Select는 빈 값을 받지 않는다 */
const MANUAL = "manual";

/** 늘 같은 키 순서로, 빈 제목·값 규칙·시작 값은 빼고 만든다. 꺼져 있고 내용이 없으면 undefined (쓰다 만 빈 버튼 묶음은 남긴다) */
function tidy(window: DraftStatusWindow): DraftStatusWindow | undefined {
  const fields = window.fields.map((field) => ({
    id: field.id,
    label: field.label,
    ...(field.hint ? { hint: field.hint } : {}),
    ...(field.initial ? { initial: field.initial } : {}),
    ...(field.source ? { source: field.source } : {}),
  }));
  const buttons = window.buttons?.length ? window.buttons : undefined;
  const template = window.template ? window.template : undefined;
  if (!window.enabled && !window.title && !fields.length && !buttons && !template) return undefined;
  return {
    enabled: window.enabled,
    ...(window.title ? { title: window.title } : {}),
    fields,
    ...(buttons ? { buttons } : {}),
    ...(template ? { template } : {}),
  };
}

export function StatusWindowCard({ draft, update, problems, allowDesign = true }: TabProps & { allowDesign?: boolean }) {
  const config = draft.chatSettings.statusWindow ?? EMPTY;
  const { enabled, fields } = config;
  const full = fields.length >= LIMITS.fields;
  const charName = draft.name.trim() || "캐릭터";

  const patch = (change: (window: DraftStatusWindow) => DraftStatusWindow) =>
    update((d) => {
      const rest = { ...d.chatSettings };
      delete rest.statusWindow;
      const next = tidy(change(d.chatSettings.statusWindow ?? EMPTY));
      return { chatSettings: next ? { ...rest, statusWindow: next } : rest };
    });

  const setField = (id: string, key: FieldText, value: string) =>
    patch((w) => ({ ...w, fields: w.fields.map((f) => (f.id === id ? { ...f, [key]: value } : f)) }));

  const move = (index: number, by: -1 | 1) =>
    patch((w) => {
      const to = index + by;
      if (to < 0 || to >= w.fields.length) return w;
      const next = [...w.fields];
      [next[index], next[to]] = [next[to], next[index]];
      return { ...w, fields: next };
    });

  // 처음 켜면 날짜·시간 항목을 넣어 둔다 (바로 고치거나 지울 수 있다).
  const toggle = (on: boolean) => patch((w) => ({ ...w, enabled: on, fields: on && !w.fields.length ? defaultStatusFields() : w.fields }));

  const setSource = (id: string, value: string) =>
    patch((w) => ({
      ...w,
      fields: w.fields.map((f) => {
        if (f.id !== id) return f;
        const next = { ...f };
        delete next.source;
        return isStatusWindowSource(value) ? { ...next, source: value } : next;
      }),
    }));

  const addField = () =>
    patch((w) =>
      w.fields.length >= LIMITS.fields ? w : { ...w, fields: [...w.fields, { id: newStatusFieldId(w.fields.map((f) => f.id)), label: "" }] },
    );

  // 미리보기: 대화 화면과 같은 패널에 시작 값을 넣어 보여 준다. 시작 설정에서 가져오는 항목은 기본 시작 설정의 값으로 보여 준다.
  const firstScenario = draft.scenarios[0];
  const defaultStart = useMemo(
    () => (firstScenario ? scenarioStart(firstScenario, draft.details) : null),
    [firstScenario, draft.details],
  );
  const usesStart = fields.some((field) => field.source);
  // 이 작품 단축어: 미리보기·버튼 묶음은 대화와 같은 기준(이름·AI 지시를 채운 것)으로 고른다.
  const commands = useMemo(() => publicCommands(creatorCommands(draft.chatSettings)), [draft.chatSettings]);
  const preview = useMemo(
    () =>
      statusWindowDisplay(
        { ...config, enabled: true },
        { fill: (t) => fillPlaceholders(t, { user: "유저", char: charName }), start: defaultStart, commands },
      ),
    [config, charName, defaultStart, commands],
  );
  const previewValues = useMemo(() => (preview ? initialStatusWindow(preview) : {}), [preview]);

  const keyOf = (field: DraftField) => statusWindowKeyId(statusWindowKey(field.label));
  const duplicated = (field: DraftField, index: number) => {
    const key = keyOf(field);
    return Boolean(key) && fields.some((other, i) => i < index && keyOf(other) === key);
  };
  const nameRequired = problems.some((p) => p.message === STATUS_WINDOW_NAME_REQUIRED);
  const initialChars = fields.reduce((sum, field) => sum + [...(field.initial ?? "").trim()].length, 0);

  return (
    <section aria-labelledby="status-window-heading" className="rounded-2xl border border-border bg-card/60">
      <div className="flex items-start justify-between gap-4 px-4 py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-1">
            <Label id="status-window-heading" htmlFor="status-window-enabled" className="text-[15px] font-semibold">
              고정 상태창
            </Label>
            <InfoTip>
              {
                "AI가 답변 끝에 값만 따로 적고, 그 글은 본문에 보이지 않아요. 상태창을 켜도 독자가 내는 값은 같아요.\n프롬프트로 직접 만든 마크다운 상태창(표·코드 블록)은 지금처럼 본문에 그대로 보여요."
              }
            </InfoTip>
          </span>
          <p className="text-xs leading-relaxed text-muted-foreground">
            날짜·시간·호감도처럼 이야기에 따라 바뀌는 값을 기본으로 마지막 답변 아래에 보여 줘요. 독자가 방마다 상단에 고정할 수도 있어요. {STATUS_WINDOW_NOTE}
          </p>
        </div>
        <Switch id="status-window-enabled" checked={enabled} onCheckedChange={toggle} />
      </div>

      {enabled && (
        <div className="flex flex-col gap-5 border-t border-border px-4 pb-4 pt-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="status-window-title" className="text-sm font-semibold">
              상태창 제목
            </Label>
            <Input
              id="status-window-title"
              value={config.title ?? ""}
              maxLength={LIMITS.title}
              onChange={(e) => patch((w) => ({ ...w, title: e.target.value }))}
              placeholder={STATUS_WINDOW_DEFAULT_TITLE}
              className="h-10"
            />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-sm font-semibold">
                항목
                <InfoTip>{PLACEHOLDER_TIP}</InfoTip>
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {fields.length}/{LIMITS.fields}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              값 규칙에는 AI가 지킬 형식을 적어요(예: 0~100 숫자). 시작 값은 첫 장면에 보여 주고, 비워 두면 첫 답변부터 채워져요.
              날짜·시간·장소는 시작 설정에서 가져오면 시작 설정마다 맞는 값으로 시작해요.
            </p>
            <ol className="flex flex-col gap-2">
              {fields.map((field, index) => {
                const number = index + 1;
                const same = duplicated(field, index);
                const missing = nameRequired && !field.label.trim() && Boolean(field.hint?.trim() || field.initial?.trim() || field.source);
                const fromStart = field.source ? statusWindowStartValue(field.source, defaultStart) : "";
                return (
                  <li key={field.id} className="flex flex-col gap-2.5 rounded-xl border border-border px-3 py-3">
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-medium text-muted-foreground">항목 {number}</span>
                      <div className="ml-auto flex items-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => move(index, -1)}
                          disabled={index === 0}
                          aria-label={`항목 ${number} 위로 옮기기`}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => move(index, 1)}
                          disabled={index === fields.length - 1}
                          aria-label={`항목 ${number} 아래로 옮기기`}
                        >
                          <ArrowDown />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => patch((w) => ({ ...w, fields: w.fields.filter((f) => f.id !== field.id) }))}
                          aria-label={`항목 ${number} 삭제`}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor={`status-field-label-${field.id}`} className="text-xs text-muted-foreground">
                          이름
                        </Label>
                        <Input
                          id={`status-field-label-${field.id}`}
                          value={field.label}
                          maxLength={LIMITS.label}
                          onChange={(e) => setField(field.id, "label", e.target.value.replace(FORBIDDEN_ALL, ""))}
                          placeholder="예: 호감도"
                          aria-invalid={same || missing || undefined}
                          aria-describedby={same || missing ? `status-field-error-${field.id}` : undefined}
                          className="h-10"
                        />
                      </div>
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor={`status-field-source-${field.id}`} className="text-xs text-muted-foreground">
                          시작 값 (선택)
                        </Label>
                        <Select value={field.source ?? MANUAL} onValueChange={(value) => setSource(field.id, value)}>
                          <SelectTrigger
                            id={`status-field-source-${field.id}`}
                            aria-label={`항목 ${number} 시작 값 가져오기`}
                            className="w-full data-[size=default]:h-10"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent position="popper">
                            <SelectItem value={MANUAL}>직접 입력</SelectItem>
                            {STATUS_WINDOW_SOURCES.map((source) => (
                              <SelectItem key={source} value={source}>
                                {STATUS_WINDOW_SOURCE_LABELS[source]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Input
                          id={`status-field-initial-${field.id}`}
                          value={field.initial ?? ""}
                          maxLength={LIMITS.initial}
                          onChange={(e) => setField(field.id, "initial", e.target.value)}
                          placeholder={field.source ? "시작 설정에 값이 없을 때 쓸 값" : "예: 30"}
                          aria-label={field.source ? `항목 ${number} 시작 설정에 값이 없을 때 쓸 시작 값` : `항목 ${number} 시작 값`}
                          className="h-10"
                        />
                        {field.source && (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {fromStart ? `시작 설정마다 바뀌어요. 기본 시작 설정: ${fromStart}` : "기본 시작 설정에는 이 값이 없어서 위에 적은 값을 써요."}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <Label htmlFor={`status-field-hint-${field.id}`} className="text-xs text-muted-foreground">
                        값 규칙 (선택)
                      </Label>
                      <Input
                        id={`status-field-hint-${field.id}`}
                        value={field.hint ?? ""}
                        maxLength={LIMITS.hint}
                        onChange={(e) => setField(field.id, "hint", e.target.value)}
                        placeholder="예: 0~100 숫자. 대화가 잘 풀리면 조금씩 올라요"
                        className="h-10"
                      />
                    </div>
                    {(same || missing) && (
                      <p id={`status-field-error-${field.id}`} className="text-xs text-destructive">
                        {same ? "다른 항목과 이름이 겹쳐요. 이름을 바꿔 주세요." : "이 항목의 이름을 입력해 주세요."}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
            <Button type="button" variant="outline" onClick={addField} disabled={full} className="h-10 text-sm">
              <Plus /> 항목 추가
            </Button>
            {full && <p className="text-xs text-muted-foreground">항목은 {LIMITS.fields}개까지 만들 수 있어요.</p>}
            {initialChars > LIMITS.values && (
              <p className="text-xs text-destructive">
                시작 값은 모두 합쳐 {LIMITS.values}자까지 입력할 수 있어요. (지금 {initialChars}자)
              </p>
            )}
          </div>

          {allowDesign && <>
          <StatusButtonGroupsEditor groups={config.buttons ?? []} commands={commands} patch={patch} />

          <StatusTemplateEditor
            template={config.template ?? ""}
            fields={fields}
            commands={commands}
            patch={patch}
          />
          </>}

          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">미리보기</span>
            <div className={cn("overflow-hidden rounded-xl border border-border", !preview && "px-3.5 py-3")}>
              {preview ? (
                <StatusWindowPanel statusWindow={preview} values={previewValues} commands={commands} defaultOpen className="rounded-none border-0 bg-transparent" />
              ) : (
                <p className="text-xs text-muted-foreground">항목 이름을 입력하면 대화 화면에 보일 모습을 여기서 볼 수 있어요.</p>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {usesStart ? "시작 설정에서 가져오는 값은 기본 시작 설정으로 보여 줘요. " : ""}
              {preview?.buttons || preview?.design ? "단축어 버튼은 채팅 테스트에서 눌러 볼 수 있어요. " : ""}
              저장하지 않아도 채팅 테스트에서 바로 확인해 볼 수 있어요.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
