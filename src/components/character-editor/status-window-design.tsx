"use client";

import { useMemo, useState } from "react";
import { Plus, Slash, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { commandByName, type PublicCommand } from "@/lib/chat-commands";
import { STATUS_WINDOW_BUTTON_LIMITS, statusWindowKey, statusWindowKeyId } from "@/lib/status-window";
import {
  parseStatusTemplate,
  STATUS_TEMPLATE_LIMITS,
  templateCommands,
  templateIssueText,
  templatePlaceholders,
} from "@/lib/status-template";
import { cn } from "@/lib/utils";
import { newStatusFieldId, type DraftStatusWindow } from "@/lib/validation/status-window";
import { ConfirmDialog } from "./confirm-dialog";
import { InfoTip } from "./field";

/*
 * 고정 상태창 카드(status-window-card.tsx)의 '단축어 버튼'·'HTML로 꾸미기' 칸.
 * - 단축어 버튼: 이 작품 단축어(기타 설정 탭)를 묶음으로 골라 상태창 아래에 버튼으로 붙인다. 누르면 입력창에 그 단축어가 들어간다.
 * - HTML로 꾸미기: 상태창 모양을 HTML로 직접 꾸민다(카미챗 HTML 프로 모드 코드를 붙여 넣을 수 있다). 허용한 태그·속성·스타일만 그리고
 *   나머지는 빼며, 뺀 것과 없는 항목·단축어 이름을 아래에 알린다(lib/status-template.ts).
 */

type Group = NonNullable<DraftStatusWindow["buttons"]>[number];
type Patch = (change: (window: DraftStatusWindow) => DraftStatusWindow) => void;

const LIMITS = STATUS_WINDOW_BUTTON_LIMITS;

export function StatusButtonGroupsEditor({
  groups,
  commands,
  patch,
}: {
  groups: Group[];
  /** 이 작품 단축어 (이름을 채운 것) */
  commands: readonly PublicCommand[];
  patch: Patch;
}) {
  const full = groups.length >= LIMITS.groups;
  const order = new Map(commands.map((c, i) => [c.id, i]));

  const setGroups = (next: (list: Group[]) => Group[]) => patch((w) => ({ ...w, buttons: next(w.buttons ?? []) }));
  const toggle = (groupId: string, commandId: string) =>
    setGroups((list) =>
      list.map((g) => {
        if (g.id !== groupId) return g;
        const has = g.commands.includes(commandId);
        const next = has ? g.commands.filter((id) => id !== commandId) : [...g.commands, commandId];
        // 단축어 목록 순서대로 둔다 (고른 순서와 상관없이 화면 순서가 늘 같게).
        return { ...g, commands: next.sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999)) };
      }),
    );
  const add = () =>
    setGroups((list) => (list.length >= LIMITS.groups ? list : [...list, { id: newStatusFieldId(list.map((g) => g.id)), label: "", commands: [] }]));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-sm font-semibold">
          단축어 버튼 (선택)
          <InfoTip>
            {
              "상태창을 펼치면 고른 단축어가 버튼으로 보여요. 독자가 누르면 입력창에 그 단축어가 들어가고, 보내기를 눌러야 보내져요.\n단축어는 기타 설정 탭의 '단축어'에서 만들어요."
            }
          </InfoTip>
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {groups.length}/{LIMITS.groups}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        독자가 단축어 이름을 몰라도 상태창에서 바로 고를 수 있어요. 기록·이동·시간처럼 묶음으로 나눠 보여 줄 수 있어요.
      </p>
      {commands.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
          아직 이 작품 단축어가 없어요. 기타 설정 탭의 &apos;단축어&apos;에서 이름과 AI 지시를 채우면 여기서 고를 수 있어요.
        </p>
      ) : (
        <>
          <ol className="flex flex-col gap-2">
            {groups.map((group, index) => (
              <li key={group.id} className="flex flex-col gap-2.5 rounded-xl border border-border px-3 py-3">
                <div className="flex items-center gap-2">
                  <Label htmlFor={`status-group-label-${group.id}`} className="sr-only">
                    묶음 {index + 1} 이름
                  </Label>
                  <Input
                    id={`status-group-label-${group.id}`}
                    value={group.label ?? ""}
                    maxLength={LIMITS.label}
                    onChange={(e) => setGroups((list) => list.map((g) => (g.id === group.id ? { ...g, label: e.target.value } : g)))}
                    placeholder={`묶음 ${index + 1} 이름 (예: 기록)`}
                    className="h-9"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setGroups((list) => list.filter((g) => g.id !== group.id))}
                    aria-label={`묶음 ${index + 1} 삭제`}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <div role="group" aria-label={`묶음 ${index + 1}에 넣을 단축어`} className="flex flex-wrap gap-1.5">
                  {commands.map((command) => {
                    const on = group.commands.includes(command.id);
                    return (
                      <button
                        key={command.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(group.id, command.id)}
                        className={cn(
                          "inline-flex h-7 items-center gap-0.5 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Slash className="size-3" aria-hidden />
                        {command.name}
                      </button>
                    );
                  })}
                </div>
                {group.commands.length === 0 && <p className="text-xs text-muted-foreground">넣을 단축어를 골라 주세요. 비어 있는 묶음은 저장하지 않아요.</p>}
              </li>
            ))}
          </ol>
          <Button type="button" variant="outline" onClick={add} disabled={full} className="h-10 text-sm">
            <Plus /> {full ? `묶음은 ${LIMITS.groups}개까지 만들 수 있어요` : "버튼 묶음 추가"}
          </Button>
        </>
      )}
    </div>
  );
}

