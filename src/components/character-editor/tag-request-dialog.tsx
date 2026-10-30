"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { requestTag } from "@/app/(main)/character/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DRAFT_LIMITS } from "@/lib/validation/character";
import { BoxedTextarea, boxedInputClass, Field, InfoTip, InputBox } from "./field";

/** 제안할 수 없는 해시태그 기준 (자체 작성) */
const NOT_ALLOWED = [
  "이미 같은 뜻의 대표 해시태그가 있는 경우",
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

/**
 * 해시태그 제안 (투킷 「의견 보내기」). 해시태그 등록 창에서 연다.
 * initialName은 열 때 한 번만 읽으므로, 다른 값으로 다시 열려면 key를 바꿔 새로 그린다.
 */
export function TagRequestDialog({
  open,
  onOpenChange,
  initialName = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName?: string;
}) {
  const [name, setName] = useState(initialName.slice(0, DRAFT_LIMITS.tagRequestName));
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!name.trim()) return void toast.error("해시태그를 입력해주세요");
    startTransition(async () => {
      const res = await requestTag({ name, reason });
      if (!res.ok) return void toast.error(res.error);
      toast.success("소중한 의견 감사합니다!");
      setName("");
      setReason("");
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>의견 보내기</DialogTitle>
          <DialogDescription className="sr-only">원하는 해시태그를 제안해 주세요</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-1 text-sm font-semibold">
            원하는 해시태그를 제안해주세요
            <InfoTip label="제안할 수 없는 해시태그 보기">
              <span className="mb-1 block font-semibold">이런 해시태그는 제안할 수 없어요</span>
              {NOT_ALLOWED.map((item, i) => `${i + 1}. ${item}`).join("\n")}
            </InfoTip>
          </p>
          <p className="text-xs text-muted-foreground">해당 내용은 검토후 최대한 반영할게요</p>
        </div>
        <div className="flex flex-col gap-5">
          <Field label="추가 해시태그" htmlFor="tag-request-name" required>
            <InputBox count={name.length} max={DRAFT_LIMITS.tagRequestName}>
              <input
                id="tag-request-name"
                value={name}
                maxLength={DRAFT_LIMITS.tagRequestName}
                onChange={(e) => setName(e.target.value)}
                placeholder="제안하고 싶은 해시태그를 입력해주세요"
                className={boxedInputClass()}
              />
            </InputBox>
          </Field>
          <Field label="내용" htmlFor="tag-request-reason">
            <InputBox count={reason.length} max={DRAFT_LIMITS.tagRequestReason}>
              <BoxedTextarea
                id="tag-request-reason"
                value={reason}
                maxLength={DRAFT_LIMITS.tagRequestReason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="해시태그와 관련된 기타 의견이나 아이디어를 남겨주세요"
              />
            </InputBox>
          </Field>
        </div>
        <DialogFooter>
          <Button type="button" onClick={submit} disabled={pending} className="w-full sm:w-auto">
            {pending && <Loader2 className="animate-spin" />}
            완료
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
