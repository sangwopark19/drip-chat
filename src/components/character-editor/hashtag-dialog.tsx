"use client";

import { useState } from "react";
import { Check, ChevronRight, Search } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CHARACTER_TAGS_MAX } from "@/lib/config";
import { cn } from "@/lib/utils";
import { DRAFT_LIMITS, normalizeTag } from "@/lib/validation/character";
import { Button } from "./button";
import { InfoTip } from "./field";
import { TagRequestDialog } from "./tag-request-dialog";
import { TAP } from "./tap";

/*
 * 해시태그 등록 창 (투킷 hashtag_drawer). 대표 해시태그를 누르면 바로 반영되고,
 * 검색창에 쓰고 Enter를 누르면 커스텀 해시태그로 등록한다. 커스텀 해시태그는 대표 해시태그 앞에 보여 준다.
 */

const TOO_MANY = `해시태그는 최대 ${CHARACTER_TAGS_MAX}개까지만 추가할 수 있습니다.`;

export function HashtagDialog({
  open,
  onOpenChange,
  value,
  onChange,
  primaryTags,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string[];
  onChange: (tags: string[]) => void;
  primaryTags: string[];
}) {
  const [query, setQuery] = useState("");
  const [suggest, setSuggest] = useState({ open: false, key: 0, name: "" });

  const primarySet = new Set(primaryTags);
  const keyword = normalizeTag(query).toLowerCase();
  const matches = (tag: string) => !keyword || tag.toLowerCase().includes(keyword);
  const customTags = value.filter((t) => !primarySet.has(t)).filter(matches);
  const shownPrimary = primaryTags.filter(matches);
  const empty = customTags.length === 0 && shownPrimary.length === 0;

  function toggle(tag: string) {
    if (value.includes(tag)) return onChange(value.filter((t) => t !== tag));
    if (value.length >= CHARACTER_TAGS_MAX) return void toast.error(TOO_MANY);
    onChange([...value, tag]);
  }

  function addFromQuery() {
    const tag = normalizeTag(query);
    if (!tag) return;
    if (value.includes(tag)) toast.info("이미 등록한 해시태그예요");
    else if (value.length >= CHARACTER_TAGS_MAX) return void toast.error(TOO_MANY);
    else onChange([...value, tag]);
    setQuery("");
  }

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) setQuery("");
  }

  return (
    <>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="flex max-h-[88dvh] flex-col gap-4 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1">
              해시태그 등록
              <InfoTip label="해시태그 등록 안내">
                {`대표 해시태그를 누르면 바로 등록돼요.\n원하는 해시태그가 없으면 검색창에 입력하고 Enter를 눌러 직접 등록할 수 있어요. (최대 ${CHARACTER_TAGS_MAX}개, 해시태그당 ${DRAFT_LIMITS.tag}자)`}
              </InfoTip>
            </DialogTitle>
            <DialogDescription className="sr-only">캐릭터에 붙일 해시태그를 고르거나 직접 입력해요</DialogDescription>
          </DialogHeader>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addFromQuery();
                }
              }}
              maxLength={DRAFT_LIMITS.tag + 2}
              placeholder="해시태그를 검색해보세요"
              aria-label="해시태그 검색"
              className="h-11 pl-9"
            />
          </div>

          <div className="-mx-1 min-h-32 flex-1 overflow-y-auto px-1">
            {empty ? (
              <p className="whitespace-pre-line py-10 text-center text-sm leading-relaxed text-muted-foreground">
                {"해시태그가 존재하지 않아요.\n'Enter'를 입력해 커스텀태그를 등록하세요."}
              </p>
            ) : (
              <div className="flex flex-wrap gap-x-2 gap-y-2.5 py-1">
                {customTags.map((tag) => (
                  <TagChip key={`custom-${tag}`} tag={tag} selected custom onClick={() => toggle(tag)} />
                ))}
                {shownPrimary.map((tag) => (
                  <TagChip key={tag} tag={tag} selected={value.includes(tag)} onClick={() => toggle(tag)} />
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSuggest((s) => ({ open: true, key: s.key + 1, name: normalizeTag(query) }))}
            className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 px-3.5 py-3 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <span>
              <b className="font-semibold text-primary">[제안하기]</b> 원하는 해시태그가 없으신가요?
            </span>
            <ChevronRight className="size-4 shrink-0" />
          </button>

          <DialogFooter>
            <Button type="button" onClick={() => close(false)} className="h-11 w-full sm:w-auto">
              완료
              <span className="tabular-nums opacity-80">
                {value.length}/{CHARACTER_TAGS_MAX}
              </span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <TagRequestDialog
        key={suggest.key}
        open={suggest.open}
        onOpenChange={(next) => setSuggest((s) => ({ ...s, open: next }))}
        initialName={suggest.name}
      />
    </>
  );
}

function TagChip({ tag, selected, custom, onClick }: { tag: string; selected: boolean; custom?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        TAP,
        "inline-flex h-9 max-w-full items-center gap-1 rounded-full border px-3 text-[13px] font-medium transition-colors",
        custom
          ? "border-foreground/80 bg-foreground text-background"
          : selected
            ? "border-primary bg-primary/15 text-foreground"
            : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
      )}
    >
      {selected && <Check className="size-3 shrink-0" />}
      <span className="truncate">#{tag}</span>
    </button>
  );
}
