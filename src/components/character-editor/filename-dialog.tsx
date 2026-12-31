"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DRAFT_LIMITS, type DraftImage } from "@/lib/validation/character";
import { Button } from "./button";
import { applySuggestions, initialSuggestions, reviewSuggestions, type DeviceUpload, type Suggestion } from "./filename-suggestions";
import { TAP } from "./tap";
import type { TabProps } from "./types";

export function FilenameDialog({ images, uploads, update, onClose }: {
  images: DraftImage[];
  uploads: DeviceUpload[];
  update: TabProps["update"];
  onClose: () => void;
}) {
  const [input, setInput] = useState(() => initialSuggestions(images, uploads));
  const rows = reviewSuggestions(images, input);
  const count = rows.filter(row => row.selected && !row.problem).length;
  const hidden = new Set(images.filter(i => i.hidden).map(i => i.id));
  function patch(id: string, value: Partial<Pick<Suggestion, "value" | "selected">>) {
    setInput(prev => prev.map(row => row.id === id ? { ...row, ...value } : row));
  }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-3 overflow-hidden p-4 sm:max-w-lg" data-track-mask>
        <DialogHeader>
          <DialogTitle>파일명으로 상황 채우기</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            선택한 빈칸만 채워요. 감정·상황은 AI가 참고하고, 공개 이미지에서는 독자도 볼 수 있어요.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {rows.map(row => (
            <div className="flex items-center gap-3 border-b px-3 py-3 last:border-0" key={row.id}>
              <Checkbox checked={row.selected} aria-label={row.filename + " 선택"} className={TAP}
                onCheckedChange={v => patch(row.id, { selected: v === true })} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={row.url} alt="" className="size-12 rounded-lg object-cover" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <label htmlFor={"suggest-" + row.id} className="truncate text-xs text-muted-foreground">
                  {hidden.has(row.id) && "비공개 · "}{row.filename}
                </label>
                <Input className="h-11" id={"suggest-" + row.id} value={row.value} placeholder="감정·상황 직접 입력"
                  onChange={e => patch(row.id, { value: e.target.value, selected: true })} />
                <div className="flex items-start justify-between gap-1 text-xs text-muted-foreground">
                  <span className={row.problem && row.selected ? "text-destructive" : ""}>{row.problem || (row.selected ? "적용 예정" : "제외")}</span>
                  <span className="shrink-0 tabular-nums">{row.value.trim().length}/{DRAFT_LIMITS.emotion}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>취소</Button>
          <Button type="button" className="h-11" disabled={!count} onClick={() => {
            const approved = rows.filter(row => row.selected && !row.problem);
            update(d => ({ images: applySuggestions(d.images, approved) }));
            onClose();
          }}>빈칸 {count}개에 적용</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
