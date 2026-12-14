"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { castCardChars, castKey, cleanCastName } from "@/lib/cast-format";
import { castCardKeys, hasCastCard, parseCastBlocks, type CastCandidate } from "@/lib/cast-import";
import {
  CAST_ALIAS_MAX,
  CAST_ALIASES_MAX,
  CAST_CANDIDATES_DAILY_LIMIT,
  CAST_CARD_MAX_CHARS,
  CAST_KEYWORD_MAX,
  CAST_KEYWORDS_MAX,
  CAST_ROLE_MAX,
  CHARACTER_NAME_MAX,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import { castProblems, isEmptyCastMember } from "@/lib/validation/cast";
import type { CharacterDraft } from "@/lib/validation/character";
import { ChipInput } from "./chip-input";
import { BoxedTextarea, boxedInputClass, CharCount, InputBox } from "./field";

/*
 * 등장인물 탭의 「프롬프트에서 가져오기」.
 * - 상세 프롬프트의 `### 등장인물 · 이름` 블록은 글자 그대로 읽어 후보로 보여 준다(lib/cast-import.ts, AI 없음).
 * - 「AI로 후보 찾기」는 상세 프롬프트·로어북에서 이름 있는 인물을 찾아 후보로 더한다(api/characters/cast/candidates, 무료·하루 횟수 제한).
 * 후보는 제작자가 고르고 고친 것만 카드가 된다. 상세 프롬프트는 그대로 두고, 옮긴 블록 지우기는 제작자가 켰을 때만
 * 이 파서가 찾은 범위에 한해 한다(AI가 찾은 인물은 프롬프트에서 지우지 않는다).
 */

type Range = { start: number; end: number };
/** exists: 이름이 이미 있는 카드의 이름·별명인 프롬프트 블록 (「이미 카드가 있어요」, 고를 수 없다) */
type Row = CastCandidate & { key: string; checked: boolean; origin: "prompt" | "ai"; range?: Range; exists?: boolean };

const cleanAlias = (raw: string) => cleanCastName(raw).trim().slice(0, CAST_ALIAS_MAX);
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
const string = (value: unknown) => (typeof value === "string" ? value : "");

/** 서버가 돌려준 후보 (모양이 맞는 것만) */
function candidatesOf(value: unknown): CastCandidate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const c = item as Record<string, unknown>;
    const name = string(c.name).trim();
    if (!name) return [];
    return [
      {
        name,
        aliases: strings(c.aliases),
        keywords: strings(c.keywords),
        role: string(c.role),
        profile: string(c.profile),
        speech: string(c.speech),
        relations: string(c.relations),
      },
    ];
  });
}

