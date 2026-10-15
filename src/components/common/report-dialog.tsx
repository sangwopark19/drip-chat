"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { report } from "@/lib/actions/social";
import { REPORT_REASONS, REPORT_TARGET_LABEL, type ReportReason, type ReportTarget } from "@/lib/moderation-options";

/**
 * 공용 신고 다이얼로그.
 * 예) <ReportDialog targetType="character" targetId={id} open={open} onOpenChange={setOpen} />
 */
export function ReportDialog({
  targetType,
  targetId,
  open,
  onOpenChange,
}: {
  targetType: ReportTarget;
  targetId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [reason, setReason] = useState<ReportReason | "">("");
  const [detail, setDetail] = useState("");
  const [pending, startTransition] = useTransition();

  const submit = () =>
    startTransition(async () => {
      if (!reason) return void toast.error("신고 사유를 선택하세요");
      const res = await report({ targetType, targetId, reason, detail: detail.trim() || undefined });
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.duplicated ? "이미 신고를 접수했어요. 검토 후 조치할게요." : "신고를 접수했어요. 검토 후 조치할게요.");
      setReason("");
      setDetail("");
      onOpenChange(false);
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{REPORT_TARGET_LABEL[targetType]} 신고</DialogTitle>
          <DialogDescription>신고 사유를 알려 주세요. 신고한 사람의 정보는 상대에게 공개되지 않아요.</DialogDescription>
        </DialogHeader>
        <RadioGroup value={reason} onValueChange={(v) => setReason(v as ReportReason)} className="gap-1">
          {REPORT_REASONS.map((r) => (
            <Label key={r.value} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 font-normal hover:bg-accent">
              <RadioGroupItem value={r.value} />
              {r.label}
            </Label>
          ))}
        </RadioGroup>
        <Textarea
          value={detail}
          onChange={(e) => setDetail(e.target.value.slice(0, 500))}
          placeholder={reason === "other" ? "신고 사유를 적어 주세요 (필수)" : "자세한 내용을 적어 주시면 검토에 도움이 돼요 (선택)"}
          className="min-h-24"
        />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button variant="destructive" disabled={pending || !reason} onClick={submit}>
            신고하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
