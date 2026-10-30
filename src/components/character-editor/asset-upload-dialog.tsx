"use client";

import { ImageIcon, Megaphone, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * 「업로드」를 누르면 여는 가져올 곳 선택 창 (투킷 「에셋 업로드」: 기기에서 가져오기 / AI 라이브러리에서 가져오기).
 * 대표 이미지와 에셋이 같이 쓴다.
 */
export function UploadSourceDialog({
  open,
  onOpenChange,
  title = "에셋 업로드",
  onDevice,
  onLibrary,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  onDevice: () => void;
  onLibrary: () => void;
}) {
  const choose = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="flex items-start gap-1.5 rounded-lg bg-muted/60 px-3 py-2.5 text-xs leading-relaxed">
            <Megaphone className="mt-0.5 size-3.5 shrink-0 text-primary" />
            용량은 5MB 이하만 가능하며, 부적절한 이미지는 제한될 수 있어요
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button type="button" variant="outline" onClick={() => choose(onDevice)} className="h-12 justify-start gap-3 px-4 text-sm">
            <Smartphone className="size-5" /> 기기에서 가져오기
          </Button>
          <Button type="button" variant="outline" onClick={() => choose(onLibrary)} className="h-12 justify-start gap-3 px-4 text-sm">
            <ImageIcon className="size-5" /> AI 라이브러리에서 가져오기
          </Button>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} className="w-full sm:w-auto">
            닫기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
