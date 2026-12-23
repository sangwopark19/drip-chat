import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ImageOff } from "lucide-react";
import { GameReview } from "@/components/admin/game-review";
import { CharacterAdminActions } from "@/components/admin/character-admin-actions";
import { formatDateTime, num } from "@/components/admin/format";
import { AdminHeader, AdminSkeleton, adminHref, EmptyState, FilterChips, Pager, Pill, SearchBox, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CHARACTER_STATUS_LABEL, MODERATION_LABEL, REVIEW_LABEL, VISIBILITY_LABEL } from "@/lib/actions/admin-options";
import {
  adminCharacters,
  adminPendingCounts,
  CHARACTER_FILTERS,
  CHARACTER_SORTS,
  param,
  parsePage,
  pick,
  type AdminCharacterRow,
  type CharacterFilter,
  type CharacterSort,
} from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "캐릭터 관리" };

const FILTER_LABEL: Record<CharacterFilter, string> = {
  all: "전체",
  pending: "심사 대기",
  rejected: "반려",
  hidden: "숨김",
  violated: "정책 위반",
  adult: "성인",
  official: "공식",
  exclusive: "아른 온리",
  deleted: "삭제됨",
};

const SORT_LABEL: Record<CharacterSort, string> = { recent: "최근 등록순", reports: "신고 많은 순", chats: "대화 많은 순" };

