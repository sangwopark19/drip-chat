"use client";

import { BookOpen, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { KEYWORD_BOOKS_MAX, LOREBOOK_MAX_ENTRIES, LOREBOOK_SCAN_MESSAGES } from "@/lib/config";
import { DRAFT_LIMITS, emptyKeywordBook, type DraftKeywordBook } from "@/lib/validation/character";
import { ChipInput } from "./chip-input";
import { InfoBox, Section } from "./field";
import type { TabProps } from "./types";

export function LorebookTab({ draft, update }: TabProps) {
  const books = draft.keywordBooks;

  function patchBook(id: string, patch: Partial<DraftKeywordBook>) {
    update((d) => ({ keywordBooks: d.keywordBooks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
  }

  function addBook() {
    update((d) => (d.keywordBooks.length >= KEYWORD_BOOKS_MAX ? {} : { keywordBooks: [...d.keywordBooks, emptyKeywordBook()] }));
  }

  function removeBook(id: string) {
    update((d) => ({ keywordBooks: d.keywordBooks.filter((b) => b.id !== id) }));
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
          최근 대화 {LOREBOOK_SCAN_MESSAGES}개에서 키워드가 하나라도 나오면 해당 항목의 내용이 AI에게 전달돼요. 한 번에 최대{" "}
          {LOREBOOK_MAX_ENTRIES}개 항목까지 쓰이고, 대소문자는 구분하지 않아요. 캐릭터 설정을 짧게 유지하면서 필요한 순간에만
          자세한 정보를 꺼내 쓸 수 있어요.
        </InfoBox>

        {books.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">
            <BookOpen className="size-7" />
            아직 로어북 항목이 없어요.
          </div>
        )}

        {books.map((book, i) => (
          <div key={book.id} className="flex flex-col gap-3 rounded-xl border border-border bg-background/40 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">항목 {i + 1}</span>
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
    </div>
  );
}
