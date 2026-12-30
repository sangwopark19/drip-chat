"use client";

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** 바뀐 내용이 있을 때 뒤로 가기: 「캐릭터 제작 나가기」 (투킷 CreateHeader.back) */
export function LeaveDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  mode,
  saving,
  onSaveAndLeave,
  onLeave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 닫힌 뒤 초점을 돌려줄 곳을 정한다 (편집기가 연 버튼) */
  onCloseAutoFocus?: (event: Event) => void;
  mode: "new" | "edit";
  saving: boolean;
  onSaveAndLeave: () => void;
  onLeave: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="gap-4 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{mode === "new" ? "작품 만들기 나가기" : "작품 수정 나가기"}</DialogTitle>
          <DialogDescription className="whitespace-pre-line leading-relaxed">
            저장하지 않은 변경이 있어요. 임시 저장한 내용은 저장 시점부터 1년간 보관돼요.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="grid grid-cols-2 gap-2 sm:grid-cols-2">
          <Button type="button" variant="outline" onClick={onLeave} disabled={saving} size="lg">
            저장 안 함
          </Button>
          <Button type="button" onClick={onSaveAndLeave} disabled={saving} size="lg">
            {saving && <Loader2 className="animate-spin" />}
            저장 후 나가기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