const GUIDE = [
  ["{{항목 이름}}", "그 항목의 지금 값 (예: {{호감도}}). {{항목|미정}}처럼 쓰면 값이 없을 때 '미정'"],
  ["style 속 {{항목}}", "값의 숫자만 들어가요 (예: width:{{호감도}}% → 막대 그래프)"],
  ['<button data-command="이름">', "누르면 입력창에 그 단축어가 들어가요 (이 작품 단축어·기본 단축어)"],
  ['data-tab="이름"', "나란히 쓴 요소를 탭으로 묶어요"],
  ["<details><summary>", "접고 펼치기"],
  ['<meter value="{{호감도}}" max="100">', "게이지"],
  ["{{char}} · {{user}}", "캐릭터 · 독자 이름"],
  ["<style>@keyframes …</style>", "영문으로 시작하는 효과 이름을 정하고 from·to 또는 0%~100%로 적어요. 최대 8가지 효과, 효과마다 8단계, 단계 간격은 0.5초 이상이에요."],
  ["opacity · transform", "투명도 0~1, 좌우·상하 이동 translateX/Y(±12px), 확대 scale(0.85~1.15), 회전 rotate(±15deg) 중 변형은 단계마다 하나만 써요."],
  ["animation: wave 2s ease-in-out infinite", "한 요소에 하나씩 최대 12곳에 적용해요. 시간은 1~30초, 반복은 1~10회 또는 infinite예요. 기기에서 동작 줄이기를 켜면 멈춰요."],
] as const;

/** 처음 꾸밀 때 넣어 주는 예시: 캐릭터 이름 띠 아래 지금 항목으로 카드 하나(숫자 규칙 항목은 막대), 단축어가 있으면 단축어 탭.
 * 상태창 제목은 위 접기 줄에 이미 보이므로 띠에는 {{char}}를 둔다. */
export function sampleStatusTemplate(fields: readonly { label: string; hint?: string; initial?: string }[], commands: readonly PublicCommand[]) {
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const named = fields.filter((f) => f.label.trim());
  const isNumber = (f: { hint?: string; initial?: string }) => /\d+\s*~\s*\d+/.test(f.hint ?? "") || /^\s*-?\d+\s*$/.test(f.initial ?? "");
  const cell = (f: { label: string; hint?: string; initial?: string }) => {
    const name = f.label.trim();
    if (isNumber(f)) {
      return [
        `    <div style="grid-column:1 / -1">`,
        `      <div style="font-size:11px;opacity:.65">${escape(name)} {{${name}|0}}</div>`,
        `      <div style="height:6px;border-radius:3px;background:#eadfd2;overflow:hidden"><div style="width:{{${name}}}%;height:100%;background:#b85c38"></div></div>`,
        `    </div>`,
      ].join("\n");
    }
    return `    <div><div style="font-size:11px;opacity:.65">${escape(name)}</div><div style="font-weight:600">{{${name}|미정}}</div></div>`;
  };
  const tabs = commands.length > 0;
  return [
    `<style>@keyframes wave { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-3px) } }</style>`,
    `<div style="border:1px solid #e0cdb8;border-radius:12px;overflow:hidden;background:#fdf8f0;color:#3a2418;line-height:1.5">`,
    `  <div style="background:#7a3b2e;color:#fff6ec;padding:8px 14px;font-weight:700;letter-spacing:.04em"><span style="display:inline-block;animation:wave 2s ease-in-out infinite">✦</span> {{char}}</div>`,
    `  <div${tabs ? ' data-tab="상태"' : ""} style="padding:10px 14px;display:grid;grid-template-columns:1fr 1fr;gap:8px 14px">`,
    ...named.map(cell),
    `  </div>`,
    ...(tabs
      ? [
          `  <div data-tab="단축어" style="padding:10px 14px;display:flex;flex-wrap:wrap;gap:6px">`,
          ...commands.map(
            (c) =>
              `    <button data-command="${escape(c.name)}" style="padding:4px 10px;border-radius:999px;border:1px solid #c9a98a;background:#fff;font-size:12px">/${escape(c.name)}</button>`,
          ),
          `  </div>`,
        ]
      : []),
    `</div>`,
  ].join("\n");
}

