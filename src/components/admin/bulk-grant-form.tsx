"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { grantPointsBulk } from "@/lib/actions/admin-users";
import { BULK_GRANT_MAX, parseRecipients } from "@/lib/bulk-recipients";
import { GRANT_NOTE, isTestGrantReason, TEST_GRANT_ERROR } from "@/lib/admin-point-grant";
import { FOUNDING_NAME, POINT_NAME } from "@/lib/config";

type Kind = keyof typeof GRANT_NOTE;

const EXPIRY_OPTIONS = [
  { value: "30", label: "30일" },
  { value: "60", label: "60일" },
  { value: "90", label: "90일" },
  { value: "365", label: "1년" },
  { value: "none", label: "만료 없음" },
] as const;

/** 여러 사용자에게 같은 드립을 한 번에 지급한다 (lib/actions/admin-users.ts grantPointsBulk) */
export function BulkGrantForm({ paidGrantOpen }: { paidGrantOpen: boolean }) {
  const [recipients, setRecipients] = useState("");
  const [kind, setKind] = useState<Kind>("dev");
  const [amount, setAmount] = useState("30000");
  const [expiry, setExpiry] = useState<string>("60");
  const [reason, setReason] = useState("");
  const [founding, setFounding] = useState(false);
  const [cohort, setCohort] = useState("1");
  const [result, setResult] = useState<{ granted: number; notFound: string[]; failed: string[] } | null>(null);
  const [pending, startTransition] = useTransition();
  const count = useMemo(() => parseRecipients(recipients).items.length, [recipients]);
  const blocked = kind === "paid" && isTestGrantReason(reason);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const n = Number(amount);
    if (!Number.isInteger(n) || n <= 0) return void toast.error("수량은 1 이상의 정수로 입력하세요");
    if (!count) return void toast.error("받을 사람을 입력하세요");
    if (count > BULK_GRANT_MAX) return void toast.error(`한 번에 ${BULK_GRANT_MAX.toLocaleString()}명까지 지급할 수 있어요`);
    if (!reason.trim()) return void toast.error("사유를 입력하세요");
    if (blocked) return void toast.error(TEST_GRANT_ERROR);
    const cohortNumber = founding ? Number(cohort) : null;
    if (founding && !(Number.isInteger(cohortNumber) && cohortNumber! > 0)) return void toast.error(`${FOUNDING_NAME} 기수는 1 이상의 정수로 입력하세요`);
    const warning = kind === "paid" ? "모두의 실결제 내역을 확인했나요? 유료 지급분은 후원과 제작자 현금 정산에 쓰여요.\n" : "";
    if (!window.confirm(`${warning}${count.toLocaleString()}명에게 ${n.toLocaleString()} ${POINT_NAME}씩 지급할까요?`)) return;
    startTransition(async () => {
      const res = await grantPointsBulk({
        recipients,
        kind,
        paidConfirmed: kind === "paid",
        amount: n,
        expiresInDays: expiry === "none" ? null : Number(expiry),
        reason,
        foundingCohort: cohortNumber,
      });
      if (!res.ok) return void toast.error(res.error);
      setResult(res.data);
      toast.success(`${res.data.granted.toLocaleString()}명에게 지급했어요`);
      if (!res.data.notFound.length && !res.data.failed.length) {
        setRecipients("");
        if (kind === "paid") setKind("dev");
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="bulk-recipients">받을 사람 ({count.toLocaleString()}명)</Label>
        <Textarea
          id="bulk-recipients"
          value={recipients}
          onChange={(e) => setRecipients(e.target.value)}
          placeholder={"가입 이메일 또는 사용자 ID를 한 줄에 하나씩 (쉼표·공백으로 나눠도 돼요)\nwriter1@example.com\nwriter2@example.com"}
          className="min-h-36 font-mono text-xs"
        />
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={(v) => v && setKind(v as Kind)}>
          <ToggleGroupItem value="dev" className="px-3">
            개발용
          </ToggleGroupItem>
          <ToggleGroupItem value="bonus" className="px-3">
            보너스
          </ToggleGroupItem>
          {paidGrantOpen && (
            <ToggleGroupItem value="paid" className="px-3">
              유료
            </ToggleGroupItem>
          )}
        </ToggleGroup>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-label={`1명당 ${POINT_NAME}`}
          className="h-9 w-36 rounded-xl"
        />
        {kind !== "paid" && (
          <Select value={expiry} onValueChange={setExpiry}>
            <SelectTrigger className="h-9 w-32 rounded-xl" aria-label="유효기간">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {EXPIRY_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  유효 {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <p className={kind === "paid" ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{GRANT_NOTE[kind]}</p>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <Checkbox checked={founding} onCheckedChange={(v) => setFounding(v === true)} />
        받은 사람을 {FOUNDING_NAME}로 지정
        {founding && (
          <>
            <Input
              value={cohort}
              onChange={(e) => setCohort(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
              aria-label={`${FOUNDING_NAME} 기수`}
              className="h-8 w-14 rounded-lg"
            />
            기 <span className="text-xs text-muted-foreground">(배분율 +3%p, 박탈된 사람은 건너뛰어요)</span>
          </>
        )}
      </label>
      <div className="flex gap-2">
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={100}
          placeholder="사유 (거래 내역·알림에 보여요, 예: 클로즈베타 1기 개발용)"
          aria-label="사유"
          className="h-9 flex-1 rounded-xl"
        />
        <Button type="submit" disabled={pending || blocked} className="h-9 rounded-xl px-3.5">
          {pending ? <Loader2 className="animate-spin" /> : <Send />}
          지급
        </Button>
      </div>
      {blocked && <p role="alert" className="text-xs text-destructive">{TEST_GRANT_ERROR}</p>}
      {result && (
        <div className="flex flex-col gap-1 rounded-xl border bg-muted/40 p-3 text-xs">
          <p>지급 {result.granted.toLocaleString()}명</p>
          {result.notFound.length > 0 && (
            <p className="break-all text-amber-500">
              못 찾음 {result.notFound.length}명: {result.notFound.join(", ")}
            </p>
          )}
          {result.failed.length > 0 && (
            <p className="break-all text-destructive">
              실패 {result.failed.length}명(사용자 ID): {result.failed.join(", ")}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
