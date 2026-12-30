import { AdminSubmit } from "@/components/admin/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Ban, Check, EyeOff, ShieldAlert, Trash2, X } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { formatDateTime, num } from "@/components/admin/format";
import { SuspendButton } from "@/components/admin/suspend-button";
import { AdminHeader, AdminSkeleton, adminHref, EmptyState, FilterChips, Pager, Pill } from "@/components/admin/ui";
import { closeReportGroup, reportQuickAction, reportSuspendAuthor } from "@/lib/actions/admin-content";
import { MODERATION_LABEL, REPORT_STATUS_LABEL } from "@/lib/actions/admin-options";
import { isSuspended, REPORT_TARGET_LABEL, REPORT_TARGETS, reportReasonLabel } from "@/lib/moderation";
import {
  adminPendingCounts,
  adminReportGroups,
  parsePage,
  pick,
  REPORT_STATUSES,
  type ReportGroup,
  type ReportStatus,
  type ReportTargetPreview,
} from "@/lib/queries/admin";
import { db } from "@/db";
import { rotateEvidence, openCases } from "@/lib/access/reports";
import { MessageCase } from "./message-case";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "신고 처리" };

const TYPE_FILTERS = ["all", ...REPORT_TARGETS] as const;

export default function AdminReportsPage(props: PageProps<"/admin/reports">) {
  return (
    <>
      <AdminHeader
        title="신고"
        description="담당자는 신고자가 제출한 대화 또는 장면 사본만 확인해요. 기존 신고는 같은 대상끼리 묶어서 처리해요."
      />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <ReportList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function ReportList({ searchParams }: { searchParams: PageProps<"/admin/reports">["searchParams"] }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const status = pick(sp.status, REPORT_STATUSES, "open");
  const type = pick(sp.type, TYPE_FILTERS, "all");
  const page = parsePage(sp.page);
  const [{ items, hasNext }, counts, cases] = await Promise.all([
    adminReportGroups({ status, type, page }), adminPendingCounts(),
    page === 1 && status === "open" && (type === "all" || type === "message" || type === "image") ? openCases(db, admin.id) : [],
  ]);

  const visibleCases = cases.filter(row => type === "all" || (row.image ? type === "image" : type === "message"));
  const href = (patch: { status?: ReportStatus; type?: (typeof TYPE_FILTERS)[number]; page?: number }) => {
    const s = patch.status ?? status;
    const t = patch.type ?? type;
    return adminHref("/admin/reports", { status: s === "open" ? "" : s, type: t === "all" ? "" : t, page: patch.page ?? 1 });
  };

  return (
    <>
      <div className="flex flex-col gap-2">
        <FilterChips
          items={REPORT_STATUSES.map((s) => ({
            label: REPORT_STATUS_LABEL[s],
            href: href({ status: s }),
            active: s === status,
            count: s === "open" ? counts.reportTargets : undefined,
          }))}
        />
        <FilterChips
          items={TYPE_FILTERS.map((t) => ({ label: t === "all" ? "전체 유형" : REPORT_TARGET_LABEL[t], href: href({ type: t }), active: t === type }))}
        />
      </div>

      {cases.length > 0 && process.env.MOBILE_EVIDENCE_KEYS && (
        <form action={async () => {
          "use server";
          await rotateEvidence(db, (await requireAdmin()).id);
        }}>
          <AdminSubmit className="rounded-xl border px-4 py-2 text-sm">미종결 사본 최대 50건을 현재 키로 다시 암호화</AdminSubmit>
        </form>
      )}
      {visibleCases.map(row => (
        <article key={row.id} className="grid gap-3 rounded-2xl border border-border/70 bg-card p-4 text-sm">
          <header className="flex flex-wrap items-center gap-2">
            <Pill tone="primary">{row.image ? "장면 이미지 신고" : "답변 신고"}</Pill>
            <strong>{reportReasonLabel(row.reason)}</strong>
            <span>{formatDateTime(row.createdAt)}</span>
          </header>
          {row.assigned && row.assigned !== admin.id ? (
            <p className="text-muted-foreground">다른 담당자가 확인 중이에요.</p>
          ) : <MessageCase id={row.id} mine={row.assigned === admin.id} />}
        </article>
      ))}
      {items.length === 0 && visibleCases.length === 0 ? (
        <EmptyState>{status === "open" ? "처리할 신고가 없어요." : "해당하는 신고가 없어요."}</EmptyState>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((g) => (
            <ReportCard key={`${g.targetType}:${g.targetId}`} group={g} open={status === "open"} />
          ))}
        </div>
      )}
      <Pager page={page} hasNext={hasNext} href={(p) => href({ page: p })} />
    </>
  );
}

function ReportCard({ group: g, open }: { group: ReportGroup; open: boolean }) {
  const t = g.targetType;
  const p = g.preview;
  const canSuspendAuthor = Boolean(p) && t !== "message" && !(p?.kind === "user" && (p.role === "admin" || isSuspended(p)));
  const quick = (action: "hide" | "violate" | "delete") => reportQuickAction.bind(null, t, g.targetId, action);
  const noteRequired = { label: "조치 사유", required: true, placeholder: "처리 기록에 남아요" };

  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <Pill tone="primary">{REPORT_TARGET_LABEL[t]}</Pill>
        <span className="text-sm font-semibold">신고 {num(g.count)}건</span>
        <div className="flex flex-wrap gap-1">
          {g.reasons.map((r) => (
            <Pill key={r} tone={r === "minor_sexual" ? "danger" : "default"}>
              {reportReasonLabel(r)}
            </Pill>
          ))}
        </div>
        <span className="ml-auto text-xs text-muted-foreground">최근 {formatDateTime(g.latestAt)}</span>
      </header>

      <div className="rounded-xl border border-border/60 bg-background/40 p-3">
        {p ? <TargetPreview preview={p} /> : <p className="text-sm text-muted-foreground">대상이 이미 삭제되었어요. (ID {g.targetId})</p>}
      </div>

      <details className="group text-sm" open={g.items.length <= 3}>
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">신고 내역 {g.items.length}건</summary>
        <ul className="mt-2 flex flex-col divide-y divide-border/60">
          {g.items.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 py-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <Link href={`/admin/users/${r.reporterId}`} className="font-medium hover:underline">
                  {r.reporterName}
                </Link>
                <span className="text-muted-foreground">{reportReasonLabel(r.reason)}</span>
                <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(r.createdAt)}</span>
              </div>
              {r.detail && <p className="whitespace-pre-wrap text-muted-foreground">{r.detail}</p>}
              {r.status !== "open" && (
                <p className="text-xs text-muted-foreground">
                  {REPORT_STATUS_LABEL[r.status]} · {r.handledByName ?? "운영자"} · {formatDateTime(r.handledAt)}
                  {r.adminNote && ` · ${r.adminNote}`}
                </p>
              )}
            </li>
          ))}
        </ul>
      </details>

      {open && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
          {(t === "character" || t === "message" || t === "post") && p && (
            <ActionButton
              action={quick("hide")}
              confirm={{
                title: t === "message" ? "대화 캐릭터 숨김" : `${REPORT_TARGET_LABEL[t]} 숨김`,
                description: t === "message" ? "이 메시지가 나온 캐릭터를 목록에서 숨기고 신고를 조치 완료로 닫아요." : "숨기고 신고를 조치 완료로 닫아요.",
                confirmLabel: "숨기기",
              }}
              note={noteRequired}
              destructive
              success="숨기고 신고를 처리했어요"
            >
              <EyeOff /> {t === "message" ? "캐릭터 숨김" : "숨김"}
            </ActionButton>
          )}
          {(t === "character" || t === "message") && p && (
            <ActionButton
              action={quick("violate")}
              confirm={{
                title: "정책 위반 처리",
                description: "캐릭터를 숨기고 새 대화·이어 대화를 모두 막아요. 신고는 조치 완료로 닫혀요.",
                confirmLabel: "위반 처리",
              }}
              note={noteRequired}
              destructive
              success="정책 위반으로 처리했어요"
            >
              <ShieldAlert /> 위반 처리
            </ActionButton>
          )}
          {t !== "message" && t !== "user" && p && (
            <ActionButton
              action={quick("delete")}
              confirm={{
                title: `${REPORT_TARGET_LABEL[t]} 삭제`,
                description: t === "character" ? "캐릭터를 삭제 상태로 바꿔요(복구 가능)." : "되돌릴 수 없어요. 삭제하고 신고를 조치 완료로 닫아요.",
                confirmLabel: "삭제",
              }}
              note={noteRequired}
              destructive
              success="삭제하고 신고를 처리했어요"
            >
              <Trash2 /> 삭제
            </ActionButton>
          )}
          {canSuspendAuthor && (
            <SuspendButton
              action={reportSuspendAuthor.bind(null, t, g.targetId)}
              variant="outline"
              description="작성자를 정지하고 모든 기기에서 로그아웃시켜요. 사유는 회원에게 메일로 전달되고, 신고는 조치 완료로 닫혀요."
            >
              <Ban /> {t === "user" ? "사용자 정지" : "작성자 정지"}
            </SuspendButton>
          )}
          <div className="ml-auto flex gap-2">
            <ActionButton
              action={closeReportGroup.bind(null, t, g.targetId, "dismissed")}
              confirm={{ title: "신고 기각", description: "위반이 아니라고 판단해 닫아요. 신고자에게 검토 결과 알림이 가요.", confirmLabel: "기각" }}
              note={{ label: "운영 메모", placeholder: "내부 기록용 (신고자에게 보이지 않아요)" }}
              success="신고를 기각했어요"
            >
              <X /> 기각
            </ActionButton>
            <ActionButton
              action={closeReportGroup.bind(null, t, g.targetId, "resolved")}
              variant="default"
              confirm={{
                title: "조치 완료로 닫기",
                description: "다른 곳에서 이미 조치했다면 완료로 닫아요. 신고자에게 조치 알림이 가요.",
                confirmLabel: "완료",
              }}
              note={{ label: "운영 메모", placeholder: "어떤 조치를 했는지 (내부 기록용)" }}
              success="신고를 처리했어요"
            >
              <Check /> 조치 완료
            </ActionButton>
          </div>
        </footer>
      )}
    </article>
  );
}

