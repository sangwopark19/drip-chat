"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, BookOpen, Download, Plus, Trash2 } from "lucide-react";
import type { KeywordBook } from "@/db/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  KEYWORD_BOOKS_MAX,
  LOREBOOK_EXTRA_COST,
  LOREBOOK_FREE_ENTRIES,
  LOREBOOK_MAX_LIMIT,
  LOREBOOK_SCAN_MESSAGES,
  POINT_NAME,
} from "@/lib/config";
import { DRAFT_LIMITS, emptyKeywordBook, newDraftId, type DraftKeywordBook } from "@/lib/validation/character";
import { ChipInput } from "./chip-input";
import { Field, InfoBox, Section } from "./field";
import { LorebookImportDialog } from "./my-character-dialogs";
import type { TabProps } from "./types";

const UNSET = "__unset";

export function LorebookTab({ draft, update, characterId }: TabProps & { characterId?: string }) {
  const books = draft.keywordBooks;
  const [importOpen, setImportOpen] = useState(false);
  const lorebookMax = draft.chatSettings.lorebookMax;

  function patchBook(id: string, patch: Partial<DraftKeywordBook>) {
    update((d) => ({ keywordBooks: d.keywordBooks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
  }

  function addBook() {
    update((d) => (d.keywordBooks.length >= KEYWORD_BOOKS_MAX ? {} : { keywordBooks: [...d.keywordBooks, emptyKeywordBook()] }));
  }

  function removeBook(id: string) {
    update((d) => ({ keywordBooks: d.keywordBooks.filter((b) => b.id !== id) }));
  }

  function move(index: number, delta: -1 | 1) {
    update((d) => {
      const target = index + delta;
      if (target < 0 || target >= d.keywordBooks.length) return {};
      const list = [...d.keywordBooks];
      [list[index], list[target]] = [list[target], list[index]];
      return { keywordBooks: list };
    });
  }

  function importBooks(items: KeywordBook[]) {
    update((d) => {
      const room = KEYWORD_BOOKS_MAX - d.keywordBooks.length;
      const copies = items.slice(0, Math.max(room, 0)).map((b) => ({
        id: newDraftId(),
        title: (b.title ?? "").slice(0, DRAFT_LIMITS.lorebookTitle),
        keywords: b.keywords.slice(0, DRAFT_LIMITS.lorebookKeywords),
        content: b.content.slice(0, DRAFT_LIMITS.lorebookContent),
      }));
      return { keywordBooks: [...d.keywordBooks, ...copies] };
    });
  }

  function setLorebookMax(value: string) {
    update((d) => {
      const chatSettings = { ...d.chatSettings };
      if (value === UNSET) delete chatSettings.lorebookMax;
      else chatSettings.lorebookMax = Number(value);
      return { chatSettings };
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="로어북"
        description="세계관, 인물 관계, 장소처럼 필요할 때만 AI에게 알려 주면 되는 설정을 키워드별로 정리해요."
        action={
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {books.length} / {KEYWORD_BOOKS_MAX}
          </span>
        }
      >
        <InfoBox>
          <p>
            최근 대화 {LOREBOOK_SCAN_MESSAGES}개에서 키워드가 하나라도 나오면 해당 항목의 내용이 AI에게 전달돼요. 여러 항목이
            한꺼번에 맞으면 <b className="text-foreground">위에 있는 항목부터</b> 적용되니 중요한 설정을 위로 올려 주세요. 항목
            제목은 관리용이라 AI에게는 보내지 않아요.
          </p>
          <p className="mt-1.5">
            대화하는 사용자에게는 위에서부터 {LOREBOOK_FREE_ENTRIES}개까지 기본으로 적용되고, 사용자가 직접 늘리면 1개당 메시지마다{" "}
            {LOREBOOK_EXTRA_COST}
            {POINT_NAME}이 추가돼요.
          </p>
        </InfoBox>

        <div className="flex flex-wrap gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)} disabled={books.length >= KEYWORD_BOOKS_MAX}>
            <Download /> 내 다른 캐릭터에서 불러오기
          </Button>
        </div>

        {books.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">
            <BookOpen className="size-7" />
            아직 로어북 항목이 없어요.
          </div>
        )}

        {books.map((book, i) => (
          <div key={book.id} className="flex flex-col gap-3 rounded-xl border border-border bg-background/40 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                <span className="tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="truncate">{book.title.trim() || "제목 없는 항목"}</span>
              </span>
              <div className="flex items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  aria-label="위로 이동"
                >
                  <ArrowUp />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={i === books.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label="아래로 이동"
                >
                  <ArrowDown />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => removeBook(book.id)}
                  aria-label={`항목 ${i + 1} 삭제`}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`lore-title-${book.id}`}>항목 제목</Label>
              <Input
                id={`lore-title-${book.id}`}
                value={book.title}
                maxLength={DRAFT_LIMITS.lorebookTitle}
                onChange={(e) => patchBook(book.id, { title: e.target.value })}
                placeholder="예: 서점의 비밀 작업실"
                className="h-9"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`lore-keywords-${book.id}`}>키워드</Label>
              <ChipInput
                id={`lore-keywords-${book.id}`}
                value={book.keywords}
                onChange={(keywords) => patchBook(book.id, { keywords })}
                max={DRAFT_LIMITS.lorebookKeywords}
                maxLength={DRAFT_LIMITS.lorebookKeyword}
                placeholder="키워드 입력 후 Enter 또는 쉼표"
              />
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor={`lore-content-${book.id}`}>내용</Label>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {book.content.length} / {DRAFT_LIMITS.lorebookContent}
                </span>
              </div>
              <Textarea
                id={`lore-content-${book.id}`}
                value={book.content}
                maxLength={DRAFT_LIMITS.lorebookContent}
                onChange={(e) => patchBook(book.id, { content: e.target.value })}
                placeholder="예: 서점 2층은 {{char}}의 작업실이다. 아무에게도 보여 준 적이 없다."
                className="min-h-24"
              />
            </div>
          </div>
        ))}

        {books.length < KEYWORD_BOOKS_MAX && (
          <Button type="button" variant="outline" onClick={addBook} className="h-10 border-dashed">
            <Plus /> 항목 추가
          </Button>
        )}
      </Section>

      <Section title="적용 개수 상한" description="사용자가 로어북 적용 개수를 늘려도 이 값보다 많이 적용되지는 않아요.">
        <Field
          label="최대 적용 개수"
          htmlFor="lorebook-max"
          hint={`비워 두면 최대 ${LOREBOOK_MAX_LIMIT}개까지 늘릴 수 있어요. 기본 ${LOREBOOK_FREE_ENTRIES}개는 무료예요.`}
        >
          <Select value={lorebookMax ? String(lorebookMax) : UNSET} onValueChange={setLorebookMax}>
            <SelectTrigger id="lorebook-max" className="w-full data-[size=default]:h-10 sm:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={UNSET}>지정 안 함 (최대 {LOREBOOK_MAX_LIMIT}개)</SelectItem>
              {Array.from({ length: LOREBOOK_MAX_LIMIT }, (_, i) => i + 1).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}개{n <= LOREBOOK_FREE_ENTRIES ? " (무료 범위)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </Section>

      <LorebookImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        excludeId={characterId}
        remaining={KEYWORD_BOOKS_MAX - books.length}
        onImport={importBooks}
      />
    </div>
  );
}
