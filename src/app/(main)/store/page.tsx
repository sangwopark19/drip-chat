import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RoomStore } from "@/components/store/room-store";
import { AdultCheckResult } from "@/components/store/adult-check";
import { ChargeTab } from "@/components/store/charge-tab";
import { couponAuthHref, couponCode, couponVerification, type CouponVerification } from "@/components/store/coupon-link";
import { GuestTab, GuestWallet } from "@/components/store/guest-store";
import { HistoryTab } from "@/components/store/history-tab";
import { PassTab } from "@/components/store/pass-tab";
import { RewardsTab } from "@/components/store/rewards-tab";
import { StoreTabs } from "@/components/store/store-tabs";
import { parseStoreTab, storeHref, type StoreTab } from "@/components/store/store-href";
import { TabSkeleton, WalletSkeleton } from "@/components/store/skeletons";
import { WalletCard } from "@/components/store/wallet-card";
import { Skeleton } from "@/components/ui/skeleton";
import { POINT_NAME } from "@/lib/config";
import { VERIFY_RESULTS } from "@/lib/identity/policy";
import { mailEnabled } from "@/lib/mail";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "상점", description: `${POINT_NAME} 충전, 이용권, 출석 체크 등 리워드` };

/*
 * 상점. 휴대폰은 지갑 → 탭 → 탭 내용 한 줄, 1024px 이상은 왼쪽에 탭과 내용, 오른쪽에 지갑을 따라오게 고정한다.
 */
export default function StorePage(props: PageProps<"/store">) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-[var(--catalog-gutter)] py-4 sm:py-8 lg:gap-6">
      <h1 className="text-xl font-bold tracking-tight lg:text-3xl">상점</h1>
      <Suspense fallback={<StoreSkeleton />}>
        <StoreContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

const GRID = "grid gap-2 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8";
/** 지갑: 휴대폰은 탭 위, 넓은 화면은 오른쪽 칸에 머리 아래로 따라온다 */
const ASIDE = "lg:sticky lg:top-[calc(var(--header-height)+1.5rem)] lg:col-start-2 lg:row-start-1";
const MAIN = "flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1";

function StoreSkeleton() {
  return (
    <div className={GRID}>
      <div className={ASIDE}>
        <WalletSkeleton />
      </div>
      <div className={MAIN}>
        <Skeleton className="h-11 w-full rounded-xl" />
        <TabSkeleton />
      </div>
    </div>
  );
}

type SearchParams = PageProps<"/store">["searchParams"];

function pick(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

async function StoreContent({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  // 쿠폰 링크(?coupon=CODE)는 리워드 탭으로 연다. 예전 안내의 tab=reward도 받는다.
  const rawTab = pick(sp.tab) === "reward" ? "rewards" : (pick(sp.tab) ?? (pick(sp.coupon) ? "rewards" : undefined));
  const tab = parseStoreTab(rawTab);
  const coupon = tab === "rewards" ? couponCode(sp.coupon) : undefined;
  const verification = coupon ? couponVerification(sp.verify, sp.error) : undefined;
  const me = await getCurrentUser();
  if (!me) {
    if (coupon) redirect(couponAuthHref(coupon, verification, sp));
    return (
      <div className={GRID}>
        <div className={ASIDE}><GuestWallet tab={tab} /></div>
        <div className={MAIN}>
          <StoreTabs active={tab} />
          <Suspense key={tab} fallback={<TabSkeleton />}>
            {tab === "charge" ? <ChargeTab userId={null} /> : tab === "pass" ? <PassTab userId={null} /> : <GuestTab tab={tab} />}
          </Suspense>
        </div>
      </div>
    );
  }
  const verifyEmail = mailEnabled() && !me.emailVerified ? me.email : undefined;
  // 쿼리만으로 인증 완료를 표시하지 않는다. 이미 인증한 회원에게는 만료된 메일을 다시 요청시키지 않는다.
  const notice = me.emailVerified && verification ? "done" : verifyEmail && verification !== "done" ? verification : undefined;
  const fromRoom = sp.from === "chat" && !sp.coupon;
  const roomCharge = fromRoom && tab === "charge";
  // 구매 확인 창에서 시작한 성인 인증이 끝나면 ?verify=결과를 달고 돌아온다. 쿠폰 링크의 verify(이메일 인증)는 리워드 탭에서만 쓴다.
  const adultResult = tab === "charge" || tab === "pass" ? VERIFY_RESULTS.find((v) => v === sp.verify) : undefined;
  const tabs = <>
    <StoreTabs active={tab} fromRoom={fromRoom} />
    {adultResult && (adultResult !== "verified" || me.adultVerified) && <AdultCheckResult result={adultResult} />}
    <Suspense key={tab} fallback={<TabSkeleton />}>
      <TabBody
        tab={tab}
        fromRoom={fromRoom}
        userId={me.id}
        verifyEmail={verifyEmail}
        coupon={coupon}
        verification={notice}
        sp={sp}
      />
    </Suspense>
  </>;
  return (
    <div className={GRID}>
      {/* 작은 화면에서 쿠폰 받기와 이 방의 충전 상품이 지갑 아래로 밀리지 않게 한다. */}
      <div className={cn(ASIDE, (coupon || roomCharge) && "max-lg:order-last")}>
        <Suspense fallback={<WalletSkeleton />}>
          <WalletCard userId={me.id} chargeHref={storeHref("charge", { fromRoom })} />
        </Suspense>
      </div>
      <div className={cn(MAIN, roomCharge && "max-lg:gap-1")}>
        {fromRoom ? <RoomStore key={tab} userId={me.id}>{tabs}</RoomStore> : tabs}
      </div>
    </div>
  );
}

function TabBody({
  tab,
  fromRoom,
  userId,
  verifyEmail,
  coupon,
  verification,
  sp,
}: {
  tab: StoreTab;
  fromRoom: boolean;
  userId: string;
  verifyEmail?: string;
  coupon?: string;
  verification?: CouponVerification;
  sp: Awaited<SearchParams>;
}) {
  switch (tab) {
    case "pass":
      return <PassTab userId={userId} />;
    case "rewards":
      return <RewardsTab fromRoom={fromRoom} userId={userId} verifyEmail={verifyEmail} coupon={coupon} verification={verification} />;
    case "history":
      return <HistoryTab fromRoom={fromRoom} userId={userId} view={pick(sp.view)} filter={pick(sp.f)} />;
    default:
      return <ChargeTab userId={userId} />;
  }
}
