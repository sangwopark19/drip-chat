import Link from "next/link";
import { CalendarClock, ChevronRight, Clock, Coins, Star } from "lucide-react";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import { PAID_EXPIRY_NOTICE_DAYS } from "@/lib/paid-expiry";
import { getWalletSummary } from "@/lib/queries/wallet";
import { formatDay } from "./format";

/**
 * 상점 지갑: 보유 크라운(충전·보너스·곧 만료), 충전 크라운 유효기간, 보유 플로린.
 * 좁은 화면에서는 결제 잔액과 제작자 수익을 구분하고 유효기간을 바로 아래에 둔다.
 */
export async function WalletCard({ userId, chargeHref }: { userId: string; chargeHref: string }) {
  const wallet = await getWalletSummary(userId);
  const paid = wallet.paidValidity;
  return (
    <section aria-label={`보유 ${POINT_NAME}`} className="grid min-w-0 grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-y-2 lg:grid-cols-1 lg:gap-y-4 lg:rounded-2xl lg:border lg:bg-card lg:p-6">
      <div className="flex flex-col gap-0.5">
        <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
          <Coins aria-hidden className="size-4 text-primary" />
          보유 {POINT_NAME}
        </p>
        <p className="[overflow-wrap:anywhere] text-[34px] font-bold leading-tight tracking-tight tabular-nums lg:text-[40px]">{wallet.total.toLocaleString()}</p>
      </div>

      {/* 충전·보너스·곧 만료는 글자 두 줄로만 둔다. 휴대폰에서 지갑이 길어지면 충전 상품이 첫 화면 밖으로 밀린다. */}
      <div className="col-span-full flex flex-col gap-1 text-[13px] text-muted-foreground tabular-nums">
        <dl className="flex flex-wrap gap-x-3 gap-y-1">
          <WalletStat label={`충전 ${POINT_NAME}`} value={wallet.paid} />
          {/* 개발용 크라운(제작자 지원)은 보너스처럼 대화에 먼저 쓰여 함께 보여 준다. */}
          <WalletStat label={wallet.dev > 0 ? `보너스·개발용 ${POINT_NAME}` : `보너스 ${POINT_NAME}`} value={wallet.bonus + wallet.dev} />
        </dl>
        {/* 좁은 칸(데스크톱 오른쪽 320px)에서는 날짜 묶음째로 다음 줄로 넘어간다. */}
        <dl>
          <dt className="inline">
            <Clock aria-hidden className="mr-1 inline size-3 align-[-2px]" />7일 안에 만료
          </dt>{" "}
          <dd className="inline">
            {wallet.expiringSoon > 0 ? (
              <>
                <span className="font-semibold text-rose-700 dark:text-rose-400">
                  {wallet.expiringSoon.toLocaleString()}
                  {POINT_NAME}
                </span>
                {wallet.nextExpiry && <> <span className="inline-block">· 가장 빠른 만료 {formatDay(wallet.nextExpiry)}</span></>}
              </>
            ) : (
              <>
                없음
                {wallet.nextExpiry && <> <span className="inline-block">· 다음 만료 {formatDay(wallet.nextExpiry)}</span></>}
              </>
            )}
          </dd>
        </dl>
      </div>

      <div className="col-span-full border-t border-border/60 text-[13px] empty:hidden">
        {/* 충전 크라운 유효기간: 가장 먼저 끝나는 날, 곧 끝나는 수량, 유효기간이 지난 만료분. 자세한 내용은 충전 탭의 유효기간 목록에 있다. */}
        {(paid.nextExpiry || paid.expired > 0) && (
          <Link href={chargeHref + "#paid-validity"} className="group flex items-center gap-2 py-3">
            <CalendarClock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span>
                충전 {POINT_NAME} 유효기간
                {paid.nextExpiry && <span className="ml-1.5 font-semibold tabular-nums">{formatDay(paid.nextExpiry)}까지</span>}
              </span>
              <span className="text-xs text-muted-foreground group-hover:text-foreground">
                {[
                  paid.expiringSoon > 0 && `${PAID_EXPIRY_NOTICE_DAYS}일 안에 ${paid.expiringSoon.toLocaleString()}개 끝남`,
                  paid.expired > 0 && `유효기간 지난 ${paid.expired.toLocaleString()}개 환불 가능`,
                ]
                  .filter(Boolean)
                  .join(" · ") || "가장 먼저 끝나는 날"}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
          </Link>
        )}
      </div>
      <Link href="/me/earnings" className="group col-start-2 row-start-1 flex flex-col justify-center gap-1 border-l pl-4 hover:text-primary lg:col-start-auto lg:row-start-auto lg:border-t lg:border-l-0 lg:pt-4 lg:pl-0">
        <span className="flex items-center gap-1 text-[13px] font-medium">
          <Star aria-hidden className="size-4 shrink-0 text-primary" />
          제작자 수익 <ChevronRight aria-hidden className="size-4 shrink-0" />
        </span>
        <span className="text-lg font-bold tabular-nums [overflow-wrap:anywhere]">
          {wallet.stars.toLocaleString()} <span className="text-sm">{STAR_NAME}</span>
        </span>
      </Link>
    </section>
  );
}

function WalletStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex gap-1">
      <dt>{label}</dt>
      <dd className="font-semibold text-foreground">{value.toLocaleString()}</dd>
    </div>
  );
}
