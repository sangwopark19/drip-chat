import { cache } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import { PAID_EXPIRY_NOTICE_DAYS } from "@/lib/paid-expiry";
import { getCheckinStatus, getWalletSummary } from "@/lib/queries/wallet";
import { CheckinButton } from "./checkin-button";
import { formatDay } from "./format";

/** 위 칸과 지갑 내역이 한 요청에서 같은 값을 쓴다 */
const summary = cache(getWalletSummary);

/**
 * 상점 맨 위 한 칸: 가진 크라운(충전·보너스)과 오늘 무료로 받을 것. 그 아래에 바로 상품이 오도록 짧게 둔다.
 * today를 끄면(정지된 계정, 출석 칸이 따로 있는 리워드 탭) 잔액만 보인다. 만료·유효기간·제작자 수익은 WalletDetails에 있다.
 */
export async function WalletCard({ userId, today, fromRoom }: { userId: string; today: boolean; fromRoom: boolean }) {
  const [wallet, status] = await Promise.all([summary(userId), today ? getCheckinStatus(userId) : null]);
  const free = status?.canAttend ? status.free : null;
  return (
    <section aria-label={`보유 ${POINT_NAME}`} className="flex min-w-0 flex-col gap-1.5 rounded-card border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sub text-muted-foreground">
            <Coins aria-hidden className="size-4" />보유 {POINT_NAME}
          </p>
          <p className="text-display tabular-nums [overflow-wrap:anywhere]">{wallet.total.toLocaleString()}</p>
        </div>
        {status && (status.canAttend ? (
          <CheckinButton next track="store_checkin" reward={status.checkedToday ? null : status.preview.total} className="max-sm:px-4" />
        ) : (
          <Button asChild size="lg" variant="outline">
            <Link href="/settings/account" target={fromRoom ? "_blank" : undefined} rel="noreferrer">
              이메일 인증하고 출석하기{fromRoom && <span className="sr-only"> (새 탭)</span>}
            </Link>
          </Button>
        ))}
      </div>
      <p className="text-sub text-muted-foreground tabular-nums">
        충전 {wallet.paid.toLocaleString()} · {wallet.dev > 0 ? "보너스·개발용" : "보너스"} {(wallet.bonus + wallet.dev).toLocaleString()}
        {free && <> · {free.name} 무료 답변 {status?.checkedToday ? (free.left > 0 ? `${free.left}회 남음` : "다 썼어요") : `${free.limit}회`}</>}
      </p>
      {wallet.expiringSoon > 0 && (
        <p className="text-sub font-semibold tabular-nums">
          7일 안에 {wallet.expiringSoon.toLocaleString()}{POINT_NAME} 만료{wallet.nextExpiry && ` · ${formatDay(wallet.nextExpiry)}부터`}
        </p>
      )}
    </section>
  );
}

/** 지갑 내역: 충전·보너스 구분, 만료, 충전 크라운 유효기간, 제작자 수익. 휴대폰에서는 접고 넓은 화면에서는 오른쪽 칸에 펴 둔다. */
export async function WalletDetails({ userId, chargeHref }: { userId: string; chargeHref: string }) {
  const wallet = await summary(userId);
  const paid = wallet.paidValidity;
  const row = "flex min-h-11 items-center justify-between gap-3 py-1.5";
  const validity = [
    paid.expiringSoon > 0 && `${PAID_EXPIRY_NOTICE_DAYS}일 안에 ${paid.expiringSoon.toLocaleString()}개 끝남`,
    paid.expired > 0 && `유효기간 지난 ${paid.expired.toLocaleString()}개 환불 가능`,
  ].filter(Boolean).join(" · ") || "가장 먼저 끝나는 날";
  const rows = (
    <>
      <dl className="divide-y divide-border/60">
        <div className={row}><dt>충전 {POINT_NAME}</dt><dd className="font-semibold">{wallet.paid.toLocaleString()}</dd></div>
        {/* 개발용 크라운(제작자 지원)은 보너스처럼 대화에 먼저 쓰여 함께 보여 준다. */}
        <div className={row}><dt>{wallet.dev > 0 ? "보너스·개발용" : "보너스"} {POINT_NAME}</dt><dd className="font-semibold">{(wallet.bonus + wallet.dev).toLocaleString()}</dd></div>
        <div className={row}>
          <dt>7일 안에 만료</dt>
          <dd className="text-right">
            <span className="font-semibold">{wallet.expiringSoon > 0 ? `${wallet.expiringSoon.toLocaleString()}${POINT_NAME}` : "없음"}</span>
            {wallet.nextExpiry && <span className="block text-label text-muted-foreground">{wallet.expiringSoon > 0 ? "가장 빠른 만료" : "다음 만료"} {formatDay(wallet.nextExpiry)}</span>}
          </dd>
        </div>
      </dl>
      {/* 충전 크라운 유효기간: 가장 먼저 끝나는 날, 곧 끝나는 수량, 유효기간이 지난 만료분. 자세한 내용은 충전 탭의 유효기간 목록에 있다. */}
      {(paid.nextExpiry || paid.expired > 0) && (
        <Link href={chargeHref + "#paid-validity"} className={`${row} border-t border-border/60`}>
          <span className="min-w-0">
            충전 {POINT_NAME} 유효기간
            <span className="block text-label text-muted-foreground">{validity}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 font-semibold">
            {paid.nextExpiry && `${formatDay(paid.nextExpiry)}까지`}<ChevronRight aria-hidden className="size-4 text-muted-foreground" />
          </span>
        </Link>
      )}
    </>
  );
  const earnings = (
    <Link href="/me/earnings" className={`${row} border-t border-border/60`}>
      제작자 수익
      <span className="flex items-center gap-1 font-semibold">{wallet.stars.toLocaleString()} {STAR_NAME}<ChevronRight aria-hidden className="size-4 text-muted-foreground" /></span>
    </Link>
  );
  return (
    <>
      <details className="group rounded-card border bg-card text-sub tabular-nums lg:hidden">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 text-body font-semibold [&::-webkit-details-marker]:hidden">
          지갑 내역과 만료
          <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-border/60 px-4 py-1.5">{rows}{earnings}</div>
      </details>
      <section aria-label="지갑 내역" className="rounded-card border bg-card px-4 py-1.5 text-sub tabular-nums max-lg:hidden">
        {rows}
        {/* 플로린은 제작자에게만 쌓인다. 늘 펴 두는 칸에서는 받은 사람에게만 보인다(누구나 마이의 제작자 메뉴에서 볼 수 있다). */}
        {wallet.stars > 0 && earnings}
      </section>
    </>
  );
}
