"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { IMPORT_FILE_BYTES, reviewLorebooks } from "@/lib/lorebook-import";
import type { ImportedLorebook } from "@/lib/validation/character";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { TAP } from "./tap";

export function LorebookImportDialog({ remaining, existing, onImport, onClose }: {
  existing: readonly { title: string }[];
  remaining: number; onImport: (books: ImportedLorebook[]) => void; onClose: () => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const readVersion = useRef(0);
  const [choices, setChoices] = useState<Record<number, boolean>>({});
  const preview = useMemo(() => reviewLorebooks(text, existing), [text, existing]);
  const selected = (i: number) => choices[i] ?? (preview.rows[i].status === "가져올 수 있음");
  const picked = preview.rows.flatMap((row, i) => row.book && selected(i) ? [row.book] : []);
  function replaceSource(source: string) {
    setChoices({});
    setText(source);
  }
  const errors = error ? [error] : preview.errors;
  async function read(file: File) {
    const version = ++readVersion.current;
    setError("");
    setReading(false);
    if (file.size > IMPORT_FILE_BYTES) return setError("1MB 이하의 파일을 선택해 주세요.");
    setReading(true);
    try {
      const content = await file.text();
      if (version === readVersion.current) replaceSource(content);
    } catch {
      if (version === readVersion.current) setError("파일을 읽지 못했어요. 다시 선택해 주세요.");
    } finally {
      if (version === readVersion.current) setReading(false);
    }
  }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>로어북 일괄 가져오기</DialogTitle>
          <DialogDescription>제목·키워드·본문 순서의 표나 CSV·TSV(UTF-8)·아른 JSON을 넣어 주세요. 키워드가 여럿이면 | 로 나눠요.</DialogDescription>
        </DialogHeader>
        <input type="file" aria-label="로어북 파일 선택" accept=".csv,.tsv,.json,text/csv,text/tab-separated-values,application/json"
          className="h-11 w-full min-w-0 cursor-pointer text-sm file:mr-2 file:h-11 file:cursor-pointer file:rounded-lg file:border file:border-input file:px-3"
          onChange={e => { const file = e.target.files?.[0]; if (file) void read(file); e.target.value = ""; }} />
        <div className="grid gap-1.5">
          <Label htmlFor={id}>표 또는 JSON 붙여넣기</Label>
          <Textarea id={id} className="max-h-36" data-track-mask rows={5} value={text} onChange={e => { readVersion.current++; setReading(false); setError(""); replaceSource(e.target.value); }}
            placeholder={"제목\t키워드\t본문\n기록실\t기록실|서고\t기록실 열쇠는 관리인이 보관한다."} />
        </div>
        {text && <p className="text-xs text-muted-foreground">확인할 내용이 있으면 원문에서 고쳐 주세요. 추가하면 선택한 항목만 남아요.</p>}
        {errors.length > 0 && <ul role="alert" className="max-h-36 overflow-auto text-sm text-destructive">{errors.map((issue, i) => <li key={i}>{issue}</li>)}</ul>}
        {preview.rows.length > 0 && (
          <div className="grid gap-1 text-sm">
            <strong>가져올 항목 선택 · {picked.length}개 / 남은 자리 {remaining}개</strong>
            <p className="text-xs text-muted-foreground">같은 제목은 중복으로 표시해요. 직접 고르면 기존 글을 유지하고 새 항목으로 추가해요.</p>
            <ol className="max-h-52 divide-y overflow-y-auto" data-track-mask>
              {preview.rows.map((row, i) => <li key={i}>
                <label className="flex min-h-11 items-start gap-3 px-3.5 py-3">
                  <Checkbox className={cn(TAP, "mt-0.5")} checked={selected(i)} disabled={!row.book}
                    onCheckedChange={v => setChoices({ ...choices, [i]: v === true })} />
                  <span className="min-w-0 break-words">
                    {i + 1}. {row.title} · <strong>{row.status}</strong>
                    <span className="block text-xs text-muted-foreground">
                      {row.book ? `${row.book.keywords.join(", ")} · ${row.book.content.length}자` : row.reason}
                    </span>
                  </span>
                </label>
              </li>)}
            </ol>
            {picked.length > remaining && <p role="alert" className="text-destructive">{picked.length - remaining}개를 더 제외해 주세요.</p>}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>취소</Button>
          <Button type="button" className="h-11" disabled={reading || !picked.length || picked.length > remaining || errors.length > 0}
            onClick={() => onImport(picked)}>{picked.length}개 추가</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
