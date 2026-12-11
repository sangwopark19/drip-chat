import { redirect } from "next/navigation";
import { and, desc, eq, ne } from "drizzle-orm";
import { Download } from "lucide-react";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { POINT_NAME, STAR_NAME, WITHDRAWAL_GRACE_DAYS } from "@/lib/config";
import { getCurrentUser, getPendingWithdrawal } from "@/lib/session";
import { WithdrawalActions } from "./withdrawal-actions";

function dateLabel(date: Date) {
  return date.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** 삭제까지 남은 날 (올림) */
function daysUntil(date: Date) {
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86_400_000));
}

/**
 * 탈퇴 대기 화면(/withdrawal): 남은 기간, 캐릭터 내려받기, 탈퇴 철회.
 * 대기 중이 아니면 로그인 상태에 따라 홈이나 로그인으로 보낸다. 요청 데이터를 읽으므로 <Suspense> 안에서 렌더한다.
 */
export async function WithdrawalPending() {
  const pending = await getPendingWithdrawal();
  if (!pending) redirect((await getCurrentUser()) ? "/" : `/login?next=${encodeURIComponent("/withdrawal")}`);

  const mine = await db
    .select({ id: characters.id, name: characters.name })
    .from(characters)
    .where(and(eq(characters.creatorId, pending.id), ne(characters.status, "deleted")))
    .orderBy(desc(characters.updatedAt));
  const daysLeft = daysUntil(pending.deadline);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold tracking-tight">탈퇴 대기 중인 계정이에요</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {dateLabel(pending.deadline)}에 계정이 삭제돼요{daysLeft > 0 ? ` (${daysLeft}일 남음)` : ""}. 그 전에 탈퇴를 철회하면 그대로 다시 이용할 수 있어요.
        </p>
      </div>

      {/* 로그인 화면과 같은 결: 안내는 상자 대신 가는 선 사이에 둔다 */}
      <ul className="flex flex-col gap-1.5 border-y border-border/60 py-4 text-xs leading-relaxed text-muted-foreground">
        {mine.length > 0 && <li>· 공개했던 캐릭터는 지금 비공개 상태예요. 철회하면 다시 공개돼요.</li>}
        <li>
          · 삭제되면 {POINT_NAME}·{STAR_NAME}·대화 기록·캐릭터가 사라져요. 다른 이용자의 대화방에는 지난 대화만 남아요.
        </li>
        <li>· 자동 충전 카드는 탈퇴를 신청할 때 삭제했어요. 철회한 뒤 필요하면 다시 등록해 주세요.</li>
      </ul>

      {mine.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="font-serif text-base font-bold tracking-tight">내 캐릭터 내려받기</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            설정·프롬프트·시작 상황·로어북을 파일로 받을 수 있어요. 삭제된 뒤에는 받을 수 없어요({WITHDRAWAL_GRACE_DAYS}일 대기).
          </p>
          <ul className="flex max-h-56 flex-col overflow-y-auto rounded-2xl border border-border/60 bg-card px-3">
            {mine.map((c) => (
              <li key={c.id} className="border-b border-border/50 last:border-b-0">
                <a
                  href={`/api/characters/${c.id}/export`}
                  download
                  className="flex h-11 items-center justify-between gap-2 text-[13px] hover:text-foreground/80"
                >
                  <span className="truncate">{c.name || "이름 없는 캐릭터"}</span>
                  <Download className="size-4 shrink-0 text-muted-foreground" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <WithdrawalActions />
    </div>
  );
}