export default function AdminCharactersPage(props: PageProps<"/admin/characters">) {
  return (
    <>
      <AdminHeader title="캐릭터" description="등록 심사와 운영 조치를 해요. 조치 사유는 캐릭터 기록에 남고 제작자에게 알림이 가요." />
      {process.env.MOBILE_CONFIG && (
        <Link href="/admin/mobile/review" className="text-sm font-medium text-primary hover:underline">앱 작품 검토로 이동</Link>
      )}
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <CharacterList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function CharacterList({ searchParams }: { searchParams: PageProps<"/admin/characters">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const q = param(sp.q, 100);
  const filter = pick(sp.filter, CHARACTER_FILTERS, "all");
  const sort = pick(sp.sort, CHARACTER_SORTS, "recent");
  const page = parsePage(sp.page);
  const [{ items, hasNext }, counts] = await Promise.all([adminCharacters({ q, filter, sort, page }), adminPendingCounts()]);

  const href = (patch: { filter?: CharacterFilter; sort?: CharacterSort; page?: number }) => {
    const f = patch.filter ?? filter;
    const s = patch.sort ?? sort;
    return adminHref("/admin/characters", {
      q,
      filter: f === "all" ? "" : f,
      sort: s === "recent" ? "" : s,
      page: patch.page ?? 1,
    });
  };

  return (
    <>
      <div className="flex flex-col gap-3">
        <SearchBox
          action="/admin/characters"
          q={q}
          placeholder="캐릭터 이름, 제작자 닉네임·이메일, 캐릭터 ID"
          hidden={{ filter: filter === "all" ? "" : filter, sort: sort === "recent" ? "" : sort }}
        />
        <FilterChips
          items={CHARACTER_FILTERS.map((f) => ({
            label: FILTER_LABEL[f],
            href: href({ filter: f }),
            active: f === filter,
            count: f === "pending" ? counts.reviews : undefined,
          }))}
        />
        <FilterChips items={CHARACTER_SORTS.map((s) => ({ label: SORT_LABEL[s], href: href({ sort: s }), active: s === sort }))} />
      </div>

      {items.length === 0 ? (
        <EmptyState>{filter === "pending" ? "심사를 기다리는 캐릭터가 없어요." : "조건에 맞는 캐릭터가 없어요."}</EmptyState>
      ) : (
        <TableFrame>
          <Table className="min-w-[980px]">
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">캐릭터</TableHead>
                <TableHead>제작자</TableHead>
                <TableHead>상태</TableHead>
                <TableHead className="text-right">신고</TableHead>
                <TableHead className="text-right">대화</TableHead>
                <TableHead>등록·수정</TableHead>
                <TableHead className="pr-4 text-right">조치</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((c) => (
                <CharacterRow key={c.id} c={c} />
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      )}
      <Pager page={page} hasNext={hasNext} href={(p) => href({ page: p })} />
    </>
  );
}

function CharacterRow({ c }: { c: AdminCharacterRow }) {
  const latestLog = c.actionLog.split("\n")[0];
  return (
    <TableRow className="align-top">
      <TableCell className="max-w-80 px-4 py-3">
        <div className="flex min-w-0 gap-3">
          <div className="flex shrink-0 flex-col gap-1">
            <div className="size-12 overflow-hidden rounded-xl bg-muted">
              {c.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
              ) : (
                <ImageOff className="m-auto mt-3.5 size-5 text-muted-foreground" />
              )}
            </div>
            {/* 제작자가 따로 넣은 목록 썸네일도 심사 대상이라 함께 보인다 */}
            {c.coverImage && (
              <div className="relative h-16 w-12 overflow-hidden rounded-lg bg-muted" title="목록 썸네일">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.coverImage} alt="목록 썸네일" loading="lazy" className="size-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-[9px] text-white">썸네일</span>
              </div>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <Link href={`/character/${c.id}`} className="truncate font-medium hover:underline" target="_blank">
              {c.name || "(이름 없음)"}
            </Link>
            {c.tagline && <p className="whitespace-normal text-xs font-medium">{c.tagline}</p>}
            <p className="line-clamp-2 whitespace-normal text-xs text-muted-foreground">{c.description || "소개 없음"}</p>
            {latestLog && (
              <details className="whitespace-normal text-[11px] text-muted-foreground">
                <summary className="cursor-pointer truncate">{latestLog}</summary>
                <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/60 p-2 font-sans">{c.actionLog}</pre>
              </details>
            )}
            {c.gameForReview && <GameReview game={c.gameForReview} />}
            {c.reviewNote && (
              <p className="whitespace-normal text-[11px] text-amber-300/90">제작자에게 보이는 심사 사유: {c.reviewNote}</p>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell className="py-3">
        <Link href={`/admin/users/${c.creatorId}`} className="flex flex-col hover:underline">
          <span className="font-medium">{c.creatorName}</span>
          <span className="text-xs text-muted-foreground">{c.creatorEmail}</span>
        </Link>
      </TableCell>
      <TableCell className="py-3">
        <div className="flex max-w-56 flex-wrap gap-1">
          <Pill tone={c.status === "published" ? "success" : c.status === "deleted" ? "danger" : "default"}>
            {CHARACTER_STATUS_LABEL[c.status] ?? c.status}
          </Pill>
          <Pill>{VISIBILITY_LABEL[c.visibility] ?? c.visibility}</Pill>
          {c.reviewStatus !== "approved" && (
            <Pill tone={c.reviewStatus === "pending" ? "warn" : "danger"}>{REVIEW_LABEL[c.reviewStatus] ?? c.reviewStatus}</Pill>
          )}
          {c.moderation !== "ok" && <Pill tone="danger">{MODERATION_LABEL[c.moderation] ?? c.moderation}</Pill>}
          {c.isAdult && <Pill tone="info">성인</Pill>}
          {c.isOfficial && <Pill tone="primary">공식</Pill>}
          {c.isExclusive && <Pill tone="primary">아른 온리</Pill>}
        </div>
      </TableCell>
      <TableCell className="py-3 text-right tabular-nums">
        {c.totalReports > 0 ? (
          <Link href={`/admin/reports?type=character`} className="hover:underline">
            <span className={c.openReports ? "font-semibold text-amber-400" : ""}>{num(c.openReports)}</span>
            <span className="text-muted-foreground"> / {num(c.totalReports)}</span>
          </Link>
        ) : (
          <span className="text-muted-foreground">0</span>
        )}
      </TableCell>
      <TableCell className="py-3 text-right tabular-nums">{num(c.chatCount)}</TableCell>
      <TableCell className="py-3 text-xs text-muted-foreground">
        <div className="flex flex-col">
          <span>{formatDateTime(c.createdAt)}</span>
          <span>수정 {formatDateTime(c.updatedAt)}</span>
        </div>
      </TableCell>
      <TableCell className="py-3 pr-4">
        <CharacterAdminActions
          character={{
            id: c.id,
            name: c.name || "(이름 없음)",
            status: c.status,
            visibility: c.visibility,
            isAdult: c.isAdult,
            isOfficial: c.isOfficial,
            isExclusive: c.isExclusive,
            boosted: Boolean(c.boostUntil && c.boostUntil > new Date()),
            moderation: c.moderation,
            reviewStatus: c.reviewStatus,
          }}
        />
      </TableCell>
    </TableRow>
  );
}
