"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { Ban } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SUSPEND_DAYS, SUSPEND_REASONS, suspendDaysLabel } from "@/lib/actions/admin-options";
import type { ActionResult } from "@/lib/actions/result";
import { ReasonDialog } from "./action-button";

/** 기간·사유 유형을 골라 이용 정지한다. 서버 컴포넌트에서 suspendUser.bind(null, userId) 등을 넘긴다 */
export function SuspendButton({
  action,
  children,
  description,
  variant = "destructive",
  size = "sm",
}: {
  action: (days: number, reason: string) => Promise<ActionResult<unknown>>;
  children?: ReactNode;
  description?: ReactNode;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
}) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState("7");
  const [kind, setKind] = useState<string>(SUSPEND_REASONS[1]);
  const [detail, setDetail] = useState("");

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        {children ?? (
          <>
            <Ban /> 이용 정지
          </>
        )}
      </Button>
      <ReasonDialog
        open={open}
        onOpenChange={setOpen}
        title="이용 정지"
        description={description ?? "정지하면 모든 기기에서 바로 로그아웃되고, 기간이 끝날 때까지 로그인·대화·작성이 막혀요."}
        confirmLabel="정지하기"
        destructive
        onConfirm={async () => {
          const reason = detail.trim() ? `${kind} - ${detail.trim()}` : kind;
          const result = await action(Number(days), reason);
          if (!result.ok) {
            toast.error(result.error);
            return false;
          }
          toast.success(`${suspendDaysLabel(Number(days))} 이용 정지했어요`);
          setDetail("");
          return true;
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label>기간</Label>
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {SUSPEND_DAYS.map((d) => (
                  <SelectItem key={d} value={String(d)}>
                    {suspendDaysLabel(d)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>사유 유형</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {SUSPEND_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="suspend-detail">
            상세 사유 <span className="text-xs font-normal text-muted-foreground">(선택, 사용자에게 보여요)</span>
          </Label>
          <Input
            id="suspend-detail"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            maxLength={150}
            placeholder="예: 다른 이용자에게 반복적으로 욕설"
          />
        </div>
      </ReasonDialog>
    </>
  );
}
