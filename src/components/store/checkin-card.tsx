"use client";

import { useTransition } from "react";
import { CalendarCheck, Check, Flame, Gift, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkIn } from "@/lib/actions/rewards";
import { CHECKIN_PLUS_BONUS, EVENT_BONUS_DAYS, POINT_NAME } from "@/lib/config";
import type { getCheckinStatus } from "@/lib/queries/wallet";
import { cn } from "@/lib/utils";

type Status = Awaited<ReturnType<typeof getCheckinStatus>>;

/** 출석 체크: 연속 일수, 오늘 보상, 다음 누적 출석 보너스, 최근 30일 출석판 */
export function CheckinCard({ status }: { status: Status }) {
  const [pending, startTransition] = useTransition();
  const { preview } = status;

  function onCheckIn() {
    startTransition(async () => {
      const result = await checkIn();
      if (!result.ok) return void toast.error(result.error);
      const extra = result.data.attendanceBonus > 0 ? ` (이달 ${result.data.monthDays}일째 보너스 포함)` : "";
      toast.success(`출석 완료! ${result.data.reward.toLocaleString()}${POINT_NAME}을 받았어요${extra}`);
    });
  }

  return (
    // 화면 폭이 아니라 카드 폭(@container)으로 나눈다. 상점 데스크톱은 지갑 칸 때문에 화면이 넓어도 카드가 좁을 수 있다.
    <div className="@container flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-2xl bg-muted/50 p-4 @md:flex-row @md:items-center @md:justify-between">
        <div className="flex items-center gap-3">
          <span className="bg-brand flex size-12 shrink-0 flex-col items-center justify-center rounded-2xl text-white shadow-lg shadow-primary/20">
            <Flame className="size-4" />
            <span className="text-xs font-bold tabular-nums">{status.streak}일</span>
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm font-semibold">
              {status.streak > 0 ? `${status.streak}일 연속 출석 중` : "오늘부터 연속 출석을 시작해 보세요"}
            </p>
            <p className="text-xs text-muted-foreground">
              {status.checkedToday ? "오늘 받은 보상" : "오늘 받을 보상"}{" "}
              <b className="font-semibold text-foreground tabular-nums">
                {(status.receivedToday?.total ?? preview.total).toLocaleString()}
                {POINT_NAME}
              </b>
              {/* 받은 보상은 지급 기록만 보여 준다. 내역(기본·연속·플러스)은 지금 설정으로 계산한 받을 보상에만 붙인다. */}
              {status.receivedToday ? (
                status.receivedToday.plus && <span> (출석 플러스 포함)</span>
              ) : (
                <span className="tabular-nums">
                  {" "}
                  = 기본 {preview.base.toLocaleString()}
                  {preview.attendanceBonus > 0 && ` + 누적 ${preview.attendanceBonus.toLocaleString()}`}
                  {preview.club > 0 && ` + 아른 클럽 ${preview.club.toLocaleString()}`}
                  {preview.welcome > 0 && ` + 웰컴백 ${preview.welcome.toLocaleString()}`}
                  {preview.plus > 0 && ` + 플러스 ${preview.plus.toLocaleString()}`}
                </span>
              )}
            </p>
          </div>
        </div>
        {status.checkedToday ? (
          <Button type="button" disabled variant="secondary" className="h-10 rounded-xl px-4 font-semibold disabled:opacity-80">
            <Check /> 오늘 출석 완료
          </Button>
        ) : (
          <Button type="button" onClick={onCheckIn} disabled={pending} className="bg-brand h-10 rounded-xl px-4 font-semibold text-white">
            {pending ? <Loader2 className="animate-spin" /> : <CalendarCheck />}
            출석하고 {preview.total.toLocaleString()}
            {POINT_NAME} 받기
          </Button>
        )}
      </div>

      {status.next && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Gift className="size-3.5 shrink-0 text-primary" />
          <span>
            {status.checkedToday ? "" : "오늘 출석 후 "}
            이달 {status.next.inDays}일 더 출석하면 누적 {status.next.day}일 보너스{" "}
            <b className="font-semibold text-primary">+{status.next.bonus.toLocaleString()}</b>
            {POINT_NAME}을 더 드려요.
          </span>
        </p>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">최근 30일</span>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {status.board.filter((d) => d.attended).length}일 출석
          </span>
        </div>
        <ol className="grid grid-cols-6 gap-1.5 @md:grid-cols-10">
          {status.board.map((d, i) => {
            const dayOfMonth = Number(d.day.slice(8));
            const label = i === 0 || dayOfMonth === 1 ? `${Number(d.day.slice(5, 7))}/${dayOfMonth}` : String(dayOfMonth);
            return (
              <li
                key={d.day}
                aria-label={`${d.day} ${d.attended ? "출석" : "미출석"}`}
                className={cn(
                  "flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg border text-[10px] tabular-nums",
                  d.attended ? "border-primary/40 bg-primary/15 text-primary" : "border-border/60 text-muted-foreground",
                  d.today && "ring-2 ring-primary/60 ring-offset-1 ring-offset-card",
                )}
              >
                {d.attended ? <Check className="size-3.5" /> : <span className="size-1.5 rounded-full bg-muted-foreground/30" />}
                <span>{label}</span>
              </li>
            );
          })}
        </ol>
      </div>

      <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
        <li>· 하루라도 빠지면 연속 일수가 1일부터 다시 시작해요.{status.next && " 누적 출석 보너스는 빠진 날과 상관없이 이달 출석한 날을 세고, 매달 1일에 다시 세요."}</li>
        <li>· 출석 보상은 보너스 {POINT_NAME}으로, 받은 날부터 {EVENT_BONUS_DAYS}일 동안 쓸 수 있어요.</li>
        {status.plus && (
          <li className="flex flex-wrap items-center gap-1">
            <Sparkles className="size-3 text-primary" />
            출석 플러스 이용권으로 출석할 때마다 {CHECKIN_PLUS_BONUS.toLocaleString()}
            {POINT_NAME}을 더 받고 있어요.
          </li>
        )}
      </ul>
    </div>
  );
}
