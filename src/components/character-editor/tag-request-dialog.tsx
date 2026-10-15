"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { requestTag } from "@/app/(main)/character/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DRAFT_LIMITS } from "@/lib/validation/character";

/** 제안할 수 없는 태그 기준 (자체 작성) */
const NOT_ALLOWED = [
  "이미 같은 뜻의 대표 태그가 있는 경우",
  "선정적이거나 성적인 표현",
  "혐오·차별을 담은 표현",
  "특정 인물·집단을 공격하는 표현",
  "미성년자를 성적으로 떠올리게 하는 표현",
  "불법 행위를 부추기는 표현",
  "사실이 아닌 정보를 퍼뜨리는 표현",
  "같은 제안을 반복하는 도배",
  "상품·채널 등 영리 목적의 홍보",
  "그 밖에 운영 정책에 어긋나는 표현",
];

export function TagRequestDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!name.trim()) return void toast.error("제안할 태그 이름을 입력하세요");
    startTransition(async () => {
      const res = await requestTag({ name, reason });
      if (!res.ok) return void toast.error(res.error);
      toast.success("태그 제안을 보냈어요. 검토 후 반영할게요");
      setName("");
      setReason("");
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>원하는 해시태그 제안하기</DialogTitle>
          <DialogDescription>대표 태그 목록에 있었으면 하는 태그를 알려 주세요. 운영자가 검토한 뒤 반영해요.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="tag-request-name">태그 이름</Label>
            <Input
              id="tag-request-name"
              value={name}
              maxLength={DRAFT_LIMITS.tagRequestName}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 오피스물"
              className="h-10"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="tag-request-reason">의견 (선택)</Label>
            <Textarea
              id="tag-request-reason"
              value={reason}
              maxLength={DRAFT_LIMITS.tagRequestReason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="어떤 캐릭터에 쓰고 싶은지 알려 주시면 검토에 도움이 돼요."
              className="min-h-20"
            />
          </div>
          <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
            <p className="mb-1.5 font-medium text-foreground">이런 태그는 받을 수 없어요</p>
            <ul className="list-disc space-y-0.5 pl-4">
              {NOT_ALLOWED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button type="button" onClick={submit} disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            제안하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