export function CastImportDialog({
  draft,
  remaining,
  onImport,
  onClose,
}: {
  draft: CharacterDraft;
  /** 더 만들 수 있는 카드 수 */
  remaining: number;
  onImport: (candidates: CastCandidate[], removeRanges: Range[], sourcePrompt: string) => void;
  onClose: () => void;
}) {
  // 삭제 범위는 창을 열 때 읽은 원문 기준이다. 대기 중인 자동 생성으로 원문이 바뀌면 삭제를 건너뛴다.
  const [sourcePrompt] = useState(draft.systemPrompt);
  const existing = useMemo(() => {
    const imageIds = new Set(draft.images.map((img) => img.id));
    return draft.cast.filter((m) => !isEmptyCastMember(m, imageIds));
  }, [draft.cast, draft.images]);
  const [external, setExternal] = useState("");
  function promptRows(source: string): Row[] {
    const taken = castCardKeys(existing);
    const seen = new Set<string>();
    return parseCastBlocks(source).map(({ range, ...candidate }, i) => {
      // 이미 카드가 있는 인물은 「이미 카드가 있어요」로 보여 주고 고를 수 없게 둔다 (같은 인물 카드가 두 장 생기지 않게).
      const exists = hasCastCard(candidate, taken);
      const issues = castProblems([...existing, { ...candidate, id: String(i) }], draft.name);
      const checked = !exists && !issues.some(p => p.index === existing.length) && !seen.has(castKey(candidate.name));
      if (checked) seen.add(castKey(candidate.name));
      return { ...candidate, key: `prompt-${i}`, checked, origin: "prompt" as const, range, ...(exists ? { exists } : {}) };
    });
  }
  const [rows, setRows] = useState<Row[]>(() => promptRows(sourcePrompt));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [removeBlocks, setRemoveBlocks] = useState(false);
  const [finding, setFinding] = useState(false);
  const [searched, setSearched] = useState(false);

  const picked = rows.filter((r) => r.checked && !r.exists);
  const unparsed = useMemo(() => {
    if (!external) return "";
    let pos = 0;
    const parts: string[] = [];
    for (const row of rows) {
      if (!row.range) continue;
      parts.push(external.slice(pos, row.range.start));
      pos = row.range.end;
    }
    return [...parts, external.slice(pos)].join("").trim();
  }, [external, rows]);
  const allExist = rows.length > 0 && rows.every((r) => r.exists);
  // 이미 있는 카드와 함께 검사해 이름·별명 겹침까지 잡는다 (저장 검사와 같은 함수).
  const problems = useMemo(() => {
    const chosen = rows.filter((r) => r.checked && !r.exists);
    const members = [...existing, ...chosen.map((r) => ({ ...r, id: r.key }))];
    const map = new Map<string, string[]>();
    for (const p of castProblems(members, draft.name)) {
      const row = chosen[p.index - existing.length];
      if (!row) continue;
      map.set(row.key, [...new Set([...(map.get(row.key) ?? []), p.message])]);
    }
    return map;
  }, [existing, rows, draft.name]);
  const overflow = picked.length - remaining;
  const pickedRanges = picked.flatMap((r) => (r.range ? [r.range] : []));
  const canImport = picked.length > 0 && overflow <= 0 && problems.size === 0;

  function patch(key: string, change: Partial<Row>) {
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));
  }

  async function findWithAi() {
    if (finding) return;
    setFinding(true);
    try {
      const res = await fetch("/api/characters/cast/candidates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: draft.name,
          systemPrompt: sourcePrompt,
          keywordBooks: draft.keywordBooks.map(({ title, keywords, content }) => ({ title, keywords, content })),
          existing: [...existing.map((m) => m.name), ...rows.map((r) => r.name)].filter((n) => n.trim()),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { candidates?: unknown; error?: unknown };
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "AI로 후보를 찾지 못했어요. 잠시 후 다시 시도해 주세요");
      const known = new Set([...existing.map((m) => m.name), ...rows.map((r) => r.name), draft.name].map(castKey));
      const found = candidatesOf(data.candidates).filter((c) => {
        const key = castKey(c.name);
        if (known.has(key)) return false;
        known.add(key);
        return true;
      });
      setSearched(true);
      if (!found.length) return void toast.info("새로 찾은 인물이 없어요");
      // AI가 찾은 후보는 내용을 확인한 뒤 고르도록 체크하지 않은 채로 더한다.
      setRows((list) => [...list, ...found.map((c, i) => ({ ...c, key: `ai-${list.length + i}`, checked: false, origin: "ai" as const }))]);
      toast.success(`인물 후보 ${found.length}명을 찾았어요`, { description: "내용을 확인하고 가져올 인물을 골라 주세요." });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI로 후보를 찾지 못했어요");
    } finally {
      setFinding(false);
    }
  }

  function submit() {
    if (!canImport) return;
    const candidates = picked.map(({ name, aliases, keywords, role, profile, speech, relations }) => ({
      name: name.trim(),
      aliases,
      keywords,
      role: role.trim(),
      profile: profile.trim(),
      speech: speech.trim(),
      relations: relations.trim(),
    }));
    onImport(candidates, !external && removeBlocks ? pickedRanges : [], sourcePrompt);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex max-h-[88dvh] flex-col gap-4 overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>프롬프트에서 인물 가져오기</DialogTitle>
          <DialogDescription>
            상세 프롬프트에 적어 둔 인물을 인물 카드 후보로 보여 드려요. 고른 인물만 카드가 되고, 상세 프롬프트는 그대로 둬요.
          </DialogDescription>
        </DialogHeader>

        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          다른 작품의 등장인물 붙여넣기
          <textarea className="min-h-24 rounded-xl border p-3 text-base font-normal" data-track-mask
            value={external} disabled={finding} placeholder={"### 등장인물 · 수현\n- 역할: 서점 주인\n### 등장인물 · 지수\n- 말투: 존댓말"}
            onChange={e => {
              const source = e.target.value;
              setExternal(source);
              setRows(promptRows(source || sourcePrompt));
              setRemoveBlocks(false);
              setOpenKey(null);
              setSearched(false);
            }} />
          <span className="text-xs font-normal text-muted-foreground">인물마다 ‘### 등장인물 · 이름’으로 시작하세요. 붙여넣은 글은 원래 상세 프롬프트를 바꾸지 않아요.</span>
        </label>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button type="button" variant="outline" size="lg" onClick={() => void findWithAi()} disabled={finding || !!external}>
            {finding ? <Loader2 className="animate-spin" /> : <Sparkles />}
            AI로 후보 찾기
          </Button>
          <span className="text-xs leading-relaxed text-muted-foreground">
            상세 프롬프트와 로어북을 읽고 이름 있는 인물을 찾아요. 무료 · 하루 {CAST_CANDIDATES_DAILY_LIMIT}번
          </span>
        </div>

        {unparsed && rows.length > 0 && (
          <details className="rounded-lg bg-muted p-3 text-xs" data-track-mask>
            <summary className="cursor-pointer font-medium">확인 필요 · 인물 카드에 들어가지 않는 부분 {unparsed.length}자</summary>
            <p className="mt-2 whitespace-pre-wrap break-words">{unparsed}</p>
          </details>
        )}
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm leading-relaxed text-muted-foreground">
            {external ? "확인 필요 · 인물마다 제목 줄을 확인해 주세요." : searched ? (
              "가져올 인물을 찾지 못했어요. 등장인물 탭에서 「인물 추가」로 직접 써 주세요."
            ) : (
              <>
                상세 프롬프트에서 「### 등장인물 · 이름」 블록을 찾지 못했어요.
                <br />
                다른 모양으로 적어 두었다면 「AI로 후보 찾기」를 눌러 보세요.
              </>
            )}
          </p>
        ) : (
          <ul className="flex min-w-0 flex-col gap-2 break-words" data-track-mask>
            {rows.map((row) => {
              const rowProblems = problems.get(row.key) ?? [];
              const issues = row.checked ? rowProblems : castProblems([...existing, { ...row, id: row.key }], draft.name)
                .filter(p => p.index === existing.length).map(p => p.message);
              const duplicate = row.exists || (!row.checked && picked.some(p => castKey(p.name) === castKey(row.name))) || issues.some(m => /겹쳐|같은 이름/.test(m));
              const status = duplicate ? "중복" : issues.some(m => /자.*(초과|까지)/.test(m)) ? "길이 초과" : issues.length ? "확인 필요" : "가져올 수 있음";
              const open = openKey === row.key;
              const chars = castCardChars(row);
              const id = `cast-candidate-${row.key}`;
              return (
                <li
                  key={row.key}
                  className={cn(
                    "flex flex-col rounded-xl border bg-card/60",
                    rowProblems.length ? "border-destructive/70" : row.checked ? "border-primary/60" : "border-border",
                  )}
                >
                  <div className="flex items-start gap-2.5 px-3 py-2.5">
                    <Checkbox
                      id={id}
                      checked={row.checked && !row.exists}
                      disabled={row.exists}
                      onCheckedChange={(v) => patch(row.key, { checked: v === true })}
                      className="mt-1"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <Label htmlFor={id} className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                        <span className="truncate">{row.name.trim() || "이름 없음"}</span>
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                            row.origin === "ai" ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground",
                          )}
                        >
                          {row.origin === "ai" ? "AI가 찾음 · " : ""}{status}
                        </span>
                        {row.exists && (
                          <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            이미 카드가 있어요
                          </span>
                        )}
                      </Label>
                      <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {[row.role, row.profile, row.speech, row.relations].map((v) => v.trim()).filter(Boolean).join(" · ") || "적힌 내용이 없어요"}
                      </p>
                      {issues.map((message) => (
                        <p key={message} role="alert" className="text-xs leading-relaxed text-destructive">
                          {message}
                        </p>
                      ))}
                    </div>
                    {!row.exists && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setOpenKey(open ? null : row.key)}
                        aria-expanded={open}
                        className="shrink-0 text-muted-foreground"
                      >
                        고치기 <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
                      </Button>
                    )}
                  </div>

                  {open && !row.exists && (
                    <div className="flex flex-col gap-3 border-t border-border px-3 pb-3 pt-3">
                      <RowInput label="이름" value={row.name} max={CHARACTER_NAME_MAX} onChange={(name) => patch(row.key, { name })} />
                      <RowInput label="한 줄 역할" value={row.role} max={CAST_ROLE_MAX} onChange={(role) => patch(row.key, { role })} />
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold">별명</span>
                        <ChipInput
                          value={row.aliases}
                          onChange={(aliases) => patch(row.key, { aliases })}
                          max={CAST_ALIASES_MAX}
                          maxLength={CAST_ALIAS_MAX}
                          normalize={cleanAlias}
                          placeholder="입력 후 엔터"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold">키워드</span>
                        <ChipInput
                          value={row.keywords}
                          onChange={(keywords) => patch(row.key, { keywords })}
                          max={CAST_KEYWORDS_MAX}
                          maxLength={CAST_KEYWORD_MAX}
                          placeholder="입력 후 엔터"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <span>아래 세 칸은 합쳐서 {CAST_CARD_MAX_CHARS.toLocaleString()}자까지예요.</span>
                        <CharCount count={chars} max={CAST_CARD_MAX_CHARS} />
                      </div>
                      <RowText label="인물 설정" value={row.profile} onChange={(profile) => patch(row.key, { profile })} />
                      <RowText label="말투·대표 대사" value={row.speech} onChange={(speech) => patch(row.key, { speech })} />
                      <RowText label="관계와 호칭" value={row.relations} onChange={(relations) => patch(row.key, { relations })} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {allExist && !external && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            상세 프롬프트의 인물은 모두 카드로 옮겼어요. 다른 인물은 「AI로 후보 찾기」나 등장인물 탭의 「인물 추가」로 더할 수 있어요.
          </p>
        )}

        {overflow > 0 && (
          <p role="alert" className="text-xs leading-relaxed text-destructive">
            인물 카드는 {remaining}장 더 만들 수 있어요. {overflow}명을 빼 주세요.
          </p>
        )}

        {!external && pickedRanges.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-border px-3.5 py-3">
            <Checkbox id="cast-remove-blocks" checked={removeBlocks} onCheckedChange={(v) => setRemoveBlocks(v === true)} className="mt-0.5" />
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="cast-remove-blocks" className="text-sm font-semibold">
                가져온 블록을 상세 프롬프트에서 지우기
              </Label>
              <p className="text-xs leading-relaxed text-muted-foreground">
                끄면 상세 프롬프트를 한 글자도 바꾸지 않아요. 켜면 지금 고른 인물의 「### 등장인물 · 이름」 블록 {pickedRanges.length}개만
                지워요. 같은 내용이 프롬프트와 카드에 모두 있으면 답변마다 두 번 전달되니, 카드 내용을 확인한 뒤 켜 주세요.
              </p>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button type="button" disabled={!canImport} onClick={submit}>
            {picked.length ? `${picked.length}명 카드로 추가` : "가져올 인물을 골라 주세요"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RowInput({ label, value, max, onChange }: { label: string; value: string; max: number; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold">{label}</span>
      <InputBox count={value.length} max={max}>
        <input value={value} onChange={(e) => onChange(e.target.value)} className={boxedInputClass()} />
      </InputBox>
    </label>
  );
}

function RowText({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold">{label}</span>
      <InputBox>
        <BoxedTextarea value={value} onChange={(e) => onChange(e.target.value)} className="max-h-48 min-h-16 overflow-y-auto" />
      </InputBox>
    </label>
  );
}
