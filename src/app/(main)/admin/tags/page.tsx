import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowUp, Check, Star, X } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { formatDateTime, num } from "@/components/admin/format";
import { PinnedTagForm } from "@/components/admin/pinned-tag-form";
import { PrimaryTagAdd } from "@/components/admin/primary-tag-add";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, FilterChips, Panel, Pill, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { moveTag, reviewTagRequest, setTagPrimary } from "@/lib/actions/admin-content";
import { adminTags, pick, REVIEW_STATUSES, type ReviewStatus } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "태그 관리" };

const REQUEST_LABEL: Record<ReviewStatus, string> = { pending: "검토 대기", approved: "승인", rejected: "반려" };

export default function AdminTagsPage(props: PageProps<"/admin/tags">) {
  return (
    <>
      <AdminHeader
        title="태그"
        description="탐색 탭 줄에 고정할 이벤트 태그와 탐색 화면 칩으로 보일 대표 태그·순서를 정하고, 사용자의 태그 제안을 검토해요."
      />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <TagAdmin searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function TagAdmin({ searchParams }: { searchParams: PageProps<"/admin/tags">["searchParams"] }) {
  await requireAdmin();
  const status = pick((await searchParams).status, REVIEW_STATUSES, "pending");
  const { primary, popular, requests, pinned } = await adminTags(status);

  return (
    <>
      <AdminSection
        title="탐색 탭 고정 태그"
        description="순애처럼 기획전·대회 태그 하나를 탐색 탭 줄 맨 끝에 '이벤트' 표시와 함께 고정해요. 누르면 그 태그의 캐릭터 목록이 열려요."
      >
        <Panel className="flex flex-col gap-3">
          <p className="text-sm">
            {pinned ? (
              <>
                지금 고정:{" "}
                <Link href={`/tags/${encodeURIComponent(pinned.name)}`} target="_blank" className="font-medium hover:underline">
                  #{pinned.name}
                </Link>{" "}
                <span className="text-muted-foreground">· 사용 캐릭터 {num(pinned.usage)}개</span>
                {pinned.usage === 0 && <span className="text-amber-500"> · 캐릭터가 없어 탭이 빈 목록으로 열려요</span>}
              </>
            ) : (
              <span className="text-muted-foreground">고정한 태그가 없어요. 탭 줄에는 기본 탭만 보여요.</span>
            )}
          </p>
          <PinnedTagForm key={pinned?.name ?? ""} current={pinned?.name ?? null} />
        </Panel>
      </AdminSection>

      <AdminSection title={`대표 태그 (${primary.length})`} description="위에 있을수록 먼저 보여요." action={<PrimaryTagAdd />}>
        {primary.length === 0 ? (
          <EmptyState>대표 태그가 없어요. 이름으로 추가하거나 아래 인기 태그에서 골라 주세요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[520px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28 px-4">순서</TableHead>
                  <TableHead>태그</TableHead>
                  <TableHead className="text-right">사용 캐릭터</TableHead>
                  <TableHead className="pr-4 text-right">관리</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {primary.map((t, i) => (
                  <TableRow key={t.id}>
                    <TableCell className="px-4">
                      <div className="flex items-center gap-1">
                        <span className="w-5 text-center text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                        <ActionButton action={moveTag.bind(null, t.id, -1)} variant="ghost" size="icon-sm" disabled={i === 0}>
                          <ArrowUp />
                          <span className="sr-only">위로</span>
                        </ActionButton>
                        <ActionButton action={moveTag.bind(null, t.id, 1)} variant="ghost" size="icon-sm" disabled={i === primary.length - 1}>
                          <ArrowDown />
                          <span className="sr-only">아래로</span>
                        </ActionButton>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Link href={`/tags/${encodeURIComponent(t.name)}`} target="_blank" className="font-medium hover:underline">
                        #{t.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{num(t.usage)}</TableCell>
                    <TableCell className="pr-4 text-right">
                      <ActionButton action={setTagPrimary.bind(null, t.id, false)} variant="ghost" success={`대표 태그에서 뺐어요: #${t.name}`}>
                        <X /> 해제
                      </ActionButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>

      {popular.length > 0 && (
        <AdminSection title="많이 쓰는 일반 태그" description="눌러서 대표 태그로 올릴 수 있어요.">
          <Panel className="flex flex-wrap gap-2">
            {popular.map((t) => (
              <ActionButton
                key={t.id}
                action={setTagPrimary.bind(null, t.id, true)}
                variant="outline"
                className="rounded-full"
                success={`대표 태그로 올렸어요: #${t.name}`}
              >
                <Star /> #{t.name} <span className="text-xs text-muted-foreground">{num(t.usage)}</span>
              </ActionButton>
            ))}
          </Panel>
        </AdminSection>
      )}

      <AdminSection title="태그 제안">
        <FilterChips
          items={REVIEW_STATUSES.map((s) => ({
            label: REQUEST_LABEL[s],
            href: adminHref("/admin/tags", { status: s === "pending" ? "" : s }),
            active: s === status,
          }))}
        />
        {requests.length === 0 ? (
          <EmptyState>{status === "pending" ? "검토할 태그 제안이 없어요." : "해당하는 제안이 없어요."}</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">제안 태그</TableHead>
                  <TableHead>의견</TableHead>
                  <TableHead>제안자</TableHead>
                  <TableHead>{status === "pending" ? "제안일" : "처리일"}</TableHead>
                  <TableHead className="pr-4 text-right">{status === "pending" ? "처리" : "결과"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="px-4">
                      <span className="font-medium">#{r.name}</span>
                      {r.existing && (
                        <Pill tone="info" className="ml-1.5">
                          이미 있음
                        </Pill>
                      )}
                    </TableCell>
                    <TableCell className="max-w-72 whitespace-normal text-sm text-muted-foreground">{r.reason || "-"}</TableCell>
                    <TableCell>
                      <Link href={`/admin/users/${r.userId}`} className="hover:underline">
                        {r.userName}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatDateTime(status === "pending" ? r.createdAt : r.reviewedAt)}</TableCell>
                    <TableCell className="pr-4">
                      {status === "pending" ? (
                        <div className="flex justify-end gap-1.5">
                          <ActionButton
                            action={reviewTagRequest.bind(null, r.id, "approved", false)}
                            confirm={{ title: `#${r.name} 승인`, description: "태그를 만들고 제안자에게 알려요.", confirmLabel: "승인" }}
                            success="제안을 승인했어요"
                          >
                            <Check /> 승인
                          </ActionButton>
                          <ActionButton
                            action={reviewTagRequest.bind(null, r.id, "approved", true)}
                            variant="default"
                            confirm={{ title: `#${r.name} 승인 + 대표 태그`, description: "태그를 만들고 대표 태그 맨 뒤에 추가해요.", confirmLabel: "승인" }}
                            success="승인하고 대표 태그로 지정했어요"
                          >
                            <Star /> 대표로 승인
                          </ActionButton>
                          <ActionButton
                            action={reviewTagRequest.bind(null, r.id, "rejected", false)}
                            confirm={{ title: `#${r.name} 반려`, confirmLabel: "반려" }}
                            note={{ label: "반려 사유", placeholder: "제안자 알림에 보여요. 비우면 기본 안내가 가요." }}
                            destructive
                            variant="ghost"
                            success="제안을 반려했어요"
                          >
                            <X /> 반려
                          </ActionButton>
                        </div>
                      ) : (
                        <div className="text-right">
                          <Pill tone={r.status === "approved" ? "success" : "danger"}>{REQUEST_LABEL[r.status as ReviewStatus] ?? r.status}</Pill>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>
    </>
  );
}
