"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const STAMP_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** 투킷 표기 `2026/10/30 10:20:31` (서울 시간). seconds=false면 초를 뺀다 */
export function formatStamp(date: Date | string, seconds = true) {
  const parts = Object.fromEntries(STAMP_FORMAT.formatToParts(new Date(date)).map((p) => [p.type, p.value]));
  const time = seconds ? `${parts.hour}:${parts.minute}:${parts.second}` : `${parts.hour}:${parts.minute}`;
  return `${parts.year}/${parts.month}/${parts.day} ${time}`;
}

/** 새로 만들기로 들어왔는데 임시 저장한 캐릭터가 있을 때 (투킷 CreateModal) */
export function RestoreDialog({
  open,
  onOpenChange,
  name,
  updatedAt,
  onLoad,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  updatedAt: string;
  onLoad: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="gap-4 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>불러오기</DialogTitle>
          <DialogDescription className="whitespace-pre-line leading-relaxed">저장해 둔 초안에서 계속할까요?</DialogDescription>
        </DialogHeader>
        <p className="truncate rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          {name.trim() || "이름 없는 캐릭터"} · {formatStamp(updatedAt, false)}
        </p>
        <DialogFooter className="grid grid-cols-2 gap-2 sm:grid-cols-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="h-10">
            새로 작성
          </Button>
          <Button type="button" onClick={onLoad} className="h-10 font-semibold">
            불러오기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 등록한 작품의 수정 초안과 등록본을 구분한다. 수정 초안 삭제는 별도로 확인한다.
 */
export function RevisionDialog({
  open,
  onOpenChange,
  updatedAt,
  onContinue,
  onDiscard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  updatedAt: string;
  onContinue: () => void;
  onDiscard: () => void;
}) {
  const [discard, setDiscard] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="gap-4 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{discard ? "수정 초안을 삭제할까요?" : "어떤 버전으로 편집할까요?"}</DialogTitle>
          <DialogDescription className="leading-relaxed">
            {discard ? "수정 초안을 삭제하면 되돌릴 수 없어요. 등록본은 유지돼요." : "임시 저장한 수정 초안은 아직 등록본에 반영되지 않았어요."}
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-muted px-3 py-2 text-sm">수정 초안 · {formatStamp(updatedAt, false)}</p>
        {discard ? (
          <DialogFooter className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={() => setDiscard(false)}>취소</Button>
            <Button type="button" variant="destructive" onClick={onDiscard}>초안 삭제</Button>
          </DialogFooter>
        ) : (
          <div className="flex flex-col gap-2">
            <Button type="button" onClick={onContinue} className="h-11">수정 초안 이어서 편집</Button>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="h-11">
              초안은 남겨 두고 등록본 열기
            </Button>
            <Button type="button" variant="ghost" onClick={() => setDiscard(true)} className="h-10 text-destructive">
              수정 초안 삭제
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
