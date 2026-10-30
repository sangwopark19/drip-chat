"use client";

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
          <DialogDescription className="whitespace-pre-line leading-relaxed">{"임시저장된 데이터가 있어요.\n불러올까요?"}</DialogDescription>
        </DialogHeader>
        <p className="truncate rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          {name.trim() || "이름 없는 캐릭터"} · {formatStamp(updatedAt, false)}
        </p>
        <DialogFooter className="grid grid-cols-2 gap-2 sm:grid-cols-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="h-10">
            취소
          </Button>
          <Button type="button" onClick={onLoad} className="bg-brand h-10 font-semibold text-white hover:brightness-110">
            불러오기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 공개 중인 캐릭터에 수정 초안이 남아 있을 때 (투킷 CreateModal.description_version):
 * 최근 수정본으로 이어서 / 새로 만들기(수정 초안을 버리고 공개 중인 내용으로) / 취소(초안은 그대로 두고 공개 중인 내용으로).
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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="gap-4 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>불러오기</DialogTitle>
          <DialogDescription className="whitespace-pre-line leading-relaxed">
            {"어떤 데이터를 불러올까요?\n불러온 후, 저장하지 않은 데이터는 삭제되며\n복구가 불가능해요."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button type="button" onClick={onContinue} className="bg-brand h-11 font-semibold text-white hover:brightness-110">
            최근 수정본({formatStamp(updatedAt, false)})
          </Button>
          <Button type="button" variant="outline" onClick={onDiscard} className="h-11">
            새로 만들기
          </Button>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} className="h-10 text-muted-foreground">
            취소
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