export function StatusTemplateEditor({
  template,
  fields,
  commands,
  patch,
}: {
  template: string;
  fields: DraftStatusWindow["fields"];
  /** 이 작품 단축어 (이름을 채운 것) */
  commands: readonly PublicCommand[];
  patch: Patch;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const setTemplate = (value: string) => patch((w) => ({ ...w, template: value }));

  // 정리하며 뺀 것·없는 항목 이름·없는 단축어 이름을 알린다.
  const notes = useMemo(() => {
    if (!template.trim()) return [];
    const parsed = parseStatusTemplate(template);
    const keys = new Set(fields.map((f) => statusWindowKeyId(statusWindowKey(f.label))).filter(Boolean));
    const missingFields = templatePlaceholders(parsed.nodes).filter((name) => !keys.has(statusWindowKeyId(statusWindowKey(name))));
    const missingCommands = templateCommands(parsed.nodes).filter((name) => !commandByName(name, commands));
    return [
      ...missingFields.map((name) => `{{${name}}}: 이런 이름의 항목이 없어요. 위 항목 이름과 같게 써 주세요`),
      ...missingCommands.map((name) => `/${name}: 이 작품 단축어에 없어서 버튼이 눌리지 않아요`),
      ...parsed.issues.map(templateIssueText),
    ];
  }, [template, fields, commands]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="status-window-template" className="flex items-center gap-1 text-sm font-semibold">
          HTML로 꾸미기 (선택)
          <InfoTip>
            {
              "펼친 상태창을 직접 만든 HTML 모양으로 보여 줘요. 비워 두면 기본 모양이에요.\n모양은 style 속성으로 적어요. style 태그에는 @keyframes만 쓸 수 있어요. script 태그, class, 이미지·링크·입력칸, url()은 쓸 수 없어서 빼고 보여 줘요.\nAI는 지금처럼 항목 값만 채우고, 꾸며도 독자가 내는 값은 같아요."
            }
          </InfoTip>
        </Label>
        <span className="text-xs tabular-nums text-muted-foreground">
          {template.length.toLocaleString()}/{STATUS_TEMPLATE_LIMITS.chars.toLocaleString()}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        다른 곳에서 만든 HTML 상태창 코드를 붙여 넣고, 값 자리에 {"{{항목 이름}}"}을 넣어 주세요.
      </p>
      <Textarea
        id="status-window-template"
        value={template}
        maxLength={STATUS_TEMPLATE_LIMITS.chars}
        onChange={(e) => setTemplate(e.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={'<div style="padding:12px;border-radius:12px;background:#fdf8f0">\n  호감도 {{호감도}}\n</div>'}
        aria-describedby={notes.length ? "status-window-template-notes" : undefined}
        className="min-h-40 max-h-96 font-mono text-xs leading-relaxed"
      />
      <div className="flex flex-wrap gap-2">
        {!template.trim() ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setTemplate(sampleStatusTemplate(fields, commands))}>
            예시로 시작하기
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
            기본 모양으로 되돌리기
          </Button>
        )}
      </div>
      {notes.length > 0 && (
        <ul id="status-window-template-notes" className="flex flex-col gap-1 rounded-xl bg-muted/60 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          {notes.slice(0, 12).map((note) => (
            <li key={note}>· {note}</li>
          ))}
          {notes.length > 12 && <li>· 그 밖에 {notes.length - 12}건</li>}
        </ul>
      )}
      <details className="rounded-xl border border-border px-3 py-2 text-xs">
        <summary className="cursor-pointer select-none font-medium">쓰는 법</summary>
        <dl className="mt-2 grid gap-x-3 gap-y-1.5 sm:grid-cols-[auto_1fr]">
          {GUIDE.map(([code, text]) => (
            <div key={code} className="contents">
              <dt className="font-mono text-foreground">{code}</dt>
              <dd className="text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      </details>
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="기본 모양으로 되돌리기"
        description="입력한 HTML을 지우고 기본 모양으로 보여 줄까요?"
        confirmLabel="지우기"
        destructive
        onConfirm={() => setTemplate("")}
      />
    </div>
  );
}
