import { Suspense } from "react";
import type { Metadata } from "next";
import { Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { BannerEditor } from "@/components/admin/banner-editor";
import { formatDateTime } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, EmptyState, Pill, TableFrame } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BANNER_TYPE_LABEL, BANNER_TYPES } from "@/lib/actions/admin-options";
import { deleteBanner, setBannerActive } from "@/lib/actions/admin-site";
import { isRetiredBanner } from "@/lib/banner-text";
import { adminBanners } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "배너 관리" };

export default function AdminBannersPage() {
  return (
    <>
      <AdminHeader
        title="배너"
        description="홈 상단 캐러셀과 띠 배너를 관리해요. 이전 진입 팝업과 가입 보상 배너는 홈에 표시되지 않아요."
        action={
          <BannerEditor
            trigger={
              <Button className="h-9 rounded-xl px-3.5">
                <Plus /> 새 배너
              </Button>
            }
          />
        }
      />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <BannerList />
      </Suspense>
    </>
  );
}

async function BannerList() {
  await requireAdmin();
  const rows = await adminBanners();
  if (rows.length === 0) return <EmptyState>등록된 배너가 없어요.</EmptyState>;

  return (
    <>
      {([...BANNER_TYPES, "popup"] as const).map((type) => {
        const list = rows.filter((b) => b.type === type);
        if (list.length === 0) return null;
        return (
          <AdminSection key={type} title={`${BANNER_TYPE_LABEL[type]} (${list.length})`}>
            <TableFrame>
              <Table className="min-w-[860px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-4">배너</TableHead>
                    <TableHead>링크</TableHead>
                    <TableHead>기간</TableHead>
                    <TableHead className="text-right">정렬</TableHead>
                    <TableHead>상태</TableHead>
                    <TableHead className="pr-4 text-right">관리</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((b) => {
                    const retired = isRetiredBanner(b);
                    return (
                      <TableRow key={b.id}>
                        <TableCell className="max-w-96 px-4">
                          <div className="flex items-center gap-3">
                            <div className="aspect-[16/9] w-24 shrink-0 overflow-hidden rounded-lg bg-muted">
                              {b.imageUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={b.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
                              )}
                            </div>
                            <div className="flex min-w-0 flex-col">
                              {b.label && <span className="text-[11px] font-semibold text-primary">{b.label}</span>}
                              <span className="truncate font-medium">{b.title || "(그림만)"}</span>
                              {b.subtitle && <span className="truncate text-xs text-muted-foreground">{b.subtitle}</span>}
                              {b.tags.length > 0 && <span className="truncate text-[11px] text-muted-foreground">{b.tags.map((t) => `#${t}`).join(" ")}</span>}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="max-w-48 truncate text-xs text-muted-foreground">{b.href}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          <div className="flex flex-col">
                            <span>{b.startsAt ? formatDateTime(b.startsAt) : "바로"}</span>
                            <span>~ {b.endsAt ? formatDateTime(b.endsAt) : "계속"}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{b.sortOrder}</TableCell>
                        <TableCell>
                          {retired ? (
                            <Pill>노출 중단</Pill>
                          ) : b.state === "live" ? (
                            <Pill tone="success">노출 중</Pill>
                          ) : b.state === "off" ? (
                            <Pill>꺼짐</Pill>
                          ) : b.state === "ended" ? (
                            <Pill>종료</Pill>
                          ) : (
                            <Pill tone="info">예약</Pill>
                          )}
                        </TableCell>
                        <TableCell className="pr-4">
                          {retired ? (
                            <span className="text-xs text-muted-foreground">조회 전용</span>
                          ) : (
                            <div className="flex justify-end gap-1.5">
                              <ActionButton action={setBannerActive.bind(null, b.id, !b.active)} variant="ghost" success={b.active ? "배너를 껐어요" : "배너를 켰어요"}>
                                {b.active ? <EyeOff /> : <Eye />}
                                {b.active ? "끄기" : "켜기"}
                              </ActionButton>
                              <BannerEditor
                                banner={{
                                  id: b.id,
                                  type: b.type,
                                  label: b.label,
                                  title: b.title,
                                  subtitle: b.subtitle,
                                  imageUrl: b.imageUrl,
                                  href: b.href,
                                  tags: b.tags,
                                  startsAt: b.startsAt?.toISOString() ?? null,
                                  endsAt: b.endsAt?.toISOString() ?? null,
                                  sortOrder: b.sortOrder,
                                  active: b.active,
                                }}
                                trigger={
                                  <Button variant="outline" size="sm">
                                    <Pencil /> 수정
                                  </Button>
                                }
                              />
                              <ActionButton
                                action={deleteBanner.bind(null, b.id)}
                                confirm={{ title: `'${b.title || "그림만 있는"}' 배너를 삭제할까요?`, description: "삭제하면 되돌릴 수 없어요.", confirmLabel: "삭제" }}
                                destructive
                                variant="ghost"
                                success="배너를 삭제했어요"
                              >
                                <Trash2 /> 삭제
                              </ActionButton>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableFrame>
          </AdminSection>
        );
      })}
    </>
  );
}
