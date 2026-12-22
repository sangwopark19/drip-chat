import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { HomeSectionEditor } from "@/components/admin/home-section-editor";
import { AdminHeader, AdminSkeleton, EmptyState, Pill, TableFrame } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { HOME_SECTION_KIND_LABEL, type HomeSectionKind } from "@/lib/actions/admin-options";
import { deleteHomeSection, moveHomeSection, setHomeSectionActive } from "@/lib/actions/admin-site";
import { adminHomeSections } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "홈 섹션 관리" };

export default function AdminHomeSectionsPage() {
  return (
    <>
      <AdminHeader title="홈 섹션" description={<>홈 필터와 자동 추천 순서를 정해요. 첫 화면에 직접 놓을 작품은 <Link className="font-semibold text-primary underline underline-offset-2" href="/admin/home-lineup">홈 캐릭터</Link>에서 골라 주세요. 일반 목록은 3편, 부스트·기획전은 1편부터 보이고 아른 온리·공식 필터는 따로 제공해요.</>} />
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <SectionList />
      </Suspense>
    </>
  );
}

async function SectionList() {
  await requireAdmin();
  const { sections, categories } = await adminHomeSections();
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));

  return (
    <>
      <div className="flex justify-end">
        <HomeSectionEditor
          categories={categories}
          trigger={
            <Button className="h-9 rounded-xl px-3.5">
              <Plus /> 섹션 추가
            </Button>
          }
        />
      </div>
      {sections.length === 0 ? (
        <EmptyState>구성한 섹션이 없어요. 섹션이 없으면 홈은 기본 구성으로 보여요.</EmptyState>
      ) : (
        <TableFrame>
          <Table className="min-w-[720px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-24 px-4">순서</TableHead>
                <TableHead>제목</TableHead>
                <TableHead>기준</TableHead>
                <TableHead>상태</TableHead>
                <TableHead className="pr-4 text-right">관리</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sections.map((s, i) => (
                <TableRow key={s.id}>
                  <TableCell className="px-4">
                    <div className="flex items-center gap-1">
                      <span className="w-5 text-center text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                      <ActionButton action={moveHomeSection.bind(null, s.id, -1)} variant="ghost" size="icon-sm" disabled={i === 0}>
                        <ArrowUp />
                        <span className="sr-only">위로</span>
                      </ActionButton>
                      <ActionButton
                        action={moveHomeSection.bind(null, s.id, 1)}
                        variant="ghost"
                        size="icon-sm"
                        disabled={i === sections.length - 1}
                      >
                        <ArrowDown />
                        <span className="sr-only">아래로</span>
                      </ActionButton>
                    </div>
                  </TableCell>
                  <TableCell className="font-medium">{s.title}</TableCell>
                  <TableCell>
                    {HOME_SECTION_KIND_LABEL[s.kind as HomeSectionKind] ?? s.kind}
                    {s.kind === "category" && <span className="text-muted-foreground"> · {categoryName.get(s.param) ?? s.param}</span>}
                    {s.kind === "tag" && <span className="text-muted-foreground"> · #{s.param}</span>}
                  </TableCell>
                  <TableCell>{s.active ? <Pill tone="success">표시</Pill> : <Pill>숨김</Pill>}</TableCell>
                  <TableCell className="pr-4">
                    <div className="flex justify-end gap-1.5">
                      <ActionButton action={setHomeSectionActive.bind(null, s.id, !s.active)} variant="ghost">
                        {s.active ? <EyeOff /> : <Eye />}
                        {s.active ? "숨기기" : "표시"}
                      </ActionButton>
                      <HomeSectionEditor
                        section={{ id: s.id, title: s.title, kind: s.kind, param: s.param, active: s.active }}
                        categories={categories}
                        trigger={
                          <Button variant="outline" size="sm">
                            <Pencil /> 수정
                          </Button>
                        }
                      />
                      <ActionButton
                        action={deleteHomeSection.bind(null, s.id)}
                        confirm={{ title: `'${s.title}' 섹션을 삭제할까요?`, confirmLabel: "삭제" }}
                        destructive
                        variant="ghost"
                        success="섹션을 삭제했어요"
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
    </>
  );
}
