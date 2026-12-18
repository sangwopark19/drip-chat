"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { report, reportMessage } from "@/lib/actions/social";
import { REPORT_REASONS, REPORT_TARGET_LABEL, type ReportReason, type ReportTarget } from "@/lib/moderation-options";

/**
 * 공용 신고 다이얼로그.
 * 예) <ReportDialog targetType="character" targetId={id} open={open} onOpenChange={setOpen} />
 */
export function ReportDialog({
  targetType,
  targetId,
  context = [],
  open,
  onOpenChange,
}: {
  targetType: ReportTarget;
  targetId: string;
  context?: { id: string; text: string; role: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [reason, setReason] = useState<ReportReason | "">("");
  const [detail, setDetail] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ items: { id: string; text: string; role: string }[]; previewProof: string }>();
  const [pending, startTransition] = useTransition();

  const submit = () =>
    startTransition(async () => {
      if (!reason) return void toast.error("신고 사유를 선택하세요");
      const res = targetType === "message"
        ? await reportMessage({ targetId, reason, detail: detail.trim(), selectedIds, previewProof: preview?.previewProof })
        : await report({ targetType, targetId, reason, detail: detail.trim() || undefined });
      if (!res.ok) {
        setPreview(undefined);
        return void toast.error(res.error);
      }
      if ("previewProof" in res.data) return setPreview(res.data);
      toast.success(res.data.duplicated ? "이미 신고를 접수했어요. 검토 후 조치할게요." : "신고를 접수했어요. 검토 후 조치할게요.");
      setReason("");
      setDetail("");
      setPreview(undefined);
      setSelectedIds([]);
      onOpenChange(false);
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{REPORT_TARGET_LABEL[targetType]} 신고</DialogTitle>
          <DialogDescription>신고 사유를 알려 주세요. 신고한 사람의 정보는 상대에게 공개되지 않아요.</DialogDescription>
        </DialogHeader>
        {preview ? (
          <div className="grid gap-3 text-sm">
            <p className="font-semibold">아래 대화와 사유만 신고 담당자에게 전달해요.</p>
            <p>{REPORT_REASONS.find(r => r.value === reason)?.label} · {detail}</p>
            {preview.items.map((item, i) => (
              <div key={item.id} className="rounded-xl bg-muted p-3">
                <strong>{i === 0 ? "신고할 답변" : item.role === "user" ? "내 메시지" : "앞뒤 답변"}</strong>
                <p className="mt-1 whitespace-pre-wrap break-words">{item.text}</p>
              </div>
            ))}
          </div>
        ) : (
          <fieldset className="grid gap-3" disabled={pending}>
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
            {context.length > 0 && (
              <div className="grid gap-2 text-sm">
                <span>함께 전달할 앞뒤 대화 (선택)</span>
                {context.map(m => (
                  <label key={m.id} className="flex items-center gap-2 py-1">
                    <input type="checkbox" checked={selectedIds.includes(m.id)}
                      onChange={e => setSelectedIds(e.target.checked ? [...selectedIds, m.id] : selectedIds.filter(id => id !== m.id))} />
                    <span className="line-clamp-2">{m.role === "user" ? "나" : "AI"} · {m.text}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        )}
        <DialogFooter>
          <Button disabled={pending} variant="ghost" onClick={() => preview ? setPreview(undefined) : onOpenChange(false)}>
            {preview ? "다시 선택" : "취소"}
          </Button>
          <Button variant="destructive" disabled={pending || !reason} onClick={submit}>
            {targetType === "message" && !preview ? "전달 내용 확인" : "신고하기"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
