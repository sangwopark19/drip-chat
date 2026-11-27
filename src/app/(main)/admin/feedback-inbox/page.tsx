import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminHeader, AdminSkeleton, adminHref, FilterChips, Pager, SearchBox } from "@/components/admin/ui";
import { FeedbackEmpty, FeedbackList } from "@/components/feedback/board";
import { listFeedback } from "@/lib/feedback/data";
import { param, parsePage, pick } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "받은 피드백", robots: { index: false, follow: false } };
const filters = { waiting: "답변 대기", answered: "답변 완료", all: "전체" } as const;
const path = "/admin/feedback-inbox";

export default function AdminFeedbackInboxPage({ searchParams }: PageProps<"/admin/feedback-inbox">) {
  return <>
    <AdminHeader title="받은 피드백" description="답변 대기는 오래 기다린 순서로 보여요. 글을 열어 작성자에게 답장해 주세요." />
    <Suspense fallback={<AdminSkeleton rows={1} />}><Inbox searchParams={searchParams} /></Suspense>
  </>;
}

async function Inbox({ searchParams }: Pick<PageProps<"/admin/feedback-inbox">, "searchParams">) {
  const [me, sp] = await Promise.all([requireAdmin(), searchParams]);
  const status = pick(sp.status, ["waiting", "answered", "all"] as const, "waiting");
  const q = param(sp.q);
  const page = parsePage(sp.page);
  const { items, hasNext } = await listFeedback(me, "inbox", page, status === "all" ? undefined : status, q);
  const href = (s: keyof typeof filters, p = 1) => adminHref(path, { status: s, q, page: p });
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <FilterChips items={(Object.keys(filters) as (keyof typeof filters)[]).map((key) => ({ label: filters[key], href: href(key), active: status === key }))} />
      <SearchBox action={path} q={q} hidden={{ status }} placeholder="제목 또는 작성자 검색" />
    </div>
    {items.length ? <FeedbackList rows={items} inbox /> :
      <FeedbackEmpty title={q ? "검색 결과가 없어요" : status === "waiting" ? "답변을 기다리는 피드백이 없어요" : "표시할 피드백이 없어요"} />}
    <Pager page={page} hasNext={hasNext} href={(p) => href(status, p)} />
  </>;
}
