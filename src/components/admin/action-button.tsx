"use client";

import { useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/actions/result";

/*
 * 서버 액션을 실행하는 버튼. 서버 컴포넌트에서 action.bind(null, ...)로 인자를 묶어 넘긴다.
 * note가 있으면 사유 입력 창을, confirm이 있으면 확인 창을 먼저 띄운다.
 */

export type NoteOptions = { label?: string; placeholder?: string; required?: boolean; defaultValue?: string; maxLength?: number };

type ButtonStyle = Pick<ComponentProps<typeof Button>, "variant" | "size" | "className">;

export function ActionButton({
  action,
  children,
  confirm,
  note,
  success,
  destructive,
  disabled,
  ...style
}: ButtonStyle & {
  action: (note: string) => Promise<ActionResult<unknown>>;
  children: ReactNode;
  confirm?: { title: string; description?: ReactNode; confirmLabel?: string };
  note?: NoteOptions;
  success?: string;
  destructive?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const needsDialog = Boolean(confirm || note);

  function run() {
    startTransition(async () => {
      const result = await action("");
      if (!result.ok) return void toast.error(result.error);
      if (success) toast.success(success);
    });
  }

  return (
    <>
      <Button
        type="button"
        variant={style.variant ?? "outline"}
        size={style.size ?? "sm"}
        className={style.className}
        disabled={disabled || pending}
        onClick={() => (needsDialog ? setOpen(true) : run())}
      >
        {pending && !needsDialog ? <Loader2 className="animate-spin" /> : null}
        {children}
      </Button>
      {needsDialog && (
        <ReasonDialog
          open={open}
          onOpenChange={setOpen}
          title={confirm?.title ?? (typeof children === "string" ? children : "확인")}
          description={confirm?.description}
          confirmLabel={confirm?.confirmLabel ?? "확인"}
          destructive={destructive}
          note={note}
          onConfirm={async (value) => {
            const result = await action(value);
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            if (success) toast.success(success);
            return true;
          }}
        />
      )}
    </>
  );
}

/** 사유(선택/필수)를 받아 확인하는 창. onConfirm이 true를 돌려주면 닫힌다 */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "확인",
  destructive,
  note,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  note?: NoteOptions;
  onConfirm: (note: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  const [value, setValue] = useState(note?.defaultValue ?? "");
  const [pending, startTransition] = useTransition();

  function submit() {
    if (note?.required && !value.trim()) return void toast.error(`${note.label ?? "사유"}를 입력하세요`);
    startTransition(async () => {
      if (await onConfirm(value.trim())) {
        onOpenChange(false);
        setValue(note?.defaultValue ?? "");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        {note && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="admin-reason">
              {note.label ?? "사유"}
              {!note.required && <span className="text-xs font-normal text-muted-foreground">(선택)</span>}
            </Label>
            <Textarea
              id="admin-reason"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={note.placeholder}
              maxLength={note.maxLength ?? 300}
              rows={3}
              className="resize-none"
            />
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            취소
          </Button>
          <Button type="button" variant={destructive ? "destructive" : "default"} onClick={submit} disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
