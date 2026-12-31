"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { lazy, Suspense } from "react";
import { ChevronDown, Download, FileInput, GripVertical, Minus, Plus, X } from "lucide-react";
import { toast } from "sonner";
import type { KeywordBook } from "@/db/schema";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { KEYWORD_BOOKS_MAX, LOREBOOK_MAX_LIMIT } from "@/lib/config";
import { cn } from "@/lib/utils";
import { DRAFT_LIMITS, emptyKeywordBook, importedLorebookSchema, newDraftId, type ImportedLorebook, type DraftKeywordBook } from "@/lib/validation/character";
import { Button } from "./button";
import { ConfirmDialog } from "./confirm-dialog";
import { BoxedTextarea, boxedInputClass, CharCount, Field, InfoTip, InputBox } from "./field";
import { Fold } from "./fold";
import { ValueSlider } from "./form-parts";
import { LorebookLoadDialog, type LorebookLibrary } from "./lorebook-load-dialog";
import { MENU, TAP } from "./tap";
import { hasProblem, type TabProps } from "./types";

const LorebookImportDialog = lazy(() => import("./lorebook-import-dialog").then(module => ({ default: module.LorebookImportDialog })));
const FULL_REASON = `로어북은 최대 ${KEYWORD_BOOKS_MAX}개까지 추가할 수 있어요`;
const LIMIT_MIN = DRAFT_LIMITS.lorebookLimitMin;
const COUNT_TOOLTIP = `작품에 최대 ${KEYWORD_BOOKS_MAX}개를 보관해요. 답변에는 키워드가 일치한 항목을 기본 ${LIMIT_MIN}개까지 적용해요. 이용자가 개수를 늘릴 수 있는 범위를 정해 주세요.`;

/**
 * scope="world": 세계관 로어북 편집(components/worlds/world-editor.tsx). 항목 편집·검색·불러오기는 같고,
 * 작품마다 정하는 설정(답변당 적용 상한·이번 사용자 메시지 우선)은 보여 주지 않는다.
 */
