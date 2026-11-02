import Link from "next/link";
import { ChevronRight, Clock, Star } from "lucide-react";
import { DripMark } from "@/components/brand/logo";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import { getWalletSummary } from "@/lib/queries/wallet";
import { formatDay } from "./format";

/** 상점 상단 지갑: 보유 드립(유료·보너스), 곧 만료될 보너스, 보유 스타 */
export async function WalletCard({ userId }: { userId: string }) {
  const wallet = await getWalletSummary(userId);
  return (
    <section className="bg-brand relative overflow-hidden rounded-3xl p-5 text-white shadow-xl shadow-primary/15 sm:p-7">
      <div aria-hidden className="absolute -right-10 -top-16 size-56 rounded-full bg-white/10 blur-2xl" />
      <div aria-hidden className="absolute -bottom-24 right-24 size-56 rounded-full bg-black/10 blur-2xl" />
      <div className="relative flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium text-white/80">보유 {POINT_NAME}</p>
          <p className="flex items-center gap-2 text-4xl font-extrabold tracking-tight tabular-nums sm:text-5xl">
            <DripMark className="size-9 drop-shadow sm:size-11 [&_path:first-child]:fill-white [&_path:last-child]:stroke-primary" />
            {wallet.total.toLocaleString()}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <WalletStat label={`충전 ${POINT_NAME}`} value={wallet.paid} />
          {/* 개발용 크라운(작가 지원)은 보너스처럼 대화에 먼저 쓰여 함께 보여 준다. */}
          <WalletStat label={wallet.dev > 0 ? `보너스·개발용 ${POINT_NAME}` : `보너스 ${POINT_NAME}`} value={wallet.bonus + wallet.dev} />
          <div className="col-span-2 flex flex-col justify-center gap-0.5 rounded-2xl bg-black/15 px-3.5 py-2.5">
            <dt className="flex items-center gap-1 text-[11px] font-medium text-white/75">
              <Clock className="size-3" /> 7일 안에 만료
            </dt>
            <dd className="text-sm font-semibold tabular-nums">
              {wallet.expiringSoon > 0 ? (
                <>
                  {wallet.expiringSoon.toLocaleString()}
                  {POINT_NAME}
                  {wallet.nextExpiry && <span className="ml-1.5 text-xs font-normal text-white/75">가장 빠른 만료 {formatDay(wallet.nextExpiry)}</span>}
                </>
              ) : (
                <span className="font-normal text-white/80">
                  없음
                  {wallet.nextExpiry && <span className="ml-1.5 text-xs">다음 만료 {formatDay(wallet.nextExpiry)}</span>}
                </span>
              )}
            </dd>
          </div>
        </dl>

        <Link
          href="/me/earnings"
          className="flex items-center justify-between gap-3 rounded-2xl bg-white/12 px-3.5 py-2.5 text-sm transition-colors hover:bg-white/20"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <Star className="size-4 fill-amber-300 text-amber-300" />
            보유 {STAR_NAME}
            <span className="font-bold tabular-nums">{wallet.stars.toLocaleString()}</span>
          </span>
          <span className="flex items-center gap-0.5 text-xs text-white/80">
            크리에이터 수익 <ChevronRight className="size-3.5" />
          </span>
        </Link>
      </div>
    </section>
  );
}

function WalletStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl bg-black/15 px-3.5 py-2.5">
      <dt className="text-[11px] font-medium text-white/75">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums">{value.toLocaleString()}</dd>
    </div>
  );
}