function TargetPreview({ preview: p }: { preview: ReportTargetPreview }) {
  switch (p.kind) {
    case "character":
      return (
        <div className="flex gap-3">
          <div className="size-16 shrink-0 overflow-hidden rounded-xl bg-muted">
            {p.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Link href={`/character/${p.id}`} target="_blank" className="font-semibold hover:underline">
                {p.name || "(이름 없음)"}
              </Link>
              {p.moderation !== "ok" && <Pill tone="danger">{MODERATION_LABEL[p.moderation]}</Pill>}
              {p.status === "deleted" && <Pill tone="danger">삭제됨</Pill>}
              {p.isAdult && <Pill tone="info">성인</Pill>}
            </div>
            <p className="line-clamp-3 text-sm text-muted-foreground">{p.description || "소개 없음"}</p>
            <Author id={p.authorId} name={p.authorName} label="제작자" />
          </div>
        </div>
      );
    case "comment":
      return (
        <div className="flex flex-col gap-1.5">
          <p className="whitespace-pre-wrap text-sm">{p.content}</p>
          <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <Author id={p.authorId} name={p.authorName} label="작성자" />
            <span>·</span>
            <Link href={`/character/${p.characterId}`} target="_blank" className="hover:underline">
              {p.characterName} 캐릭터 댓글
            </Link>
            <span>· {formatDateTime(p.createdAt)}</span>
          </p>
        </div>
      );
    case "message":
      return (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">
            <Link href={`/character/${p.characterId}`} target="_blank" className="font-medium hover:underline">
              {p.characterName}
            </Link>
            {p.characterModeration !== "ok" && ` (${MODERATION_LABEL[p.characterModeration]})`} · 대화한 사용자{" "}
            <Link href={`/admin/users/${p.ownerId}`} className="hover:underline">
              {p.ownerName}
            </Link>{" "}
            · {formatDateTime(p.createdAt)}
          </p>
          {p.editedAt && (
            <p className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-300">
              대화한 사용자가 {formatDateTime(p.editedAt)}에 이 메시지를 직접 수정했어요. AI가 만든 원문이 아닐 수 있어요.
            </p>
          )}
          <div className="flex flex-col gap-1.5">
            {p.before.map((m) => (
              <ContextLine key={m.id} role={m.role} content={m.content} />
            ))}
            <ContextLine role={p.role} content={p.content} highlight />
            {p.after.map((m) => (
              <ContextLine key={m.id} role={m.role} content={m.content} />
            ))}
          </div>
        </div>
      );
    case "image":
      return (
        <div className="flex gap-3">
          <a href={p.url} target="_blank" rel="noreferrer" className="size-28 shrink-0 overflow-hidden rounded-xl bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="신고된 이미지" loading="lazy" className={p.isAdult ? "size-full object-cover blur-md hover:blur-none" : "size-full object-cover"} />
          </a>
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            <p className="line-clamp-4 text-muted-foreground">{p.prompt}</p>
            <p className="text-xs text-muted-foreground">
              <Author id={p.authorId} name={p.authorName} label="생성자" /> · {formatDateTime(p.createdAt)}
              {p.isAdult && " · 성인 이미지"}
            </p>
          </div>
        </div>
      );
    case "user":
      return (
        <div className="flex flex-col gap-1 text-sm">
          <Link href={`/admin/users/${p.id}`} className="font-semibold hover:underline">
            {p.name}
          </Link>
          <p className="text-xs text-muted-foreground">
            {p.email} · 가입 {formatDateTime(p.createdAt)}
            {p.role === "admin" && " · 관리자"}
            {isSuspended(p) && ` · ${formatDateTime(p.suspendedUntil)}까지 정지 중`}
          </p>
        </div>
      );
    case "post":
      return (
        <div className="flex flex-col gap-2">
          <p className="line-clamp-6 whitespace-pre-wrap text-sm">{p.content}</p>
          {p.images.length > 0 && (
            <div className="flex gap-2 overflow-x-auto">
              {p.images.slice(0, 4).map((url) => (
                <a key={url} href={url} target="_blank" rel="noreferrer" className="size-20 shrink-0 overflow-hidden rounded-lg bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" loading="lazy" className="size-full object-cover" />
                </a>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            <Author id={p.authorId} name={p.authorName} label="작성자" /> · {formatDateTime(p.createdAt)}
            {p.moderation !== "ok" && " · 숨김 상태"}
          </p>
        </div>
      );
    case "post_comment":
      return (
        <div className="flex flex-col gap-1.5">
          <p className="whitespace-pre-wrap text-sm">{p.content}</p>
          <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <Author id={p.authorId} name={p.authorName} label="작성자" />
            <span>·</span>
            <Link href={`/creator/${p.postAuthorId}`} target="_blank" className="hover:underline">
              게시글 보기
            </Link>
            <span>· {formatDateTime(p.createdAt)}</span>
          </p>
        </div>
      );
  }
}

function Author({ id, name, label }: { id: string; name: string; label: string }) {
  return (
    <span className="text-xs text-muted-foreground">
      {label}{" "}
      <Link href={`/admin/users/${id}`} className="font-medium text-foreground/80 hover:underline">
        {name}
      </Link>
    </span>
  );
}

function ContextLine({ role, content, highlight }: { role: string; content: string; highlight?: boolean }) {
  return (
    <div
      className={
        highlight
          ? "rounded-lg border border-amber-400/40 bg-amber-400/[0.07] px-3 py-2 text-sm"
          : "rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
      }
    >
      <span className="mr-1.5 font-semibold">{role === "user" ? "사용자" : "AI"}</span>
      <span className={highlight ? "whitespace-pre-wrap" : "line-clamp-3 whitespace-pre-wrap"}>{content}</span>
    </div>
  );
}

