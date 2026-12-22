"use client";

import { useTransition } from "react";
import { CalendarCheck, Check, Coins, Flame, Gift, Loader2, MessageCircle, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkIn } from "@/lib/actions/rewards";
import { CHECKIN_PLUS_BONUS, EVENT_BONUS_DAYS, POINT_NAME } from "@/lib/config";
import type { getCheckinStatus } from "@/lib/queries/wallet";
import { ATTENDANCE_STAMPS } from "@/lib/rewards-config";
import { cn } from "@/lib/utils";

type Status = Awaited<ReturnType<typeof getCheckinStatus>>;

/** 출석 체크: 오늘 보상, 받은 것을 어디에 언제까지 쓰는지, 누적 출석 도장판(운영하지 않으면 최근 30일 출석판) */
export function CheckinCard({ status }: { status: Status }) {
  const [pending, startTransition] = useTransition();
  const { preview, stamps, free } = status;

  function onCheckIn() {
    startTransition(async () => {
      const result = await checkIn();
      if (!result.ok) return void toast.error(result.error);
      const { reward, attendanceBonus, stamp } = result.data;
      toast.success(`출석 완료! ${reward.toLocaleString()}${POINT_NAME}을 받았어요${attendanceBonus > 0 ? ` (${stamp}번째 도장 보너스 포함)` : ""}`, {
        description: free ? `${free.name} 무료 답변 ${free.limit}회도 오늘 자정까지 쓸 수 있어요.` : undefined,
      });
    });
  }

  return (
    // 화면 폭이 아니라 카드 폭(@container)으로 나눈다. 상점 데스크톱은 지갑 칸 때문에 화면이 넓어도 카드가 좁을 수 있다.
    <div className="@container flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-2xl bg-muted/50 p-4 @md:flex-row @md:items-center @md:justify-between">
        <div className="flex items-center gap-3">
          <span className="bg-brand flex size-12 shrink-0 flex-col items-center justify-center rounded-2xl text-white shadow-lg shadow-primary/20">
            {stamps ? <CalendarCheck className="size-4" /> : <Flame className="size-4" />}
            <span className="text-xs font-bold tabular-nums">{stamps ? `${stamps.filled}/${ATTENDANCE_STAMPS}` : `${status.streak}일`}</span>
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm font-semibold">
              {stamps
                ? `출석 도장 ${stamps.filled}개를 모았어요`
                : status.streak > 0 ? `${status.streak}일 연속 출석 중` : "오늘부터 연속 출석을 시작해 보세요"}
            </p>
            <p className="text-xs text-muted-foreground">
              {status.checkedToday ? "오늘 받은 보상" : "오늘 받을 보상"}{" "}
              <b className="font-semibold text-foreground tabular-nums">
                {(status.receivedToday?.total ?? preview.total).toLocaleString()}
                {POINT_NAME}
              </b>
              {/* 받은 보상은 지급 기록만 보여 준다. 내역(기본·누적·플러스)은 지금 설정으로 계산한 받을 보상에만 붙인다. */}
              {status.receivedToday ? (
                status.receivedToday.plus && <span> (출석 플러스 포함)</span>
              ) : (
                <span className="tabular-nums">
                  {" "}
                  = 기본 {preview.base.toLocaleString()}
                  {preview.attendanceBonus > 0 && ` + 도장 보너스 ${preview.attendanceBonus.toLocaleString()}`}
                  {preview.club > 0 && ` + 아른 클럽 ${preview.club.toLocaleString()}`}
                  {preview.welcome > 0 && ` + 웰컴백 ${preview.welcome.toLocaleString()}`}
                  {preview.plus > 0 && ` + 플러스 ${preview.plus.toLocaleString()}`}
                </span>
              )}
            </p>
            {status.byChat && !status.checkedToday && (
              <p className="text-xs text-muted-foreground">버튼을 누르지 않아도 오늘 첫 대화를 보내면 출석돼요.</p>
            )}
          </div>
        </div>
        {status.checkedToday ? (
          <Button type="button" disabled variant="secondary" className="h-10 shrink-0 rounded-xl px-4 font-semibold disabled:opacity-80">
            <Check /> 오늘 출석 완료
          </Button>
        ) : (
          <Button type="button" onClick={onCheckIn} disabled={pending} className="bg-brand h-10 shrink-0 rounded-xl px-4 font-semibold text-white">
            {pending ? <Loader2 className="animate-spin" /> : <CalendarCheck />}
            출석하고 {preview.total.toLocaleString()}
            {POINT_NAME} 받기
          </Button>
        )}
      </div>

      {/* 두 보상은 쓰는 곳과 기한이 달라 나란히 보여 준다. */}
      {free && (
        <ul aria-label="출석 보상을 쓰는 곳" className="grid gap-2 @md:grid-cols-2">
          <Benefit icon={Coins} title={`보너스 ${POINT_NAME}`} value={`+${(status.receivedToday?.total ?? preview.total).toLocaleString()}`}>
            모든 대화 모델에 쓸 수 있어요. 받은 날부터 {EVENT_BONUS_DAYS}일
          </Benefit>
          <Benefit
            icon={MessageCircle}
            title={`${free.name} 무료 답변`}
            value={status.checkedToday ? (free.left > 0 ? `${free.left}회 남음` : "모두 썼어요") : `${free.limit}회`}
          >
            대화방에서 {free.name}를 고르면 자동으로 써요. 출석한 날 자정까지
          </Benefit>
        </ul>
      )}

      {status.next && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Gift className="size-3.5 shrink-0 text-primary" />
          <span>
            {status.checkedToday ? "" : "오늘 출석한 뒤 "}
            {status.next.inDays}일 더 출석하면 {status.next.day}번째 도장 보너스{" "}
            <b className="font-semibold text-primary">+{status.next.bonus.toLocaleString()}</b>
            {POINT_NAME}을 더 드려요.
          </span>
        </p>
      )}

      {stamps ? <StampBoard stamps={stamps} next={status.checkedToday ? 0 : (stamps.filled % ATTENDANCE_STAMPS) + 1} /> : <RecentBoard board={status.board} />}

      <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
        {stamps ? (
          <li>· 출석한 날마다 도장을 하나씩 찍어요. 하루 빠져도 도장은 그대로 이어지고, {ATTENDANCE_STAMPS}개를 다 모으면 새 판을 시작해요.</li>
        ) : (
          <li>· 하루라도 빠지면 연속 일수가 1일부터 다시 시작해요.</li>
        )}
        <li>· 출석 보상은 보너스 {POINT_NAME}으로, 받은 날부터 {EVENT_BONUS_DAYS}일 동안 쓸 수 있어요.</li>
        {free && (
          <li>
            · 무료 답변은 {POINT_NAME}이 아니라 횟수라 지갑 잔액에는 보이지 않아요. 출력량·생각·유저노트처럼 켜 둔 옵션의 추가 {POINT_NAME}은 그대로 차감돼요.
          </li>
        )}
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

function Benefit({ icon: Icon, title, value, children }: { icon: typeof Coins; title: string; value: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 rounded-xl border border-border/70 px-3 py-2.5">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-[13px] font-semibold">
          <span>{title}</span>
          <span className="text-primary tabular-nums">{value}</span>
        </p>
        <p className="text-xs leading-relaxed break-keep text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

/** 28칸 도장판. next는 오늘 출석하면 찍을 칸(이미 출석했으면 0). 판을 다 채운 날에는 그대로 보여 주고 다음 날 새 판으로 바뀐다. */
function StampBoard({ stamps, next }: { stamps: NonNullable<Status["stamps"]>; next: number }) {
  // 어제 판을 다 채웠으면 오늘은 빈 판에서 시작한다.
  const filled = next === 1 ? 0 : stamps.filled;
  return (
    <ol aria-label={`출석 도장 ${ATTENDANCE_STAMPS}개 중 ${filled}개`} className="grid grid-cols-7 gap-1.5">
      {Array.from({ length: ATTENDANCE_STAMPS }, (_, i) => {
        const day = i + 1;
        const done = day <= filled;
        const bonus = stamps.bonuses.find((b) => b.day === day)?.bonus;
        return (
          <li
            key={day}
            aria-label={`${day}번째 도장 ${done ? "완료" : "전"}${bonus ? `, 보너스 ${bonus.toLocaleString()}${POINT_NAME}` : ""}`}
            className={cn(
              "flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg border text-[11px] tabular-nums @md:aspect-[3/2]",
              done ? "border-primary/40 bg-primary/15 text-primary" : bonus ? "border-primary/40 border-dashed text-foreground" : "border-border/60 text-muted-foreground",
              day === next && "ring-2 ring-primary/60 ring-offset-1 ring-offset-card",
            )}
          >
            {done ? <Check aria-hidden className="size-3.5" /> : bonus ? <Gift aria-hidden className="size-3.5 text-primary" /> : <span>{day}</span>}
            {bonus && <span className="font-semibold">+{bonus.toLocaleString()}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function RecentBoard({ board }: { board: Status["board"] }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">최근 30일</span>
        <span className="text-[11px] text-muted-foreground tabular-nums">{board.filter((d) => d.attended).length}일 출석</span>
      </div>
      <ol className="grid grid-cols-6 gap-1.5 @md:grid-cols-10">
        {board.map((d, i) => {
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
  );
}
