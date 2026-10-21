import { Suspense } from "react";
import type { Metadata } from "next";
import { ChargeTab } from "@/components/store/charge-tab";
import { HistoryTab } from "@/components/store/history-tab";
import { PassTab } from "@/components/store/pass-tab";
import { RewardsTab } from "@/components/store/rewards-tab";
import { StoreTabs, parseStoreTab, type StoreTab } from "@/components/store/store-tabs";
import { TabSkeleton, WalletSkeleton } from "@/components/store/skeletons";
import { WalletCard } from "@/components/store/wallet-card";
import { Skeleton } from "@/components/ui/skeleton";
import { POINT_NAME } from "@/lib/config";
import { mailEnabled } from "@/lib/mail";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "상점", description: `${POINT_NAME} 충전, 이용권, 출석 체크 등 리워드` };

export default function StorePage(props: PageProps<"/store">) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-xl font-bold">상점</h1>
      <Suspense
        fallback={
          <>
            <WalletSkeleton />
            <Skeleton className="h-10 w-full rounded-xl" />
            <TabSkeleton />
          </>
        }
      >
        <StoreContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

type SearchParams = PageProps<"/store">["searchParams"];

function pick(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

async function StoreContent({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab = parseStoreTab(pick(sp.tab));
  const me = await requireUser(tab === "charge" ? "/store" : `/store?tab=${tab}`);
  return (
    <>
      <Suspense fallback={<WalletSkeleton />}>
        <WalletCard userId={me.id} />
      </Suspense>
      <StoreTabs active={tab} />
      <Suspense key={tab} fallback={<TabSkeleton />}>
        <TabBody tab={tab} userId={me.id} needsVerify={mailEnabled() && !me.emailVerified} sp={sp} />
      </Suspense>
    </>
  );
}

function TabBody({
  tab,
  userId,
  needsVerify,
  sp,
}: {
  tab: StoreTab;
  userId: string;
  needsVerify: boolean;
  sp: Awaited<SearchParams>;
}) {
  switch (tab) {
    case "pass":
      return <PassTab userId={userId} />;
    case "rewards":
      return <RewardsTab userId={userId} needsVerify={needsVerify} />;
    case "history":
      return <HistoryTab userId={userId} view={pick(sp.view)} filter={pick(sp.f)} />;
    default:
      return <ChargeTab userId={userId} />;
  }
}
