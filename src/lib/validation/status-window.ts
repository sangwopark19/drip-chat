import { z } from "zod";
import type { StatusWindowConfig } from "@/db/schema";
import {
  STATUS_WINDOW_BUTTON_LIMITS,
  STATUS_WINDOW_LABEL_FORBIDDEN,
  STATUS_WINDOW_LIMITS,
  STATUS_WINDOW_SOURCES,
  statusWindowKey,
  statusWindowKeyId,
  suggestedStatusSource,
} from "@/lib/status-window";
import { CREATOR_COMMAND_LIMITS } from "@/lib/chat-commands";
import { STATUS_TEMPLATE_LIMITS } from "@/lib/status-template";

/*
 * 고정 상태창 설정 검증 (캐릭터 초안 chatSettings.statusWindow). 제작 화면과 서버 저장이 같은 규칙을 쓴다.
 * - 스키마(임시 저장에도 적용): 글자 수·항목 수, 이름에 쓸 수 없는 글자, 겹치는 이름, 시작 값 합계.
 * - 등록할 때만(statusWindowRequirements): 켜 두었으면 이름 있는 항목이 하나 이상, 내용을 쓴 줄에는 이름이 있어야 한다.
 * 이름·값 규칙·시작 값이 모두 빈 줄은 저장할 때 버린다(로어북의 빈 항목과 같다). 시작 값 출처만 고른 줄도 내용이 있는 줄로 본다.
 * 시작 값 출처(source)는 없으면 직접 입력이다. 모르는 값은 직접 입력으로 읽는다(저장된 설정을 통째로 버리지 않게).
 * 단축어 버튼 묶음(buttons)은 이름·단축어 id만 보고(지운 단축어는 화면이 뺀다, statusWindowDisplay), 단축어를 하나도 고르지 않은 묶음은 저장할 때 버린다.
 * HTML 디자인(template)은 글자 수만 본다. 무엇을 그릴지는 화면이 허용 목록으로 다시 거른다(lib/status-template.ts).
 */

const LIMITS = STATUS_WINDOW_LIMITS;

/** 등록 검사 문구 (제작 화면이 해당 항목을 표시할 때도 쓴다) */
export const STATUS_WINDOW_FIELD_REQUIRED = "고정 상태창을 켜려면 항목을 하나 이상 입력해 주세요";
export const STATUS_WINDOW_NAME_REQUIRED = "상태창 항목 이름을 입력해 주세요";
const tooLong = (label: string, max: number) => `${label}: 최대 ${max}자까지 입력할 수 있어요`;

const fieldSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{1,16}$/, "상태창 항목을 지우고 다시 추가해 주세요"),
  label: z
    .string()
    .trim()
    .max(LIMITS.label, tooLong("상태창 항목 이름", LIMITS.label))
    .refine((label) => !STATUS_WINDOW_LABEL_FORBIDDEN.test(label), "상태창 항목 이름에는 따옴표와 = < > / \\ { } 를 쓸 수 없어요"),
  hint: z.string().trim().max(LIMITS.hint, tooLong("상태창 값 규칙", LIMITS.hint)).optional(),
  initial: z.string().trim().max(LIMITS.initial, tooLong("상태창 시작 값", LIMITS.initial)).optional(),
  source: z.enum(STATUS_WINDOW_SOURCES).optional().catch(undefined),
});

const isBlankRow = (field: { label: string; hint?: string; initial?: string; source?: string }) =>
  !field.label && !field.hint && !field.initial && !field.source;

const buttonGroupSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{1,16}$/, "단축어 버튼 묶음을 지우고 다시 추가해 주세요"),
  label: z.string().trim().max(STATUS_WINDOW_BUTTON_LIMITS.label, tooLong("단축어 버튼 묶음 이름", STATUS_WINDOW_BUTTON_LIMITS.label)).optional(),
  commands: z.array(z.string().min(1).max(64)).max(CREATOR_COMMAND_LIMITS.count, `묶음마다 단축어는 ${CREATOR_COMMAND_LIMITS.count}개까지 넣을 수 있어요`),
});

export const statusWindowSchema = z
  .object({
    enabled: z.boolean(),
    title: z.string().trim().max(LIMITS.title, tooLong("상태창 제목", LIMITS.title)).optional(),
    fields: z.array(fieldSchema).max(LIMITS.fields, `상태창 항목은 ${LIMITS.fields}개까지 만들 수 있어요`),
    buttons: z
      .array(buttonGroupSchema)
      .max(STATUS_WINDOW_BUTTON_LIMITS.groups, `단축어 버튼 묶음은 ${STATUS_WINDOW_BUTTON_LIMITS.groups}개까지 만들 수 있어요`)
      .optional(),
    template: z
      .string()
      .max(STATUS_TEMPLATE_LIMITS.chars, `상태창 HTML은 ${STATUS_TEMPLATE_LIMITS.chars.toLocaleString()}자까지 입력할 수 있어요`)
      .optional(),
  })
  .superRefine((window, ctx) => {
    const keys = new Set<string>();
    const ids = new Set<string>();
    window.fields.forEach((field, index) => {
      if (isBlankRow(field)) return;
      if (ids.has(field.id)) ctx.addIssue({ code: "custom", path: ["fields", index, "id"], message: "상태창 항목을 지우고 다시 추가해 주세요" });
      ids.add(field.id);
      // 띄어쓰기·대소문자만 다른 이름도 같은 이름으로 본다 (AI가 쓴 태그에서 구분할 수 없다).
      const key = statusWindowKeyId(statusWindowKey(field.label));
      if (!key) return;
      if (keys.has(key)) ctx.addIssue({ code: "custom", path: ["fields", index, "label"], message: `상태창 항목 이름이 겹쳐요: ${field.label}` });
      keys.add(key);
    });
    const initialChars = window.fields.reduce((sum, field) => sum + [...(field.initial ?? "")].length, 0);
    if (initialChars > LIMITS.values) {
      ctx.addIssue({ code: "custom", path: ["fields"], message: `상태창 시작 값은 모두 합쳐 ${LIMITS.values}자까지 입력할 수 있어요` });
    }
  })
  .transform((window) => ({ ...window, fields: window.fields.filter((field) => !isBlankRow(field)) }));

