import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ChevronLeft, Download, ExternalLink, ImageOff, Pencil } from "lucide-react";
import { EVENT_PHASE } from "@/components/admin/event-phase";
import { formatDateTime, formatDay, num } from "@/components/admin/format";
import {
  AdminHeader,
  AdminSection,
  AdminSkeleton,
  adminHref,
  EmptyState,
  FilterChips,
  Pill,
  SearchBox,
  StatCard,
  TableFrame,
  UserCell,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { eventAdminData, type EventAdminData, type EventClaim, type EventEntry } from "@/lib/event-admin";
import { storedEvent } from "@/lib/event-store";
import { eventPhase, type SiteEvent } from "@/lib/events";
import { EventVisibilityButton } from "@/components/admin/event-visibility-button";
import { param, pick } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "이벤트 관리" };

const TABS = ["entries", "claims", "claim-only", "check"] as const;
type Tab = (typeof TABS)[number];

export default function AdminEventPage(props: PageProps<"/admin/events/[slug]">) {
  return (
    <Suspense fallback={<AdminSkeleton rows={3} />}>
      <EventDetail params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

async function EventDetail({
  params,
  searchParams,
}: {
  params: PageProps<"/admin/events/[slug]">["params"];
  searchParams: PageProps<"/admin/events/[slug]">["searchParams"];
}) {
  await requireAdmin();
  await connection();
  const { slug } = await params;
  const stored = await storedEvent(slug);
  if (!stored) notFound();
  const { event, hidden } = stored;
  const sp = await searchParams;
  const q = param(sp.q).toLowerCase();
  const fallback: Tab = event.contest ? "entries" : "claims";
  const tab = pick(sp.tab, TABS, fallback);
  const data = await eventAdminData(event);
  const phase = event.unpublished ? { label: "공개 보류", tone: "default" as const } : EVENT_PHASE[eventPhase(event, new Date())];
  const path = `/admin/events/${event.slug}`;
  const s = data.summary;

  const tabs = [
    event.contest && { tab: "entries" as const, label: "응모작", count: s.entries },
    event.reward && { tab: "claims" as const, label: "혜택 받은 사람", count: s.claimed },
    event.reward && event.contest && { tab: "claim-only" as const, label: "받기만 한 사람", count: s.claimOnly },
    event.contest && { tab: "check" as const, label: "확인 필요", count: s.needsCheck },
  ].filter((t) => !!t);

  return (
    <>
      <Link href="/admin/events" className="flex w-fit items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> 이벤트
      </Link>
      <AdminHeader
        title={event.title}
        description={
          <span className="flex flex-wrap items-center gap-1.5">
            {hidden ? <Pill tone="warn">내림</Pill> : <Pill tone={phase.tone}>{phase.label}</Pill>}
            <span className="tabular-nums">
              {formatDay(event.startsAt)} ~ {formatDay(event.endsAt)}
            </span>
            {!hidden && !event.unpublished && new Date() >= event.listedFrom && <Link href={`/events/${event.slug}`} target="_blank" className="inline-flex items-center gap-0.5 hover:text-foreground">
              이벤트 페이지 <ExternalLink className="size-3" />
            </Link>}
          </span>
        }
        action={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" className="h-9 rounded-xl">
              <Link href={`${path}/edit`}>
                <Pencil /> 내용 고치기
              </Link>
            </Button>
            {!event.unpublished && <EventVisibilityButton slug={event.slug} hidden={hidden} />}
            {event.reward && <CsvButton path={path} kind="claims" label="받은 사람 CSV" />}
            {event.contest && <CsvButton path={path} kind="entries" label="응모작 CSV" />}
          </div>
        }
      />
      <Summary event={event} data={data} path={path} />
      <AdminSection>
        <FilterChips items={tabs.map((t) => ({ label: t.label, count: t.count, active: tab === t.tab, href: adminHref(path, { tab: t.tab, q }) }))} />
        <SearchBox action={path} q={q} placeholder="닉네임, 이메일, 캐릭터 이름" hidden={{ tab }} />
        {tab === "entries" || tab === "check" ? (
          <Entries rows={data.entries.filter((e) => (tab === "entries" || e.issues.length > 0) && matchEntry(e, q))} />
        ) : (
          <Claims rows={data.claims.filter((c) => (tab === "claims" || c.entries === 0) && matchClaim(c, q))} contest={!!event.contest} />
        )}
      </AdminSection>
      {event.contest && <ContestNotes event={event} />}
    </>
  );
}

const matchClaim = (c: EventClaim, q: string) => !q || `${c.name} ${c.email}`.toLowerCase().includes(q);
const matchEntry = (e: EventEntry, q: string) => !q || `${e.name} ${e.creatorName} ${e.creatorEmail}`.toLowerCase().includes(q);

function CsvButton({ path, kind, label }: { path: string; kind: "claims" | "entries"; label: string }) {
  return (
    <Button asChild variant="outline" size="sm" className="rounded-lg">
      {/* 파일 응답이라 Link 대신 a를 쓴다 */}
      <a href={`${path}/export?kind=${kind}`} download>
        <Download /> {label}
      </a>
    </Button>
  );
}

function Summary({ event, data, path }: { event: SiteEvent; data: EventAdminData; path: string }) {
  const s = data.summary;
  const split = (items: { label: string; count: number }[]) => items.map((i) => `${i.label} ${num(i.count)}`).join(", ");
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {s.cap !== null && (
        <StatCard
          label="혜택 받은 계정"
          value={`${num(s.claimed)} / ${num(s.cap)}`}
          sub={split(s.byChoice)}
          href={adminHref(path, { tab: "claims" })}
        />
      )}
      {event.contest && (
        <StatCard label="응모작" value={num(s.entries)} sub={split(s.byDivision)} href={adminHref(path, { tab: "entries" })} />
      )}
      {event.contest && <StatCard label="자동 조건을 통과한 제작자" value={num(s.qualifiedCreators)} sub="상품권 후보 · 내용 확인 후 확정" />}
      {event.reward && event.contest && (
        <StatCard
          label="받기만 한 계정"
          value={num(s.claimOnly)}
          sub={`응모만 한 제작자 ${num(s.entryOnly)}`}
          href={adminHref(path, { tab: "claim-only" })}
          tone={s.claimOnly > 0 ? "warn" : "default"}
        />
      )}
      {event.contest && s.needsCheck > 0 && (
        <StatCard label="확인 필요한 응모작" value={num(s.needsCheck)} sub="부문 밖, 비공개, 아른 온리 꺼짐 등" href={adminHref(path, { tab: "check" })} tone="warn" />
      )}
    </div>
  );
}

function Claims({ rows, contest }: { rows: EventClaim[]; contest: boolean }) {
  if (rows.length === 0) return <EmptyState>해당하는 사람이 없어요.</EmptyState>;
  return (
    <TableFrame>
      <div className="overflow-x-auto">
        <Table className="min-w-[640px]">
          <TableHeader>
            <TableRow>
              <TableHead className="px-4">받은 사람</TableHead>
              <TableHead>고른 부문</TableHead>
              <TableHead>받은 때</TableHead>
              {contest && <TableHead className="pr-4 text-right">응모작</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.userId}>
                <TableCell className="max-w-64 px-4 py-2.5">
                  <UserCell id={c.userId} name={c.name} email={c.email} />
                </TableCell>
                <TableCell>{c.choice}</TableCell>
                <TableCell className="text-xs text-muted-foreground tabular-nums">{formatDateTime(c.at)}</TableCell>
                {contest && (
                  <TableCell className="pr-4 text-right tabular-nums">
                    {c.entries === 0 ? (
                      <Pill tone="warn">없음</Pill>
                    ) : (
                      <span>
                        {num(c.entries)}
                        {c.validEntries < c.entries && <span className="text-xs text-amber-400"> (자동 조건 통과 {num(c.validEntries)})</span>}
                      </span>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </TableFrame>
  );
}

function Entries({ rows }: { rows: EventEntry[] }) {
  if (rows.length === 0) return <EmptyState>해당하는 응모작이 없어요.</EmptyState>;
  return (
    <TableFrame>
      <div className="overflow-x-auto">
        <Table className="min-w-[900px]">
          <TableHeader>
            <TableRow>
              <TableHead className="px-4">캐릭터</TableHead>
              <TableHead>제작자</TableHead>
              <TableHead>부문</TableHead>
              <TableHead>처음 공개</TableHead>
              <TableHead>응모 등록</TableHead>
              <TableHead className="text-right">대화</TableHead>
              <TableHead className="text-right">좋아요</TableHead>
              <TableHead className="pr-4">크레딧</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((e) => (
              <TableRow key={e.id} className="align-top">
                <TableCell className="max-w-72 px-4 py-2.5">
                  <div className="flex min-w-0 gap-3">
                    <div className="size-11 shrink-0 overflow-hidden rounded-xl bg-muted">
                      {e.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={e.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
                      ) : (
                        <ImageOff className="m-auto mt-3 size-5 text-muted-foreground" />
                      )}
                    </div>
                    <div className="flex min-w-0 flex-col gap-1">
                      <Link href={`/character/${e.id}`} target="_blank" className="truncate font-medium hover:underline">
                        {e.name || "(이름 없음)"}
                      </Link>
                      <span className="text-xs text-muted-foreground">시작 상황 {num(e.scenarioCount)}개</span>
                      {e.issues.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {e.issues.map((i) => (
                            <Pill key={i} tone="warn">
                              {i}
                            </Pill>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="max-w-52 py-2.5">
                  <UserCell id={e.creatorId} name={e.creatorName} email={e.creatorEmail} />
                </TableCell>
                <TableCell className="py-2.5">{e.division ? <Pill tone="primary">{e.division}</Pill> : <Pill>부문 밖</Pill>}</TableCell>
                <TableCell className="py-2.5 text-xs text-muted-foreground tabular-nums">{e.publishedAt ? formatDateTime(e.publishedAt) : "공개 전"}</TableCell>
                <TableCell className="py-2.5 text-xs text-muted-foreground tabular-nums">{e.enteredAt ? formatDateTime(e.enteredAt) : "확인 필요"}</TableCell>
                <TableCell className="py-2.5 text-right tabular-nums">{num(e.chatCount)}</TableCell>
                <TableCell className="py-2.5 text-right tabular-nums">{num(e.likeCount)}</TableCell>
                <TableCell className="py-2.5 pr-4">{e.creditClaimed ? <Pill tone="success">받음</Pill> : <Pill>안 받음</Pill>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </TableFrame>
  );
}

function ContestNotes({ event }: { event: SiteEvent }) {
  const contest = event.contest!;
  return (
    <AdminSection title="응모작을 고르는 기준">
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        <li>
          해시태그 <span className="font-medium text-foreground">{contest.tag}</span>를 단 캐릭터를 모아요. 지운 캐릭터는 빼요.
        </li>
        {contest.divisions.map((d) => (
          <li key={d.value}>
            {d.label}: {d.publishedFrom ? `${formatDay(d.publishedFrom)}부터 ` : ""}
            {formatDay(d.publishedUntil)}까지 처음 공개한 캐릭터. 마감 {formatDateTime(d.entryUntil)}
            {d.exclusiveOnly ? ". 아른 온리를 켜야 해요" : ""}
          </li>
        ))}
        <li>태그와 부문 조건을 갖춰 전체 공개로 등록한 순서대로 한 분당 부문별 {contest.limitPerDivision}편까지 세요. 응모 시각이 없는 이전 작품은 직접 확인해 주세요.</li>
        <li>공개 상태와 심사 결과, 추가 시작 상황 수는 자동으로 확인해요. 상품권을 보내기 전에 공모전 주제와 실제로 추가한 장면을 직접 확인해 주세요.</li>
      </ul>
    </AdminSection>
  );
}
