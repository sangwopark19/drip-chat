import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { DevNoteEditor, RoadmapEditor, type FeedbackOption } from "@/components/admin/dev-note-editor";
import { formatDateTime } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, Pager, Pill, TableFrame } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { deleteDevNote, deleteRoadmapItem } from "@/lib/actions/admin-dev-notes";
import { adminDevNotes, adminRoadmap, feedbackLinkOptions } from "@/lib/dev-notes/data";
import { requestedCount, ROADMAP_STATUS_LABEL, type RoadmapStatus } from "@/lib/dev-notes/shared";
import { parsePage } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "개발자 노트 관리" };

export default function AdminDevNotesPage(props: PageProps<"/admin/dev-notes">) {
  return (
    <>
      <AdminHeader
        title="개발자 노트"
        description={
          <>
            제작자·이용자 의견을 반영한 변경과 지금 살펴보는 의견을 공개해요.{" "}
            <Link href="/dev-notes" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
              공개 페이지 보기 <ExternalLink className="size-3" />
            </Link>
          </>
        }
      />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/admin/dev-notes">["searchParams"] }) {
  await requireAdmin();
  const page = parsePage((await searchParams).page);
  const [{ items, hasNext }, roadmap] = await Promise.all([adminDevNotes(page), adminRoadmap()]);
  // 이 페이지 노트에 이미 연결된 피드백은 오래됐어도 후보에 넣어 선택을 풀 수 있게 한다.
  const feedbackRows = await feedbackLinkOptions({ include: items.flatMap((n) => n.threadIds) });
  const feedback: FeedbackOption[] = feedbackRows.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() }));

  return (
    <div className="flex flex-col gap-8">
      <AdminSection
        title="업데이트 기록"
        description="공개하면 연결한 피드백 작성자에게 반영 알림이 한 번 가요."
        action={
          <DevNoteEditor
            feedback={feedback}
            trigger={
              <Button className="h-9 rounded-xl px-3.5">
                <Plus /> 새 노트
              </Button>
            }
          />
        }
      >
        {items.length === 0 && page === 1 ? (
          <EmptyState>아직 개발자 노트가 없어요. 오른쪽 위 버튼으로 첫 노트를 써 보세요.</EmptyState>
        ) : (
          <>
            <TableFrame>
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-4">제목</TableHead>
                    <TableHead>변경</TableHead>
                    <TableHead>연결 피드백</TableHead>
                    <TableHead>상태</TableHead>
                    <TableHead>게시일</TableHead>
                    <TableHead className="pr-4 text-right">관리</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((n) => (
                    <TableRow key={n.id}>
                      <TableCell className="max-w-80 px-4">
                        <span className="block truncate font-medium">{n.title}</span>
                        {n.summary && <span className="block truncate text-xs text-muted-foreground">{n.summary}</span>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {n.items.length}줄 · 의견 {requestedCount(n.items)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{n.links}건</TableCell>
                      <TableCell>
                        {!n.published ? <Pill>비공개</Pill> : <Pill tone="success">공개 중</Pill>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{n.published ? formatDateTime(n.publishedAt) : "-"}</TableCell>
                      <TableCell className="pr-4">
                        <div className="flex justify-end gap-1.5">
                          <DevNoteEditor
                            feedback={feedback}
                            note={{
                              id: n.id,
                              title: n.title,
                              summary: n.summary,
                              items: n.items,
                              published: n.published,
                              publishedAt: n.published ? n.publishedAt.toISOString() : null,
                              threadIds: n.threadIds,
                            }}
                            trigger={
                              <Button variant="outline" size="sm">
                                <Pencil /> 수정
                              </Button>
                            }
                          />
                          <ActionButton
                            action={deleteDevNote.bind(null, n.id)}
                            confirm={{ title: `'${n.title}' 노트를 삭제할까요?`, description: "삭제하면 되돌릴 수 없어요. 이미 보낸 알림은 남아요.", confirmLabel: "삭제" }}
                            destructive
                            variant="ghost"
                            success="노트를 삭제했어요"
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
            <Pager page={page} hasNext={hasNext} href={(p) => adminHref("/admin/dev-notes", { page: p })} />
          </>
        )}
      </AdminSection>

      <AdminSection
        title="지금 살펴보고 있어요"
        description="받은 의견 중 검토하거나 만들고 있는 것. 공개 페이지에는 만드는 중 → 만들 예정 → 검토 중 순서로 보여요."
        action={
          <RoadmapEditor
            trigger={
              <Button variant="outline" className="h-9 rounded-xl px-3.5">
                <Plus /> 항목 추가
              </Button>
            }
          />
        }
      >
        {roadmap.length === 0 ? (
          <EmptyState>살펴보는 항목이 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[640px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">제목</TableHead>
                  <TableHead>상태</TableHead>
                  <TableHead>정렬</TableHead>
                  <TableHead>공개</TableHead>
                  <TableHead className="pr-4 text-right">관리</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {roadmap.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-80 px-4">
                      <span className="block truncate font-medium">{r.title}</span>
                      {r.description && <span className="block truncate text-xs text-muted-foreground">{r.description}</span>}
                    </TableCell>
                    <TableCell>{ROADMAP_STATUS_LABEL[r.status as RoadmapStatus] ?? r.status}</TableCell>
                    <TableCell className="text-muted-foreground">{r.sortOrder}</TableCell>
                    <TableCell>{r.visible ? <Pill tone="success">공개</Pill> : <Pill>숨김</Pill>}</TableCell>
                    <TableCell className="pr-4">
                      <div className="flex justify-end gap-1.5">
                        <RoadmapEditor
                          item={{ id: r.id, title: r.title, description: r.description, status: r.status, requested: r.requested, visible: r.visible, sortOrder: r.sortOrder }}
                          trigger={
                            <Button variant="outline" size="sm">
                              <Pencil /> 수정
                            </Button>
                          }
                        />
                        <ActionButton
                          action={deleteRoadmapItem.bind(null, r.id)}
                          confirm={{ title: `'${r.title}' 항목을 삭제할까요?`, confirmLabel: "삭제" }}
                          destructive
                          variant="ghost"
                          success="항목을 삭제했어요"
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
        )}
      </AdminSection>
    </div>
  );
}
