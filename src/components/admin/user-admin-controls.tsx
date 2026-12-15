"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Loader2, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { revokeAdultVerification } from "@/app/(main)/admin/actions";
import { adjustUserPoints, adjustUserStars, setClubTier, setCreatorGrade, setFoundingStatus, setUserRole } from "@/lib/actions/admin-users";
import { CLUB_TIERS } from "@/lib/club-tiers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { GRANT_NOTE, isTestGrantReason, TEST_GRANT_ERROR } from "@/lib/admin-point-grant";
import { FOUNDING_NAME, POINT_NAME, STAR_NAME } from "@/lib/config";

const EXPIRY_OPTIONS = [
  { value: "7", label: "7일" },
  { value: "30", label: "30일" },
  { value: "90", label: "90일" },
  { value: "365", label: "1년" },
  { value: "none", label: "만료 없음" },
] as const;

/** 드립 지급·회수 (유료/보너스/개발용 선택, 보너스·개발용 지급은 유효기간 선택) */
export function PointAdjustForm({ userId, paidGrantOpen }: { userId: string; paidGrantOpen: boolean }) {
  const [direction, setDirection] = useState<"grant" | "revoke">("grant");
  const [pickedKind, setKind] = useState<keyof typeof GRANT_NOTE>("bonus");
  const [amount, setAmount] = useState("");
  const [expiry, setExpiry] = useState<string>("30");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const paidHidden = direction === "grant" && !paidGrantOpen;
  const kind = paidHidden && pickedKind === "paid" ? "bonus" : pickedKind;
  const paidGrant = direction === "grant" && kind === "paid";
  const blocked = paidGrant && isTestGrantReason(reason);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const n = Number(amount);
    if (!Number.isInteger(n) || n <= 0) return void toast.error("수량은 1 이상의 정수로 입력하세요");
    if (!reason.trim()) return void toast.error("사유를 입력하세요");
    if (blocked) return void toast.error(TEST_GRANT_ERROR);
    if (paidGrant && !window.confirm(`실결제 내역을 확인했나요? 유료 ${POINT_NAME} ${n.toLocaleString()}개를 지급하면 후원과 제작자 현금 정산에 쓰여요.`)) return;
    startTransition(async () => {
      const result = await adjustUserPoints({
        userId,
        direction,
        kind,
        paidConfirmed: paidGrant,
        amount: n,
        expiresInDays: expiry === "none" ? null : Number(expiry),
        reason,
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success(`${n.toLocaleString()} ${POINT_NAME} ${direction === "grant" ? "지급" : "회수"} 완료 · 잔액 ${result.data.balance.toLocaleString()}`);
      setAmount("");
      setReason("");
      if (paidGrant) setKind("bonus");
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={direction}
          onValueChange={(v) => {
            if (v !== "grant" && v !== "revoke") return;
            // 회수할 때 고른 유료가 다음 지급에 남지 않게 한다.
            if (v === "grant" && pickedKind === "paid") setKind("bonus");
            setDirection(v);
          }}
        >
          <ToggleGroupItem value="grant" className="px-3">
            <Plus /> 지급
          </ToggleGroupItem>
          <ToggleGroupItem value="revoke" className="px-3">
            <Minus /> 회수
          </ToggleGroupItem>
        </ToggleGroup>
        <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={(v) => v && setKind(v as keyof typeof GRANT_NOTE)}>
          <ToggleGroupItem value="bonus" className="px-3">
            보너스
          </ToggleGroupItem>
          <ToggleGroupItem value="dev" className="px-3">
            개발용
          </ToggleGroupItem>
          {!paidHidden && (
            <ToggleGroupItem value="paid" className="px-3">
              유료
            </ToggleGroupItem>
          )}
        </ToggleGroup>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder={`수량 (${POINT_NAME})`}
          aria-label="수량"
          className="h-9 rounded-xl"
        />
        {direction === "grant" && kind !== "paid" && (
          <Select value={expiry} onValueChange={setExpiry}>
            <SelectTrigger className="h-9 w-full rounded-xl sm:w-32" aria-label="유효기간">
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
      <div className="flex gap-2">
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={100}
          placeholder="사유 (거래 내역·알림에 보여요)"
          aria-label="사유"
          className="h-9 flex-1 rounded-xl"
        />
        <Button type="submit" disabled={pending || blocked} variant={direction === "revoke" ? "destructive" : "default"} className="h-9 rounded-xl px-3.5">
          {pending && <Loader2 className="animate-spin" />}
          {direction === "grant" ? "지급" : "회수"}
        </Button>
      </div>
      {direction === "grant" && <p className={paidGrant ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{GRANT_NOTE[kind]}</p>}
      {blocked && <p role="alert" className="text-xs text-destructive">{TEST_GRANT_ERROR}</p>}
    </form>
  );
}

export function StarAdjustForm({ userId }: { userId: string }) {
  const [direction, setDirection] = useState<"grant" | "revoke">("grant");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const n = Number(amount);
    if (!Number.isInteger(n) || n <= 0) return void toast.error("수량은 1 이상의 정수로 입력하세요");
    if (!reason.trim()) return void toast.error("사유를 입력하세요");
    startTransition(async () => {
      const result = await adjustUserStars({ userId, direction, amount: n, reason });
      if (!result.ok) return void toast.error(result.error);
      toast.success(`${n.toLocaleString()} ${STAR_NAME} ${direction === "grant" ? "지급" : "회수"} 완료`);
      setAmount("");
      setReason("");
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={direction}
          onValueChange={(v) => v && setDirection(v as "grant" | "revoke")}
        >
          <ToggleGroupItem value="grant" className="px-3">
            <Plus /> 지급
          </ToggleGroupItem>
          <ToggleGroupItem value="revoke" className="px-3">
            <Minus /> 회수
          </ToggleGroupItem>
        </ToggleGroup>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder={`수량 (${STAR_NAME})`}
          aria-label="플로린 수량"
          className="h-9 rounded-xl"
        />
      </div>
      <div className="flex gap-2">
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={100}
          placeholder="사유"
          aria-label="플로린 조정 사유"
          className="h-9 flex-1 rounded-xl"
        />
        <Button type="submit" disabled={pending} variant={direction === "revoke" ? "destructive" : "default"} className="h-9 rounded-xl px-3.5">
          {pending && <Loader2 className="animate-spin" />}
          {direction === "grant" ? "지급" : "회수"}
        </Button>
      </div>
    </form>
  );
}

export function RoleSelect({ userId, role, isSelf }: { userId: string; role: string; isSelf: boolean }) {
  const [pending, startTransition] = useTransition();
  return (
    <Select
      value={role === "admin" ? "admin" : "user"}
      disabled={pending || isSelf}
      onValueChange={(v) =>
        startTransition(async () => {
          const result = await setUserRole(userId, v as "user" | "admin");
          if (!result.ok) return void toast.error(result.error);
          toast.success(v === "admin" ? "관리자 권한을 줬어요" : "일반 사용자로 바꿨어요");
        })
      }
    >
      <SelectTrigger className="h-9 w-36 rounded-xl" aria-label="역할">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        <SelectItem value="user">일반 사용자</SelectItem>
        <SelectItem value="admin">관리자</SelectItem>
      </SelectContent>
    </Select>
  );
}

/** 성인 인증 해제(운영자는 성인 인증을 줄 수 없다). 인증이 없으면 버튼을 끈다 */
export function AdultRevokeButton({ userId, verified }: { userId: string; verified: boolean }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!verified || pending}
      className="h-9 rounded-xl"
      onClick={() => {
        if (!window.confirm("이 사용자의 성인 인증을 해제할까요? 성인 콘텐츠 보기도 함께 꺼져요.")) return;
        startTransition(async () => {
          const result = await revokeAdultVerification({ userId, note: "사용자 상세에서 해제" });
          if (!result.ok) return void toast.error(result.error);
          toast.success("성인 인증을 해제했어요");
        });
      }}
    >
      {pending && <Loader2 className="animate-spin" />}
      인증 해제
    </Button>
  );
}

export function GradeSelect({ userId, grade, grades }: { userId: string; grade: string; grades: { id: string; label: string }[] }) {
  const [pending, startTransition] = useTransition();
  return (
    <Select
      value={grade}
      disabled={pending}
      onValueChange={(v) =>
        startTransition(async () => {
          const result = await setCreatorGrade(userId, v);
          if (!result.ok) return void toast.error(result.error);
          toast.success("제작자 등급을 바꿨어요");
        })
      }
    >
      <SelectTrigger className="h-9 w-36 rounded-xl" aria-label="제작자 등급">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {grades.map((g) => (
          <SelectItem key={g.id} value={g.id}>
            {g.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const FOUNDING_OPTIONS = [
  { value: "none", label: "아님" },
  { value: "active", label: "활동 중" },
  { value: "resting", label: "휴식 중" },
  { value: "revoked", label: "박탈" },
] as const;

/** 파운딩 제작자 상태·기수 (lib/actions/admin-users.ts setFoundingStatus). 박탈은 사유를 받는다 */
export function FoundingSelect({ userId, status, cohort }: { userId: string; status: string; cohort: number | null }) {
  const [pending, startTransition] = useTransition();
  const [cohortText, setCohortText] = useState(cohort ? String(cohort) : "");
  const save = (next: string) =>
    startTransition(async () => {
      const value = next === "none" ? "" : next;
      const reason = value === "revoked" ? (window.prompt("박탈 사유 (중대 위반 제재)") ?? "").trim() : "";
      if (value === "revoked" && !reason) return;
      const n = Number(cohortText);
      const result = await setFoundingStatus({
        targetId: userId,
        status: value as "" | "active" | "resting" | "revoked",
        cohort: Number.isInteger(n) && n > 0 ? n : null,
        reason,
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success(`${FOUNDING_NAME} 상태를 바꿨어요`);
    });
  return (
    <div className="flex items-center gap-2">
      <Input
        value={cohortText}
        onChange={(e) => setCohortText(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
        placeholder="기수"
        aria-label={`${FOUNDING_NAME} 기수`}
        className="h-9 w-16 rounded-xl"
      />
      <Select value={status || "none"} disabled={pending} onValueChange={save}>
        <SelectTrigger className="h-9 w-28 rounded-xl" aria-label={`${FOUNDING_NAME} 상태`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {FOUNDING_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** 아른 클럽 등급 지정 (대공 초청·바로잡기) */
export function ClubTierSelect({ userId, tier }: { userId: string; tier: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Select
      value={tier}
      disabled={pending}
      onValueChange={(v) =>
        startTransition(async () => {
          const reason = (window.prompt("등급을 바꾸는 사유 (예: 대공 초청)") ?? "").trim();
          const result = await setClubTier(userId, v, reason);
          if (!result.ok) return void toast.error(result.error);
          toast.success("아른 클럽 등급을 바꿨어요");
        })
      }
    >
      <SelectTrigger className="h-9 w-28 rounded-xl" aria-label="아른 클럽 등급">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {CLUB_TIERS.map((t) => (
          <SelectItem key={t.id} value={t.id}>
            {t.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function FieldRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
      <div className="flex min-w-0 flex-col">
        <Label className="text-sm">{label}</Label>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}
