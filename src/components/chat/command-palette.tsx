"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Slash } from "lucide-react";
import { toast } from "sonner";
import { parseCommand, type ParsedCommand, type PublicCommand } from "@/lib/chat-commands";
import { SHORTCUTS } from "@/lib/chat-format";
import { cn } from "@/lib/utils";

/*
 * 입력창 단축어(/) 팔레트. 대화방 입력창(chat-input.tsx)과 제작 화면 채팅 테스트(preview-chat.tsx)가 같이 쓴다.
 * 이 작품 단축어(제작자 단축어)를 기본 단축어 위에 보여 주고, 고르면 메시지 맨 앞에 명령을 넣는다(한 메시지에 하나만).
 */

export type CommandOption = {
  /** 메시지에 넣는 명령 (/시간경과, /챕터2) */
  command: string;
  label: string;
  description: string;
  group: "creator" | "builtin";
};

export const COMMAND_GROUP_LABELS: Record<CommandOption["group"], string> = {
  creator: "이 작품 단축어",
  builtin: "기본 단축어",
};

/** "/" 목록에 보여 줄 단축어. query가 null이면 전체, 아니면 이름·라벨에 query가 든 것만 */
export function commandOptions(commands: readonly PublicCommand[], query: string | null): CommandOption[] {
  const creator: CommandOption[] = commands
    .filter((c) => !c.retired)
    .map((c) => ({ command: `/${c.name}`, label: c.name, description: c.description, group: "creator" }));
  const builtin: CommandOption[] = SHORTCUTS.map((s) => ({ command: s.command, label: s.label, description: s.description, group: "builtin" }));
  const all = [...creator, ...builtin];
  if (!query) return all;
  return all.filter((o) => o.command.slice(1).toLowerCase().includes(query) || o.label.toLowerCase().includes(query));
}

/** 단축어 목록 (그룹 제목 + 항목). 제작 화면의 미리보기도 같은 모양을 쓴다 */
export function CommandList({
  options,
  activeIndex,
  onChoose,
  className,
}: {
  options: CommandOption[];
  activeIndex?: number;
  onChoose?: (option: CommandOption) => void;
  className?: string;
}) {
  const grouped = options.some((o) => o.group === "creator");
  const scrollRef = useRef<HTMLDivElement>(null);
  // 키보드로 고른 항목이 목록 밖에 있으면 목록만 스크롤한다 (페이지는 움직이지 않는다).
  useEffect(() => {
    const box = scrollRef.current;
    const item = activeIndex === undefined ? null : box?.querySelectorAll<HTMLElement>("[role=option]")[activeIndex];
    if (!box || !item) return;
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = item.offsetTop + item.offsetHeight - box.clientHeight;
  }, [activeIndex]);
  return (
    <div role="listbox" aria-label="단축어" className={cn("overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-lg", className)}>
      <p className="px-2.5 pb-1 pt-1.5 text-[11px] text-muted-foreground">단축어 · 한 메시지에 하나만 쓸 수 있어요</p>
      <div ref={scrollRef} className="relative max-h-72 overflow-y-auto">
        {options.map((o, i) => (
          <div key={o.command}>
            {grouped && options[i - 1]?.group !== o.group && (
              <p className="px-2.5 pb-0.5 pt-2 text-[11px] font-semibold text-primary">{COMMAND_GROUP_LABELS[o.group]}</p>
            )}
            <button
              type="button"
              role="option"
              aria-selected={i === activeIndex}
              tabIndex={onChoose ? undefined : -1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChoose?.(o)}
              className={cn(
                "flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left",
                i === activeIndex ? "bg-accent" : onChoose && "hover:bg-accent/60",
                !onChoose && "cursor-default",
              )}
            >
              <span className="text-sm font-medium">
                {o.label} <span className="ml-1 text-xs font-normal text-muted-foreground">{o.command}</span>
              </span>
              {o.description && <span className="text-xs text-muted-foreground">{o.description}</span>}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 입력 맨 앞의 단축어 표시 ("○○ 단축어가 이번 답변에 적용돼요") */
export function CommandNotice({ command }: { command: ParsedCommand | null }) {
  if (!command) return null;
  return (
    <div className="flex items-center gap-1.5 px-1 text-[11px] text-primary">
      <Slash className="size-3" /> {command.label} 단축어가 이번 답변에 적용돼요
    </div>
  );
}

/** 보낸 메시지의 단축어 칩 */
export function CommandChip({ label }: { label: string }) {
  return (
    <span className="inline-flex w-fit items-center gap-1 rounded-full bg-background/70 px-2 py-0.5 text-[11px] font-medium text-primary">
      <Slash className="size-3" />
      {label}
    </span>
  );
}

/**
 * 입력창의 단축어 팔레트 상태. 입력 맨 앞이 "/"로 시작하고 아직 단축어를 고르지 않았으면 목록을 연다.
 * onKeyDown이 true를 돌려주면 팔레트가 키를 처리한 것이다.
 */
export function useCommandPalette({
  input,
  setInput,
  commands,
  disabled,
  textareaRef,
}: {
  input: string;
  setInput: (value: string) => void;
  commands: readonly PublicCommand[];
  disabled: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  /** 단축어 버튼으로 연 팔레트 (입력과 상관없이 전체 목록) */
  const [forced, setForced] = useState(false);

  // 지난 메시지 칩에만 쓰는 지운·이름 바뀐 단축어(retired)는 입력에서 단축어로 보지 않는다 (서버도 지시를 주지 않는다).
  const active = commands.filter((c) => !c.retired);
  const typed = input.trimStart();
  const parsed = parseCommand(input, active);
  const current = parsed.command;
  const query = !current && typed.startsWith("/") && !/\s/.test(typed) ? typed.slice(1).toLowerCase() : null;
  const options = forced ? commandOptions(active, null) : query === null ? [] : commandOptions(active, query);
  const open = (forced || !dismissed) && options.length > 0 && !disabled;

  const choose = (option: CommandOption) => {
    // 한 메시지에 단축어는 하나만: 이미 쓴 단축어나 입력 중인 "/..."를 바꿔 끼운다.
    const body = current ? parsed.rest : typed.startsWith("/") && !/\s/.test(typed) ? "" : input.trim();
    setInput(`${option.command} ${body}`.trimEnd() + " ");
    setIndex(0);
    setForced(false);
    textareaRef.current?.focus();
  };

  const openPalette = () => {
    if (current) return void toast.message("단축어는 한 메시지에 하나만 쓸 수 있어요", { description: "입력 맨 앞의 단축어를 지우고 다시 골라 주세요." });
    setIndex(0);
    setForced(true);
    textareaRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return false;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => (i + 1) % options.length);
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => (i - 1 + options.length) % options.length);
      return true;
    }
    if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
      e.preventDefault();
      choose(options[Math.min(index, options.length - 1)]);
      return true;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setForced(false);
      setDismissed(true);
      return true;
    }
    return false;
  };

  /** 입력이 바뀌면 닫았던 팔레트를 다시 열 수 있게 한다 */
  const onInputChange = () => {
    setDismissed(false);
    setForced(false);
    setIndex(0);
  };

  return {
    current,
    multiple: parsed.multiple,
    open,
    list: open ? (
      <CommandList options={options} activeIndex={index} onChoose={choose} className="absolute inset-x-0 bottom-full mb-2" />
    ) : null,
    openPalette,
    onKeyDown,
    onInputChange,
    onBlur: () => setForced(false),
  };
}