export function KeywordFields({ draft, update, problems, characterId, library, scope = "work" }: TabProps & { characterId?: string; scope?: "work" | "world"; library: LorebookLibrary }) {
  const world = scope === "world";
  const books = draft.keywordBooks;
  const full = books.length >= KEYWORD_BOOKS_MAX;
  const lorebookMax = Math.min(LOREBOOK_MAX_LIMIT, Math.max(LIMIT_MIN, draft.chatSettings.lorebookMax ?? LIMIT_MIN));
  const [loadOpen, setLoadOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [previousSearch, setPreviousSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const query = search.trim().toLowerCase();
  const [collapsed, setCollapsed] = useState(() => new Set(books.length > 10 ? books.map(book => book.id) : []));
  const [editing, setEditing] = useState<{ id: string; original: string } | null>(null);
  // 검색·접기 때문에 행이 잠시 사라져도 아직 엔터를 누르지 않은 키워드를 보존한다.
  const [pendingWords, setPendingWords] = useState<Record<string, string>>({});
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 제목을 먼저 선택해 기본 제목 위에 바로 쓸 수 있게 한다. 키보드가 열린 뒤에도 보이는 곳으로 옮긴다.
  useLayoutEffect(() => {
    const input = titleRef.current;
    if (!input || !editing?.id) return;
    input.focus({ preventScroll: true });
    input.select();
    const reveal = () => {
      if (document.activeElement !== input) return;
      input.scrollIntoView({ block: "center", behavior: "instant" });
      const viewport = window.visualViewport;
      if (viewport && viewport.height < window.innerHeight) {
        const top = input.getBoundingClientRect().top;
        window.scrollBy(0, top - viewport.offsetTop - viewport.height / 2);
      }
    };
    reveal();
    window.visualViewport?.addEventListener("resize", reveal);
    return () => window.visualViewport?.removeEventListener("resize", reveal);
  }, [editing?.id]);

  const visible = books.map((book, index) => ({ book, index })).filter(({ book }) =>
    !query || editing?.id === book.id || [book.title, ...book.keywords, book.content].some(value => value.toLowerCase().includes(query)));

  function patchBook(id: string, patch: Partial<DraftKeywordBook>) {
    update((d) => ({ keywordBooks: d.keywordBooks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
  }

  function addBook() {
    if (full) return;
    const book = emptyKeywordBook(books.length + 1);
    if (query) setPreviousSearch(search);
    setSearch("");
    update(d => d.keywordBooks.length >= KEYWORD_BOOKS_MAX ? {} : { keywordBooks: [...d.keywordBooks, book] });
    setEditing({ id: book.id, original: book.title });
  }

  function restoreSearch() {
    setSearch(previousSearch);
    setPreviousSearch("");
    setEditing(null);
    requestAnimationFrame(() => {
      searchRef.current?.focus({ preventScroll: true });
      searchRef.current?.scrollIntoView({ block: "center" });
    });
  }

  function removeBook(id: string) {
    update((d) => ({ keywordBooks: d.keywordBooks.filter((b) => b.id !== id) }));
    toast.success("로어북이 삭제되었습니다.");
  }

  function appendBooks(items: ImportedLorebook[]) {
    if (items.length > KEYWORD_BOOKS_MAX - books.length) return false;
    const copies = items.map(item => ({ ...item, id: newDraftId() }));
    update(d => d.keywordBooks.length + copies.length <= KEYWORD_BOOKS_MAX ? { keywordBooks: [...d.keywordBooks, ...copies] } : {});
    setSearch("");
    setCollapsed(previous => new Set([...previous, ...copies.map(book => book.id)]));
    toast.success(`로어북 ${items.length}개를 불러왔어요`);
    return true;
  }

  function importBooks(items: KeywordBook[]) {
    const valid: ImportedLorebook[] = [];
    for (const [index, item] of items.entries()) {
      const row = importedLorebookSchema.safeParse({ ...item, title: item.title?.trim() || `로어북 ${books.length + index + 1}` });
      if (!row.success) {
        toast.error(`${index + 1}번째 항목 · ${row.error.issues[0].message}`);
        return false;
      }
      valid.push(row.data);
    }
    return appendBooks(valid);
  }

  function setLorebookMax(value: number) {
    const next = Math.min(LOREBOOK_MAX_LIMIT, Math.max(LIMIT_MIN, value));
    update((d) => ({ chatSettings: { ...d.chatSettings, lorebookMax: next } }));
  }

  function moveTo(id: string, to: number) {
    update((d) => {
      const from = d.keywordBooks.findIndex((b) => b.id === id);
      if (from < 0 || to < 0 || to >= d.keywordBooks.length || from === to) return {};
      const list = [...d.keywordBooks];
      const [item] = list.splice(from, 1);
      list.splice(to, 0, item);
      return { keywordBooks: list };
    });
  }

  // ── 끌어서 순서 바꾸기 ──
  function startDrag(e: PointerEvent<HTMLButtonElement>, id: string) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragId(id);
  }

  function dragMove(e: PointerEvent<HTMLButtonElement>) {
    if (!dragId || !listRef.current) return;
    // 끄는 항목을 뺀 나머지 중 가운데선이 포인터보다 위인 개수가 들어갈 자리다.
    const others = Array.from(listRef.current.querySelectorAll<HTMLElement>("[data-book-id]")).filter(
      (el) => el.dataset.bookId !== dragId,
    );
    const to = others.filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.top + rect.height / 2 < e.clientY;
    }).length;
    // 자리가 바뀔 때만 초안을 고친다 (포인터가 움직일 때마다 초안을 새로 만들지 않게).
    if (to !== books.findIndex((b) => b.id === dragId)) moveTo(dragId, to);
    // 화면 끝에 가까우면 조금씩 스크롤한다.
    if (e.clientY < 96) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 96) window.scrollBy(0, 14);
  }

  function endDrag(e: PointerEvent<HTMLButtonElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setDragId(null);
  }

  function handleKeys(e: KeyboardEvent<HTMLButtonElement>, index: number, id: string) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      moveTo(id, index + (e.key === "ArrowUp" ? -1 : 1));
    }
  }

  function confirmTitle() {
    if (!editing) return;
    const title = books.find(b => b.id === editing.id)?.title.trim();
    if (!title) return void toast.error("로어북 제목을 입력해 주세요.");
    patchBook(editing.id, { title: title.slice(0, DRAFT_LIMITS.lorebookTitle) });
    setEditing(null);
  }

  function cancelTitle() {
    if (editing) patchBook(editing.id, { title: editing.original });
    setEditing(null);
  }

  function toggleCollapsed(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1">
            <h2 className="text-[15px] font-semibold">{world ? "세계관 로어북" : "로어북"}</h2>
            {world && <InfoTip label="세계관 로어북 설명">작품 로어북 뒤에 이어서, 작품의 적용 개수 안에서 골라요.</InfoTip>}
          </span>
          <span className="text-xs tabular-nums text-muted-foreground">
            {books.length}/{KEYWORD_BOOKS_MAX}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {world
            ? "연결한 모든 작품에서 키워드가 나오면 불러와요."
            : "키워드가 대화에 나오면 AI가 이 내용을 참고해요."}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={addBook} disabled={full} title={full ? FULL_REASON : undefined} className="h-12 flex-1 text-sm sm:flex-none">
          <Plus /> 추가
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* 메뉴는 누르기(pointerdown·키보드)로 열린다. 작품 옮기기 안내가 누른 것(data-transfer)이면 일괄 가져오기 창을 바로 연다 */}
            <Button id="transfer-lorebook" type="button" variant="outline" disabled={full} className="h-12 flex-1 text-sm sm:flex-none"
              onClick={(e) => { if (e.currentTarget.dataset.transfer !== undefined) setImportOpen(true); }}>
              <Download /> 가져오기 <ChevronDown className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={MENU}>
            <DropdownMenuItem onSelect={() => setLoadOpen(true)}>
              <Download /> 내 작품에서
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setImportOpen(true)}>
              <FileInput /> 일괄 가져오기
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {full && <p className="text-xs text-muted-foreground">{FULL_REASON}</p>}

      {!world && <Fold title="적용 설정" summary={`답변당 ${lorebookMax}개까지 · 사용자 메시지 우선 ${draft.chatSettings.prioritizeUserKeywords ? "켬" : "끔"}`}>
        <Field
          label="답변당 적용 상한"
          info={COUNT_TOOLTIP}
          description="이용자가 늘릴 수 있는 상한이에요. 몇 개가 적용돼도 내는 값은 같아요."
          action={<span className="text-sm font-semibold tabular-nums text-primary">{lorebookMax}개</span>}
        >
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              className="[&_svg]:size-4"
              onClick={() => setLorebookMax(lorebookMax - 1)}
              disabled={lorebookMax <= LIMIT_MIN}
              aria-label="적용 개수 줄이기"
            >
              <Minus />
            </Button>
            <span className="shrink-0 text-xs text-muted-foreground">{LIMIT_MIN}(기본)</span>
            <ValueSlider
              min={LIMIT_MIN}
              max={LOREBOOK_MAX_LIMIT}
              value={lorebookMax}
              onChange={setLorebookMax}
              label="답변당 적용 상한"
              valueText={`${lorebookMax}개`}
            />
            <span className="shrink-0 text-xs text-muted-foreground">{LOREBOOK_MAX_LIMIT}</span>
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              className="[&_svg]:size-4"
              onClick={() => setLorebookMax(lorebookMax + 1)}
              disabled={lorebookMax >= LOREBOOK_MAX_LIMIT}
              aria-label="적용 개수 늘리기"
            >
              <Plus />
            </Button>
          </div>
        </Field>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="lore-direct">이번 사용자 메시지의 키워드 우선</Label>
          <Switch id="lore-direct" className={TAP} checked={Boolean(draft.chatSettings.prioritizeUserKeywords)}
            onCheckedChange={on => update(d => ({ chatSettings: { ...d.chatSettings, prioritizeUserKeywords: on } }))} />
        </div>
      </Fold>}
      {books.length > 0 && (
        <Input ref={searchRef} type="search" className="h-11" aria-label="로어북 검색" placeholder="제목·키워드·본문 검색"
          value={search} onChange={e => { setSearch(e.target.value); setPreviousSearch(""); setEditing(null); }} />
      )}
      {books.length > 0 && (
        <div ref={listRef} className="flex flex-col gap-3" data-track-mask>
          {query && !visible.length && <p className="text-sm text-muted-foreground">검색 결과가 없어요.</p>}
          {visible.map(({ book, index: i }) => {
            const titleInvalid = hasProblem(problems, "lorebookTitle", i);
            const contentInvalid = hasProblem(problems, "lorebookContent", i);
            const keywordInvalid = hasProblem(problems, "lorebookKeywords", i);
            const invalid = titleInvalid || contentInvalid || keywordInvalid;
            // 필수 항목이 비어 있으면 접어 둔 항목도 펼쳐 보여 준다.
            const open = !collapsed.has(book.id) || contentInvalid || keywordInvalid;
            const isEditing = editing?.id === book.id;
            const dragging = dragId === book.id;
            return (
              <div
                key={book.id}
                data-book-id={book.id}
                className={cn(
                  "flex flex-col rounded-2xl border bg-card/60 transition-shadow",
                  invalid ? "border-destructive/70" : "border-border",
                  dragging && "relative z-10 border-primary shadow-lg ring-2 ring-primary/40",
                )}
              >
                <div className="flex items-center gap-1.5 px-2 py-2.5 pr-3">
                  <button
                    type="button"
                    disabled={Boolean(query)}
                    onPointerDown={(e) => startDrag(e, book.id)}
                    onPointerMove={dragMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onKeyDown={(e) => handleKeys(e, i, book.id)}
                    aria-label={`${book.title.trim() || `로어북 ${i + 1}`} 순서 바꾸기 (끌거나 위·아래 화살표)`}
                    className={cn(
                      TAP,
                      "flex size-8 shrink-0 touch-none items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground",
                      dragging ? "cursor-grabbing" : "cursor-grab",
                    )}
                  >
                    <GripVertical className="size-4" />
                  </button>

                  {isEditing ? (
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <div className="flex h-[2.875rem] min-w-0 flex-1 items-center rounded-lg border border-input transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
                        <input
                          ref={titleRef}
                          value={book.title}
                          maxLength={DRAFT_LIMITS.lorebookTitle}
                          onChange={e => patchBook(book.id, { title: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing) return;
                            if (e.key === "Enter") {
                              e.preventDefault();
                              confirmTitle();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              cancelTitle();
                            }
                          }}
                          aria-label="로어북 제목"
                          className={boxedInputClass("h-full pt-0")}
                        />
                        <CharCount count={book.title.length} max={DRAFT_LIMITS.lorebookTitle} className="pr-2.5" />
                      </div>
                      <Button type="button" size="sm" variant="outline" onClick={confirmTitle}>
                        확인
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={cancelTitle}>
                        취소
                      </Button>
                    </div>
                  ) : (
                    <>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className={cn("truncate text-sm font-semibold", !book.title.trim() && "text-muted-foreground")}>
                          {book.title.trim() || "제목 없음"}
                        </span>
                        {titleInvalid && <span className="text-xs text-destructive">로어북 제목을 입력해 주세요.</span>}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        id={`lore-title-${book.id}`}
                        onClick={() => setEditing({ id: book.id, original: book.title })}
                        className="text-muted-foreground"
                      >
                        수정
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteId(book.id)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        삭제
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => toggleCollapsed(book.id)}
                        aria-expanded={open}
                        aria-label={open ? "접기" : "펼치기"}
                      >
                        <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
                      </Button>
                    </>
                  )}
                </div>

                {open && (
                  <div className="flex flex-col gap-5 border-t border-border px-4 pb-4 pt-4">
                    <Field
                      label="내용"
                      htmlFor={`lore-content-${book.id}`}
                      required
                    >
                      <InputBox count={book.content.length} max={DRAFT_LIMITS.lorebookContent} invalid={contentInvalid}>
                        <BoxedTextarea
                          id={`lore-content-${book.id}`}
                          value={book.content}
                          maxLength={DRAFT_LIMITS.lorebookContent}
                          onChange={(e) => patchBook(book.id, { content: e.target.value })}
                          placeholder="라비는 휘핑 잔뜩 얹힌 초코라떼를 좋아한다. 밤새 코딩할 때 즐겨먹고는 한다."
                          aria-invalid={contentInvalid || undefined}
                          className="max-h-72"
                        />
                      </InputBox>
                    </Field>
                    <Field
                      label="키워드"
                      htmlFor={`lore-keyword-${book.id}`}
                      required
                      description={`적고 엔터를 누르면 추가돼요. 최대 ${DRAFT_LIMITS.lorebookKeywords}개`}
                    >
                      <KeywordInput
                        id={`lore-keyword-${book.id}`}
                        text={pendingWords[book.id] ?? ""}
                        setText={word => setPendingWords(prev => ({ ...prev, [book.id]: word }))}
                        value={book.keywords}
                        onChange={(keywords) => patchBook(book.id, { keywords })}
                        invalid={keywordInvalid}
                      />
                    </Field>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-col items-stretch gap-2">
        {books.length > 0 && (
          <Button type="button" variant="outline" onClick={addBook} disabled={full} title={full ? FULL_REASON : undefined} className="min-h-12">
            <Plus /> 다음 로어북 추가 · {books.length}/{KEYWORD_BOOKS_MAX}
          </Button>
        )}
        {full && <p className="text-xs text-muted-foreground">{FULL_REASON}</p>}
        {previousSearch && (
          <Button type="button" variant="ghost" onClick={restoreSearch}>
            <span className="truncate">‘{previousSearch}’ 검색으로 돌아가기</span>
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(v) => !v && setDeleteId(null)}
        title="로어북 삭제"
        description={
          <>
            로어북을 삭제하시겠습니까?
            <br />
            삭제된 로어북은 복구할 수 없습니다.
          </>
        }
        confirmLabel="삭제"
        destructive
        onConfirm={() => deleteId && removeBook(deleteId)}
      />
      {importOpen && <Suspense fallback={<p role="status">가져오기를 열고 있어요.</p>}><LorebookImportDialog existing={books} remaining={KEYWORD_BOOKS_MAX - books.length} onClose={() => setImportOpen(false)}
        onImport={items => { if (appendBooks(items)) setImportOpen(false); }} /></Suspense>}
      <LorebookLoadDialog library={library}
        open={loadOpen}
        onOpenChange={setLoadOpen}
        excludeId={characterId}
        remaining={KEYWORD_BOOKS_MAX - books.length}
        onImport={importBooks}
      />
    </div>
  );
}

/** 키워드 입력: 엔터(또는 추가)로 칩을 하나씩 더한다. 최대 5개, 키워드당 20자 */
function KeywordInput({
  text,
  setText,
  id,
  value,
  onChange,
  invalid,
}: {
  text: string;
  setText: (word: string) => void;
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  invalid: boolean;
}) {
  const full = value.length >= DRAFT_LIMITS.lorebookKeywords;

  function commit() {
    const item = text.trim().slice(0, DRAFT_LIMITS.lorebookKeyword);
    if (!item) return;
    if (value.includes(item)) {
      toast.info("이미 추가한 키워드예요");
      setText("");
      return;
    }
    if (full) return void toast.error(`키워드는 최대 ${DRAFT_LIMITS.lorebookKeywords}개까지만 추가할 수 있습니다.`);
    onChange([...value, item]);
    setText("");
  }

  return (
    <div className="flex flex-col gap-2">
      <InputBox
        count={text.length}
        max={DRAFT_LIMITS.lorebookKeyword}
        invalid={invalid}
        footer={
          <Button type="button" variant="outline" size="sm" onClick={commit} disabled={full || !text.trim()}>
            추가
          </Button>
        }
      >
        <input
          id={id}
          value={text}
          maxLength={DRAFT_LIMITS.lorebookKeyword}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commit();
            }
          }}
          disabled={full}
          placeholder={full ? `키워드는 최대 ${DRAFT_LIMITS.lorebookKeywords}개까지 입력할 수 있어요` : "키워드를 입력해 주세요"}
          aria-invalid={invalid || undefined}
          className={boxedInputClass()}
        />
      </InputBox>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-x-1.5 gap-y-2.5">
          {value.map((keyword) => (
            <span key={keyword} className="flex h-9 max-w-full items-center gap-0.5 rounded-full bg-secondary pl-3 pr-0.5 text-[13px] font-medium">
              <span className="truncate">{keyword}</span>
              <button
                type="button"
                onClick={() => onChange(value.filter((k) => k !== keyword))}
                aria-label={`${keyword} 삭제`}
                className={cn(TAP, "flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground")}
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          <span className="ml-auto self-center text-xs tabular-nums text-muted-foreground">
            {value.length}/{DRAFT_LIMITS.lorebookKeywords}
          </span>
        </div>
      )}
    </div>
  );
}
