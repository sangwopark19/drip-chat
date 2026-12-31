"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { DRAFT_LIMITS, UPDATE_FIELD_LABELS, type UpdateField } from "@/lib/validation/character";
import { Button } from "./button";
import { BoxedTextarea, InputBox } from "./field";
import { TAP } from "./tap";

export type UpdateNote = { comment: string; notify: boolean };

/**
 * 공개 중인 캐릭터의 수정 등록 「업데이트 버전 확인」 (투킷 versioning): 바뀐 항목·제작자 코멘트·팔로워 알림.
 * 열릴 때마다 입력을 새로 시작한다.
 */
export function UpdateVersionDialog({
  open,
  onOpenChange,
  changes,
  saving,
  onComplete,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** changedFields(공개 중인 내용, 지금 초안) */
  changes: UpdateField[];
  saving: boolean;
  onComplete: (note: UpdateNote) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="max-h-[90dvh] gap-4 overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">업데이트 버전 확인</DialogTitle>
          <DialogDescription className="sr-only">바뀐 항목을 확인하고 제작자 코멘트를 남겨 주세요.</DialogDescription>
        </DialogHeader>
        {open && <UpdateForm changes={changes} saving={saving} onClose={() => onOpenChange(false)} onComplete={onComplete} />}
      </DialogContent>
    </Dialog>
  );
}

function UpdateForm({
  changes,
  saving,
  onClose,
  onComplete,
}: {
  changes: UpdateField[];
  saving: boolean;
  onClose: () => void;
  onComplete: (note: UpdateNote) => void;
}) {
  const [comment, setComment] = useState("");
  const [notify, setNotify] = useState(false);
  const empty = changes.length === 0;

  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">업데이트 정보</h3>
        {empty ? (
          <p className="rounded-xl bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">변경된 내용이 없어요</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5 rounded-xl bg-muted/50 px-3 py-3">
            {changes.map((field) => (
              <li key={field} className="rounded-full bg-background px-2.5 py-1 text-xs font-medium">
                {UPDATE_FIELD_LABELS[field]}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <Label htmlFor="update-comment" className="text-sm font-semibold">
          제작자 코멘트
        </Label>
        <InputBox count={comment.length} max={DRAFT_LIMITS.updateComment}>
          <BoxedTextarea
            id="update-comment"
            value={comment}
            maxLength={DRAFT_LIMITS.updateComment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="어떤 내용이 달라졌는지 자유롭게 입력해 주세요"
            disabled={empty}
          />
        </InputBox>
        <Label htmlFor="update-notify" className="min-h-11 cursor-pointer gap-2.5 text-sm font-normal">
          <Checkbox id="update-notify" className={TAP} checked={notify} disabled={empty} onCheckedChange={(v) => setNotify(v === true)} />
          업데이트 내용을 팔로워들에게 알림으로 보낼게요
        </Label>
      </section>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={saving} className="h-11">
          닫기
        </Button>
        <Button
          type="button"
          disabled={empty || saving}
          onClick={() => onComplete({ comment: comment.trim(), notify })}
          className="h-11 font-semibold"
        >
          {saving && <Loader2 className="animate-spin" />}
          완료
        </Button>
      </DialogFooter>
    </>
  );
}
