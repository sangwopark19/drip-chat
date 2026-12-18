import { homeSerif } from "@/lib/fonts";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { LinkTabs } from "@/components/creator/link-tabs";
import { DonationList } from "@/components/donation/donation-list";
import { Skeleton } from "@/components/ui/skeleton";
import { DONATION_STAR_RATE, DONATION_STAR_RATE_HIGH, POINT_NAME, STAR_NAME } from "@/lib/config";
import { listReceivedDonations, listSentDonations } from "@/lib/queries/creator";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "후원 내역" };

export default function DonationsPage({ searchParams }: PageProps<"/me/donations">) {
  return (
    <div className={`${homeSerif.variable} mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8`}>
      <h1 className="font-serif text-2xl font-bold tracking-tight lg:text-[30px]">후원 내역</h1>
      <Suspense fallback={<DonationsSkeleton />}>
        <DonationsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function DonationsContent({ searchParams }: { searchParams: PageProps<"/me/donations">["searchParams"] }) {
  const [query, me] = await Promise.all([searchParams, requireUser("/me/donations")]);
  const tab = query.tab === "sent" ? "sent" : "received";
  return (
    <>
      <LinkTabs
        className="[&>a]:min-h-11 [&>a]:px-1.5 sm:[&>a]:px-3 [&>a[aria-current]]:font-semibold [&>a[aria-current]]:text-primary"
        active={tab}
        tabs={[
          { value: "received", label: "받은 후원", href: "/me/donations" },
          { value: "sent", label: "보낸 후원", href: "/me/donations?tab=sent" },
        ]}
      />
      {tab === "received" ? <Received userId={me.id} /> : <Sent userId={me.id} />}
    </>
  );
}

function Stats({ items }: { items: { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-y-5 rounded-2xl border bg-card py-5 sm:grid-cols-4">
      {items.map((s) => (
        <div key={s.label} className="flex min-w-0 flex-col gap-1 px-4 even:border-l sm:not-first:border-l">
          <dt className="text-xs text-muted-foreground">{s.label}</dt>
          <dd className="text-xl font-bold tabular-nums [overflow-wrap:anywhere] sm:text-2xl">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

async function Received({ userId }: { userId: string }) {
  const { totals, items } = await listReceivedDonations(userId);
  return (
    <div className="flex flex-col gap-4">
      <Stats
        items={[
          { label: `적립된 ${STAR_NAME}`, value: totals.stars.toLocaleString() },
          { label: `받은 ${POINT_NAME}`, value: totals.amount.toLocaleString() },
          { label: "후원 횟수", value: totals.count.toLocaleString() },
          { label: "후원한 사람", value: totals.supporters.toLocaleString() },
        ]}
      />
      <p className="text-xs leading-relaxed text-muted-foreground">
        후원받은 {POINT_NAME}의 {Math.round(DONATION_STAR_RATE * 100)}%(베스트 등급 이상 {Math.round(DONATION_STAR_RATE_HIGH * 100)}%)가 {STAR_NAME}으로 적립돼요.{" "}
        <Link href="/me/earnings" className="font-medium text-primary">
          수익 관리
        </Link>
      </p>
      <DonationList items={items} direction="received" />
    </div>
  );
}

async function Sent({ userId }: { userId: string }) {
  const { totals, items } = await listSentDonations(userId);
  return (
    <div className="flex flex-col gap-4">
      <Stats
        items={[
          { label: "후원 횟수", value: totals.count.toLocaleString() },
          { label: `후원한 ${POINT_NAME}`, value: totals.amount.toLocaleString() },
          { label: "응원한 제작자", value: totals.creators.toLocaleString() },
          { label: "응원한 캐릭터", value: totals.characters.toLocaleString() },
        ]}
      />
      <DonationList items={items} direction="sent" />
    </div>
  );
}

function DonationsSkeleton() {
  return (
    <>
      <Skeleton className="h-10 w-56" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-2xl" />
    </>
  );
}
