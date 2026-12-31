import type { ReactNode } from "react";
import { Check, ChevronDown, Gift } from "lucide-react";
import { CHECKIN_PLUS_BONUS, EVENT_BONUS_DAYS, POINT_NAME } from "@/lib/config";
import type { getCheckinStatus } from "@/lib/queries/wallet";
import { ATTENDANCE_STAMPS } from "@/lib/rewards-config";
import { cn } from "@/lib/utils";
import { CheckinButton } from "./checkin-button";

type Status = Awaited<ReturnType<typeof getCheckinStatus>>;

/** 출석 체크: 맨 위에 오늘 받을 것과 버튼 하나(받은 뒤에는 다음에 받을 때), 그 아래 누적 출석 도장판(운영하지 않으면 최근 30일). 안내는 접어 둔다. */
export function CheckinCard({ status, verify }: { status: Status; verify?: ReactNode }) {
  const { preview, stamps, free } = status;
  const reward = status.receivedToday?.total ?? preview.total;
  // 받을 보상에 기본보다 더 붙는 것과 다음 도장 보너스만 짧게 적는다.
  const extras = [
    free && `${free.name} 무료 답변 ${status.checkedToday ? (free.left > 0 ? `${free.left}회 남음` : "다 썼어요") : `${free.limit}회`}`,
    !status.receivedToday && preview.attendanceBonus > 0 && `도장 보너스 ${preview.attendanceBonus.toLocaleString()} 포함`,
    !status.receivedToday && preview.club > 0 && `아른 클럽 ${preview.club.toLocaleString()} 포함`,
    !status.receivedToday && preview.welcome > 0 && `웰컴백 ${preview.welcome.toLocaleString()} 포함`,
    (status.receivedToday ? status.receivedToday.plus : preview.plus > 0) && "출석 플러스 포함",
    status.next && `${status.next.inDays}일 더 오면 +${status.next.bonus.toLocaleString()}`,
  ].filter(Boolean).join(" · ");
  return (
    // 화면 폭이 아니라 카드 폭(@container)으로 나눈다. 상점 데스크톱은 지갑 칸 때문에 화면이 넓어도 카드가 좁을 수 있다.
    <div className="@container flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        {verify ?? <CheckinButton primary next track="rewards_checkin" reward={status.checkedToday ? null : reward} className="w-full" />}
        {extras && <p className="text-center text-sub break-keep text-muted-foreground tabular-nums">{extras}</p>}
      </div>

      {stamps ? <StampBoard stamps={stamps} next={status.checkedToday ? 0 : (stamps.filled % ATTENDANCE_STAMPS) + 1} /> : <RecentBoard board={status.board} streak={status.streak} />}

      <details className="group text-label leading-relaxed text-muted-foreground">
        <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 pr-2 text-sub [&::-webkit-details-marker]:hidden">
          출석 안내<ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        </summary>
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
    <div className="flex flex-col gap-2">
      <BoardHead title="출석 도장" value={`${filled}/${ATTENDANCE_STAMPS}`} />
      <ol aria-label={`출석 도장 ${ATTENDANCE_STAMPS}개 중 ${filled}개`} className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: ATTENDANCE_STAMPS }, (_, i) => {
          const day = i + 1;
          const done = day <= filled;
          const bonus = stamps.bonuses.find((b) => b.day === day)?.bonus;
          return (
            <li
              key={day}
              aria-label={`${day}번째 도장 ${done ? "완료" : "전"}${bonus ? `, 보너스 ${bonus.toLocaleString()}${POINT_NAME}` : ""}`}
              className={cn(CELL, "h-11", done ? DONE : bonus ? "border-dashed border-foreground/40" : "text-muted-foreground", day === next && TODAY)}
            >
              {done ? <Check aria-hidden className="size-3.5" /> : bonus ? <Gift aria-hidden className="size-3.5" /> : <span>{day}</span>}
              {bonus && <span className="font-semibold">+{bonus.toLocaleString()}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function RecentBoard({ board, streak }: { board: Status["board"]; streak: number }) {
  const count = board.filter((d) => d.attended).length;
  return (
    <div className="flex flex-col gap-2">
      <BoardHead title="최근 30일" value={`${count}일 출석${streak > 1 ? ` · ${streak}일 연속` : ""}`} />
      <ol className="grid grid-cols-10 gap-1">
        {board.map((d) => {
          const day = Number(d.day.slice(8));
          return (
            <li key={d.day} aria-label={`${d.day} ${d.attended ? "출석" : "미출석"}`}
              className={cn(CELL, "h-8 @md:h-9", d.attended ? DONE : "text-muted-foreground", d.today && TODAY)}>
              {d.attended ? <Check aria-hidden className="size-3.5" /> : <span>{day === 1 ? `${Number(d.day.slice(5, 7))}/1` : day}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const CELL = "flex flex-col items-center justify-center rounded-lg border text-label tabular-nums";
const DONE = "border-transparent bg-foreground text-background";
const TODAY = "ring-2 ring-primary ring-offset-1 ring-offset-card";

function BoardHead({ title, value }: { title: string; value: string }) {
  return (
    <p className="flex items-baseline justify-between gap-2 text-sub text-muted-foreground">
      {title}<span className="tabular-nums">{value}</span>
    </p>
  );
}
