"use client";

import { useTransition } from "react";
import { CalendarCheck, Check, Flame, Gift, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkIn } from "@/lib/actions/rewards";
import { CHECKIN_PLUS_BONUS, EVENT_BONUS_DAYS, POINT_NAME } from "@/lib/config";
import type { getCheckinStatus } from "@/lib/queries/wallet";
import { ATTENDANCE_STAMPS } from "@/lib/rewards-config";
import { cn } from "@/lib/utils";

type Status = Awaited<ReturnType<typeof getCheckinStatus>>;

/** 출석 체크: 오늘 보상과 버튼 하나, 누적 출석 도장판(운영하지 않으면 최근 30일 출석판). 쓰는 곳·기한 같은 안내는 접어 둔다. */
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

  const reward = status.receivedToday?.total ?? preview.total;
  return (
    // 화면 폭이 아니라 카드 폭(@container)으로 나눈다. 상점 데스크톱은 지갑 칸 때문에 화면이 넓어도 카드가 좁을 수 있다.
    <div className="@container flex flex-col gap-4">
      <div className="flex flex-col gap-3 @md:flex-row @md:items-center @md:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-primary/10 text-primary">
            {stamps ? <CalendarCheck className="size-4" /> : <Flame className="size-4" />}
            <span className="text-xs font-bold tabular-nums">{stamps ? `${stamps.filled}/${ATTENDANCE_STAMPS}` : `${status.streak}일`}</span>
          </span>
          <div className="flex min-w-0 flex-col gap-0.5 break-keep">
            <p className="font-bold tabular-nums">
              +{reward.toLocaleString()}{POINT_NAME}
              {free && <span className="font-medium"> · {free.name} 무료 {status.checkedToday ? (free.left > 0 ? `${free.left}회 남음` : "다 썼어요") : `${free.limit}회`}</span>}
            </p>
            {/* 받을 보상에 기본보다 더 붙는 것과 다음 도장 보너스만 짧게 적는다. */}
            <p className="text-xs text-muted-foreground tabular-nums empty:hidden">
              {[
                !status.receivedToday && preview.attendanceBonus > 0 && `도장 보너스 ${preview.attendanceBonus.toLocaleString()} 포함`,
                !status.receivedToday && preview.club > 0 && `아른 클럽 ${preview.club.toLocaleString()} 포함`,
                !status.receivedToday && preview.welcome > 0 && `웰컴백 ${preview.welcome.toLocaleString()} 포함`,
                (status.receivedToday ? status.receivedToday.plus : preview.plus > 0) && "출석 플러스 포함",
                status.next && `${status.next.inDays}일 더 오면 +${status.next.bonus.toLocaleString()}`,
              ].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        {status.checkedToday ? (
          <Button type="button" disabled variant="secondary" className="h-12 shrink-0 rounded-xl px-5 font-semibold disabled:opacity-80">
            <Check /> 오늘 출석 완료
          </Button>
        ) : (
          <Button type="button" onClick={onCheckIn} disabled={pending} className="bg-brand h-12 shrink-0 rounded-xl px-5 text-[15px] font-bold text-white">
            {pending ? <Loader2 className="animate-spin" /> : <CalendarCheck />}
            출석하기
          </Button>
        )}
      </div>

      {stamps ? <StampBoard stamps={stamps} next={status.checkedToday ? 0 : (stamps.filled % ATTENDANCE_STAMPS) + 1} /> : <RecentBoard board={status.board} />}

      <details className="text-xs leading-relaxed text-muted-foreground">
        <summary className="flex min-h-10 w-fit cursor-pointer items-center underline underline-offset-4">출석 안내</summary>
        <ul className="flex flex-col gap-1">
          <li>· 한국 시간 자정에 새로 시작해요.{status.byChat && " 그날 첫 대화를 보내도 출석돼요."}</li>
          <li>· {stamps ? `하루 빠져도 도장은 이어지고, ${ATTENDANCE_STAMPS}개를 다 모으면 새 판을 시작해요.` : "하루라도 빠지면 연속 일수가 1일부터 다시 시작해요."}</li>
          <li>· 보너스 {POINT_NAME}은 받은 날부터 {EVENT_BONUS_DAYS}일 동안 모든 대화 모델에 쓸 수 있어요.</li>
          {free && <li>· 무료 답변은 {free.name}를 고르면 자동으로 쓰고 출석한 날 자정에 끝나요. 긴 답변·생각·유저노트에 드는 {POINT_NAME}은 따로 차감돼요.</li>}
          {status.plus && <li>· 출석 플러스 이용권으로 출석할 때마다 {CHECKIN_PLUS_BONUS.toLocaleString()}{POINT_NAME}을 더 받아요.</li>}
        </ul>
      </details>
    </div>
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
