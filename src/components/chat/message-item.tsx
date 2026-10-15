"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Copy, GitBranch, MapPin, MoreHorizontal, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AvatarImg } from "@/components/common/avatar-img";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import type { CharacterImage } from "@/db/schema";
import { parseAssistantText } from "@/lib/chat-format";
import { cn } from "@/lib/utils";
import { MessageBody } from "./message-body";

export function findEmotionImage(images: CharacterImage[], emotion?: string) {
  if (!emotion || images.length < 2) return undefined;
  const key = emotion.trim().toLowerCase();
  return (
    images.find((i) => i.emotion.trim().toLowerCase() === key) ??
    images.find((i) => i.emotion.trim().toLowerCase() === key.split(/[-_ ]/)[0])
  );
}

type Props = {
  role: "user" | "assistant";
  text: string;
  characterName: string;
  avatarUrl?: string;
  images: CharacterImage[];
  textSizeClass: string;
  streaming: boolean;
  busy: boolean;
  isLast: boolean;
  variants: string[];
  onRegenerate: () => void;
  onEdit: (text: string) => Promise<void>;
  onDeleteFrom: () => void;
  onBranch: () => void;
  onSelectVariant: (index: number) => void;
};

export function MessageItem(props: Props) {
  const { role, text, streaming, busy, isLast, variants } = props;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const parsed = role === "assistant" ? parseAssistantText(text) : { meta: {}, body: text };
  const emotionImage = role === "assistant" ? findEmotionImage(props.images, parsed.meta.emotion) : undefined;
  const variantIndex = variants.lastIndexOf(text);

  const startEdit = () => {
    setDraft(role === "assistant" ? parsed.body : text);
    setEditing(true);
  };
  const saveEdit = async () => {
    const statusLine = role === "assistant" ? text.slice(0, text.length - parsed.body.length) : "";
    await props.onEdit(`${statusLine}${draft.trim()}`);
    setEditing(false);
  };

  const actions = !streaming && (
    <div className={cn("flex items-center gap-0.5", role === "user" && "justify-end")}>
      {role === "assistant" && variants.length > 1 && (
        <div className="mr-1 flex items-center text-xs text-muted-foreground">
          <button
            type="button"
            className="rounded p-1 hover:bg-accent disabled:opacity-30"
            disabled={busy || variantIndex <= 0}
            onClick={() => props.onSelectVariant(variantIndex - 1)}
            aria-label="이전 답변"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="tabular-nums">
            {Math.max(variantIndex, 0) + 1}/{variants.length}
          </span>
          <button
            type="button"
            className="rounded p-1 hover:bg-accent disabled:opacity-30"
            disabled={busy || variantIndex < 0 || variantIndex >= variants.length - 1}
            onClick={() => props.onSelectVariant(variantIndex + 1)}
            aria-label="다음 답변"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
      {role === "assistant" && isLast && (
        <Button variant="ghost" size="icon" className="size-7" disabled={busy} onClick={props.onRegenerate} aria-label="다시 생성">
          <RefreshCw className="size-3.5" />
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7" disabled={busy} aria-label="메시지 메뉴">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={role === "user" ? "end" : "start"}>
          <DropdownMenuItem
            onSelect={() => {
              navigator.clipboard.writeText(parsed.body).then(() => toast.success("복사했어요"));
            }}
          >
            <Copy /> 복사
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={startEdit}>
            <Pencil /> 수정
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={props.onBranch}>
            <GitBranch /> 여기서 새 대화방으로 분기
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={props.onDeleteFrom}>
            <Trash2 /> 여기부터 삭제
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  const editor = (
    <div className="flex w-full flex-col gap-2">
      <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="min-h-32 text-sm" autoFocus />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
          취소
        </Button>
        <Button size="sm" onClick={saveEdit} disabled={!draft.trim()}>
          저장
        </Button>
      </div>
    </div>
  );

  if (role === "user") {
    return (
      <div className="group flex flex-col items-end gap-1">
        {editing ? (
          editor
        ) : (
          <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-primary/15 px-4 py-2.5 ring-1 ring-primary/25">
            <MessageBody text={text} className={props.textSizeClass} />
          </div>
        )}
        <div className="opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">{!editing && actions}</div>
      </div>
    );
  }

  return (
    <div className="group flex gap-3">
      <AvatarImg src={props.avatarUrl} name={props.characterName} className="mt-0.5 size-9" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{props.characterName}</span>
          {(parsed.meta.date || parsed.meta.location) && (
            <span className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              <MapPin className="size-3" />
              {[parsed.meta.date, parsed.meta.location].filter(Boolean).join(" · ")}
            </span>
          )}
        </div>
        {emotionImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={emotionImage.url} alt={emotionImage.emotion} className="w-44 rounded-xl object-cover sm:w-56" />
        )}
        {editing ? (
          editor
        ) : (
          <div className="rounded-2xl rounded-tl-md bg-card px-4 py-3 ring-1 ring-border">
            {parsed.body ? (
              <MessageBody text={parsed.body} className={props.textSizeClass} />
            ) : (
              <span className="inline-flex gap-1 py-1">
                <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
                <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
                <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
              </span>
            )}
          </div>
        )}
        <div className={cn("transition", !isLast && "sm:opacity-0 sm:group-hover:opacity-100")}>{!editing && actions}</div>
      </div>
    </div>
  );
}
