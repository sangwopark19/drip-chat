import { Suspense } from "react";
import type { Metadata } from "next";
import { Pencil, Pin, Plus, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { formatDateTime } from "@/components/admin/format";
import { NoticeEditor } from "@/components/admin/notice-editor";
import { AdminHeader, AdminSkeleton, adminHref, EmptyState, Pager, Pill, TableFrame } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NOTICE_CATEGORY_LABEL, type NoticeCategory } from "@/lib/actions/admin-options";
import { deleteNotice } from "@/lib/actions/admin-site";
import { adminNotices, parsePage } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "공지 관리" };

export default function AdminNoticesPage(props: PageProps<"/admin/notices">) {
  return (
    <>
      <AdminHeader
        title="공지"
        description="공지·이벤트·업데이트·정책 안내를 써요. 게시일이 미래면 그때부터 보여요."
        action={
          <NoticeEditor
            trigger={
              <Button className="h-9 rounded-xl px-3.5">
                <Plus /> 새 공지
              </Button>
            }
          />
        }
      />
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <NoticeList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function NoticeList({ searchParams }: { searchParams: PageProps<"/admin/notices">["searchParams"] }) {
  await requireAdmin();
  const page = parsePage((await searchParams).page);
  const { items, hasNext } = await adminNotices(page);

  if (items.length === 0 && page === 1) return <EmptyState>아직 공지가 없어요. 오른쪽 위 버튼으로 첫 공지를 써 보세요.</EmptyState>;

  return (
    <>
      <TableFrame>
        <Table className="min-w-[720px]">
          <TableHeader>
            <TableRow>
              <TableHead className="px-4">제목</TableHead>
              <TableHead>분류</TableHead>
              <TableHead>상태</TableHead>
              <TableHead>게시일</TableHead>
              <TableHead className="pr-4 text-right">관리</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((n) => (
              <TableRow key={n.id}>
                <TableCell className="max-w-96 px-4">
                  <div className="flex items-center gap-1.5">
                    {n.pinned && <Pin className="size-3.5 shrink-0 text-primary" aria-label="고정" />}
                    <span className="truncate font-medium">{n.title}</span>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{n.body.slice(0, 120)}</p>
                </TableCell>
                <TableCell>{NOTICE_CATEGORY_LABEL[n.category as NoticeCategory] ?? n.category}</TableCell>
                <TableCell>
                  {n.state === "hidden" ? (
                    <Pill>비공개</Pill>
                  ) : n.state === "scheduled" ? (
                    <Pill tone="info">예약</Pill>
                  ) : (
                    <Pill tone="success">게시 중</Pill>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDateTime(n.publishedAt)}</TableCell>
                <TableCell className="pr-4">
                  <div className="flex justify-end gap-1.5">
                    <NoticeEditor
                      notice={{
                        id: n.id,
                        category: n.category,
                        title: n.title,
                        body: n.body,
                        pinned: n.pinned,
                        published: n.published,
                        publishedAt: n.publishedAt.toISOString(),
                      }}
                      trigger={
                        <Button variant="outline" size="sm">
                          <Pencil /> 수정
                        </Button>
                      }
                    />
                    <ActionButton
                      action={deleteNotice.bind(null, n.id)}
                      confirm={{ title: `'${n.title}' 공지를 삭제할까요?`, description: "삭제하면 되돌릴 수 없어요.", confirmLabel: "삭제" }}
                      destructive
                      variant="ghost"
                      success="공지를 삭제했어요"
                    >
                      <Trash2 /> 삭제
                    </ActionButton>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableFrame>
      <Pager page={page} hasNext={hasNext} href={(p) => adminHref("/admin/notices", { page: p })} />
    </>
  );
}
