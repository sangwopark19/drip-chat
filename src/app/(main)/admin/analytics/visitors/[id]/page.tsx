import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye, MousePointerClick, Zap } from "lucide-react";
import { AnalyticsTabs, deviceLabel, duration, placeLabel, sourceLabel } from "@/components/admin/analytics/parts";
import { formatDateTime, formatDay, num } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, Panel, Pill, StatCard } from "@/components/admin/ui";
import { analyticsJourney, type JourneyEvent } from "@/lib/queries/analytics";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "방문 기록" };

const clock = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

export default function AdminVisitorPage(props: PageProps<"/admin/analytics/visitors/[id]">) {
  return (
    <>
      <AdminHeader title="방문 기록" description="방문자 한 명(브라우저 단위)이 언제 어디서 들어와 어떤 화면을 보고 무엇을 눌렀는지 시간 순서로 보여 줘요." />
      <AnalyticsTabs active="/admin/analytics/visitors" />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <Journey params={props.params} />
      </Suspense>
    </>
  );
}

async function Journey({ params }: { params: PageProps<"/admin/analytics/visitors/[id]">["params"] }) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) notFound();
  const data = await analyticsJourney(id);
  if (!data) notFound();

  const { sessions, users } = data;
  const first = sessions[sessions.length - 1];
  const pageviews = sessions.reduce((sum, s) => sum + s.pageviews, 0);
  const clicks = sessions.reduce((sum, s) => sum + s.timeline.filter((e) => e.type === "click").length, 0);

  return (
    <>
      <AdminSection>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <code className="rounded-md bg-muted px-2 py-0.5 text-xs">{data.visitorId}</code>
          {users.length === 0 ? (
            <Pill>비회원</Pill>
          ) : (
            users.map((u) => (
              <Link key={u.id} href={`/admin/users/${u.id}`} className="flex items-center gap-1.5 hover:underline">
                <Pill tone="primary">회원</Pill>
                <span className="font-medium">{u.name}</span>
                <span className="text-xs text-muted-foreground">{u.email} · 가입 {formatDateTime(u.createdAt)}</span>
              </Link>
            ))
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="세션" value={num(sessions.length)} sub={sessions.length >= 50 ? "최근 50개만 보여 줘요" : undefined} />
          <StatCard label="페이지 조회" value={num(pageviews)} />
          <StatCard label="클릭" value={num(clicks)} />
          <StatCard label="첫 방문" value={formatDay(first.startedAt)} sub={sourceLabel(first)} />
        </div>
        {data.truncated && <p className="text-xs text-muted-foreground">기록이 많아 오래된 세션의 일부 기록(3,000개 넘는 몫)은 생략했어요.</p>}
      </AdminSection>

      <AdminSection title="세션별 기록" description="최근 세션부터 보여 줘요. 각 세션 안에서는 일어난 순서대로예요.">
        {sessions.map((s) => (
          <Panel key={s.id} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="font-semibold">{formatDateTime(s.startedAt)}</span>
                <span className="text-xs text-muted-foreground">
                  {duration(s.lastSeenAt.getTime() - s.startedAt.getTime())} · 페이지 {num(s.pageviews)} · 클릭·이벤트 {num(s.events)}
                </span>
                {s.userId && <Pill tone="primary">로그인</Pill>}
              </div>
              <span className="text-xs text-muted-foreground">
                {deviceLabel(s.device)} · {[s.browser, s.os].filter(Boolean).join(" · ") || "-"}
                {s.screenWidth ? ` · ${s.screenWidth}×${s.screenHeight}` : ""} · {placeLabel(s)}
              </span>
            </div>
            <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">유입</dt>
              <dd className="min-w-0 break-all">
                {sourceLabel(s)}
                {s.referrer && <span className="ml-1.5 text-muted-foreground">{s.referrer}</span>}
                {(s.utmTerm || s.utmContent) && <span className="ml-1.5 text-muted-foreground">term {s.utmTerm || "-"} · content {s.utmContent || "-"}</span>}
              </dd>
              <dt className="text-muted-foreground">첫 페이지</dt>
              <dd>
                <code>{s.landingPath}</code>
              </dd>
            </dl>
            {s.timeline.length === 0 ? (
              <p className="text-xs text-muted-foreground">이 세션의 기록은 보관 기간(180일)이 지나 지웠어요.</p>
            ) : (
              <ol className="flex flex-col border-l border-border/70 pl-3">
                {s.timeline.map((e) => (
                  <TimelineRow key={e.id} event={e} />
                ))}
              </ol>
            )}
          </Panel>
        ))}
      </AdminSection>
    </>
  );
}

function TimelineRow({ event: e }: { event: JourneyEvent }) {
  const time = <span className="w-16 shrink-0 text-[11px] tabular-nums text-muted-foreground">{clock.format(e.createdAt)}</span>;
  if (e.type === "pageview") {
    return (
      <li className="flex items-start gap-2 py-1 text-sm">
        {time}
        <Eye className="mt-0.5 size-3.5 shrink-0 text-sky-400" aria-label="페이지 조회" />
        <div className="flex min-w-0 flex-col">
          <span className="min-w-0 break-all">
            <code className="text-xs">
              {e.path}
              {e.search}
            </code>
            {e.title && <span className="ml-2 text-xs text-muted-foreground">{e.title}</span>}
          </span>
          <span className="text-[11px] text-muted-foreground">
            체류 {duration(e.durationMs)} · 스크롤 {e.scrollDepth == null ? "-" : `${e.scrollDepth}%`}
          </span>
        </div>
      </li>
    );
  }
  if (e.type === "click") {
    const p = e.props as { tx?: string; tag?: string; hr?: string; x?: number; y?: number; vw?: number };
    return (
      <li className="flex items-start gap-2 py-1 text-sm">
        {time}
        <MousePointerClick className="mt-0.5 size-3.5 shrink-0 text-amber-400" aria-label="클릭" />
        <span className="min-w-0 break-all text-xs">
          {p.tx ? <span className="text-foreground">&lsquo;{p.tx}&rsquo;</span> : <span className="text-muted-foreground">{p.tag || "화면"}</span>}
          {p.hr && <code className="ml-1.5 text-muted-foreground">→ {p.hr}</code>}
          <span className="ml-1.5 text-[11px] text-muted-foreground">
            ({num(p.x ?? 0)}, {num(p.y ?? 0)} · 너비 {num(p.vw ?? 0)})
          </span>
        </span>
      </li>
    );
  }
  const props = Object.entries(e.props ?? {});
  return (
    <li className="flex items-start gap-2 py-1 text-sm">
      {time}
      <Zap className="mt-0.5 size-3.5 shrink-0 text-emerald-400" aria-label="이벤트" />
      <span className="min-w-0 break-all text-xs">
        <span className="font-medium text-foreground">{e.name}</span>
        {props.length > 0 && <span className="ml-1.5 text-muted-foreground">{props.map(([k, v]) => `${k}=${String(v)}`).join(" · ")}</span>}
        <code className="ml-1.5 text-muted-foreground">{e.path}</code>
      </span>
    </li>
  );
}
