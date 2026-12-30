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
import { WalletCard, WalletDetails } from "@/components/store/wallet-card";
import { Skeleton } from "@/components/ui/skeleton";
import { POINT_NAME } from "@/lib/config";
import { VERIFY_RESULTS } from "@/lib/identity/policy";
import { mailEnabled } from "@/lib/mail";
import { isSuspended } from "@/lib/moderation-options";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "상점", description: `${POINT_NAME} 충전, 이용권, 출석 체크 등 리워드` };

/*
 * 상점. 어느 폭에서나 가진 크라운 → 오늘 무료로 받을 것 → 탭과 상품 순서로 읽힌다.
 * 만료·유효기간 같은 지갑 내역은 휴대폰에서 맨 아래에 접어 두고, 1024px 이상은 오른쪽 칸에 둔다.
 */
export default function StorePage(props: PageProps<"/store">) {
  return (
    <div className="catalog-width flex flex-col gap-3 pt-4 pb-16 lg:pt-6">
      <h1 className="flex min-h-11 items-center text-page font-bold">상점</h1>
      <Suspense fallback={<StoreSkeleton />}>
        <StoreContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

const GRID = "grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-8";
const MAIN = "flex min-w-0 flex-col gap-3";
/** 지갑 내역: 휴대폰은 맨 아래, 넓은 화면은 오른쪽 칸에 머리 아래로 따라온다 */
const ASIDE = "lg:sticky lg:top-[calc(var(--header-height)+1.5rem)]";

function StoreSkeleton() {
  return (
    <div className={GRID}>
      <div className={MAIN}>
        <WalletSkeleton />
        <Skeleton className="h-11 w-full" />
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
        <div className={MAIN}>
          <GuestWallet tab={tab} />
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
  // 구매 확인 창에서 시작한 성인 인증이 끝나면 ?verify=결과를 달고 돌아온다. 쿠폰 링크의 verify(이메일 인증)는 리워드 탭에서만 쓴다.
  const adultResult = tab === "charge" || tab === "pass" ? VERIFY_RESULTS.find((v) => v === sp.verify) : undefined;
  const content = <>
    <Suspense fallback={<WalletSkeleton />}>
      <WalletCard userId={me.id} today={tab !== "rewards" && !isSuspended(me)} fromRoom={fromRoom} />
    </Suspense>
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
      <div className={MAIN}>
        {fromRoom ? <RoomStore key={tab} userId={me.id}>{content}</RoomStore> : content}
      </div>
      <div className={ASIDE}>
        <Suspense>
          <WalletDetails userId={me.id} chargeHref={storeHref("charge", { fromRoom })} />
        </Suspense>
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
