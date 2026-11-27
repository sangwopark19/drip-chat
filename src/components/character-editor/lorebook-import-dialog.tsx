"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { IMPORT_FILE_BYTES, previewLorebookImport } from "@/lib/lorebook-import";
import type { ImportedLorebook } from "@/lib/validation/character";

export function LorebookImportDialog({ remaining, onImport, onClose }: {
  remaining: number; onImport: (books: ImportedLorebook[]) => void; onClose: () => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const readVersion = useRef(0);
  const preview = useMemo(() => previewLorebookImport(text, remaining), [text, remaining]);
  const errors = error ? [error] : preview.errors;
  async function read(file: File) {
    const version = ++readVersion.current;
    setError("");
    setText("");
    setReading(false);
    if (file.size > IMPORT_FILE_BYTES) return setError("1MB 이하의 파일을 선택해 주세요.");
    setReading(true);
    try {
      const content = await file.text();
      if (version === readVersion.current) setText(content);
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
          <DialogDescription>제목, 키워드, 본문 순서로 표를 붙여넣거나 UTF-8 CSV·TSV 또는 아른 JSON 파일을 여세요. 여러 키워드는 | 로 구분해요.</DialogDescription>
        </DialogHeader>
        <input type="file" aria-label="로어북 파일 선택" accept=".csv,.tsv,.json,text/csv,text/tab-separated-values,application/json"
          className="w-full min-w-0 text-sm file:mr-2 file:rounded-md file:border file:border-input file:px-3 file:py-1.5"
          onChange={e => { const file = e.target.files?.[0]; if (file) void read(file); e.target.value = ""; }} />
        <div className="grid gap-1.5">
          <Label htmlFor={id}>표 또는 JSON 붙여넣기</Label>
          <Textarea id={id} rows={5} value={text} onChange={e => { readVersion.current++; setReading(false); setError(""); setText(e.target.value); }}
            placeholder={"제목\t키워드\t본문\n기록실\t기록실|서고\t기록실 열쇠는 관리인이 보관한다."} />
        </div>
        {errors.length > 0 && <ul role="alert" className="max-h-36 overflow-auto text-sm text-destructive">{errors.map((issue, i) => <li key={i}>{issue}</li>)}</ul>}
        {preview.books.length > 0 && (
          <div className="grid gap-1 text-sm">
            <strong>미리보기 · {preview.books.length}개</strong>
            <ol className="max-h-36 list-decimal overflow-y-auto pl-6 text-muted-foreground">
              {preview.books.map((book, i) => <li key={i}>{book.title} · {book.keywords.join(", ")} · {book.content.length}자</li>)}
            </ol>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>취소</Button>
          <Button type="button" disabled={reading || !preview.books.length || errors.length > 0}
            onClick={() => onImport(preview.books)}>{preview.books.length}개 추가</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