/** 저장할 단축어 버튼 묶음: 단축어를 고른 묶음만, 겹친 단축어는 한 번만 */
function storedButtons(groups: DraftStatusWindow["buttons"]) {
  const out = (groups ?? []).flatMap((group) => {
    const commands = [...new Set(group.commands)];
    if (!commands.length) return [];
    const label = group.label?.trim();
    return [{ id: group.id, ...(label ? { label } : {}), commands }];
  });
  return out.length ? out : undefined;
}

export type DraftStatusWindow = z.infer<typeof statusWindowSchema>;

/** 등록(공개) 전에 채워야 하는 것. 꺼져 있으면 확인하지 않는다 */
export function statusWindowRequirements(window: DraftStatusWindow | null | undefined): string[] {
  if (!window?.enabled) return [];
  const rows = window.fields.filter((field) => !isBlankRow(field));
  const named = rows.filter((field) => statusWindowKeyId(statusWindowKey(field.label)));
  if (!named.length) return [STATUS_WINDOW_FIELD_REQUIRED];
  return named.length < rows.length ? [STATUS_WINDOW_NAME_REQUIRED] : [];
}

/**
 * 저장할 모양: 늘 같은 키 순서로, 빈 제목·값 규칙·시작 값은 빼고 만든다 (수정 등록의 바뀐 항목 비교가 JSON 문자열을 본다).
 * 꺼져 있고 항목도 없으면 설정을 아예 남기지 않는다.
 */
export function storedStatusWindow(window: DraftStatusWindow | null | undefined): StatusWindowConfig | undefined {
  if (!window) return undefined;
  const fields = window.fields
    .filter((field) => !isBlankRow(field))
    .map((field) => ({
      id: field.id,
      label: field.label,
      ...(field.hint ? { hint: field.hint } : {}),
      ...(field.initial ? { initial: field.initial } : {}),
      ...(field.source ? { source: field.source } : {}),
    }));
  const buttons = storedButtons(window.buttons);
  const template = window.template?.trim() ? window.template : undefined;
  if (!window.enabled && !fields.length && !buttons && !template) return undefined;
  return {
    enabled: window.enabled,
    ...(window.title ? { title: window.title } : {}),
    fields,
    ...(buttons ? { buttons } : {}),
    ...(template ? { template } : {}),
  };
}

/** 단축어 버튼 묶음에서 지금 없는 단축어 id를 뺀다 (저장할 때, 단축어를 지운 뒤 남은 id를 버린다). 비게 된 묶음도 뺀다 */
export function withKnownCommands(window: StatusWindowConfig | undefined, commandIds: ReadonlySet<string>): StatusWindowConfig | undefined {
  if (!window?.buttons) return window;
  const buttons = window.buttons
    .map((group) => ({ ...group, commands: group.commands.filter((id) => commandIds.has(id)) }))
    .filter((group) => group.commands.length);
  const rest = { ...window };
  delete rest.buttons;
  return buttons.length ? { ...rest, buttons } : rest;
}

/** 저장된 값·불러온 값(형식이 오래됐거나 깨졌을 수 있다)을 초안으로. 읽을 수 없으면 undefined */
export function statusWindowFrom(value: unknown): DraftStatusWindow | undefined {
  const parsed = statusWindowSchema.safeParse(value);
  return parsed.success ? storedStatusWindow(parsed.data) : undefined;
}

/** 새 항목 ID (영문·숫자 8자, 이미 쓴 ID와 겹치지 않게) */
export function newStatusFieldId(taken: Iterable<string> = []) {
  const used = new Set(taken);
  for (;;) {
    const id = `f${Math.random().toString(36).slice(2, 9).padEnd(7, "0")}`;
    if (!used.has(id)) return id;
  }
}

/**
 * 처음 켰을 때 넣어 두는 항목: 날짜·시간 (제작자가 바로 고치거나 지울 수 있다).
 * 시작 값은 대화를 시작한 시작 설정의 날짜·시간에서 가져오게 미리 골라 둔다(suggestedStatusSource).
 */
export function defaultStatusFields(): DraftStatusWindow["fields"] {
  const day = newStatusFieldId();
  return [
    { id: day, label: "날짜", hint: "M월 D일 요일" },
    { id: newStatusFieldId([day]), label: "시간", hint: "HH:MM (24시간)" },
  ].map((field) => {
    const source = suggestedStatusSource(field.label);
    return source ? { ...field, source } : field;
  });
}
