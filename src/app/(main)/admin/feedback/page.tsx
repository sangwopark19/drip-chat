import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { formatDateTime, num, percent } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, FilterChips, Pager, Panel, Pill, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { feedbackReasonLabel } from "@/lib/actions/admin-options";
import { adminFeedback, FEEDBACK_PERIODS, param, parsePage, pick, type FeedbackPeriod } from "@/lib/queries/admin";
import { talkOpinionReport } from "@/lib/queries/return-report";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "답변 평가" };

const PERIOD_LABEL: Record<FeedbackPeriod, string> = { "7": "최근 7일", "30": "최근 30일", all: "전체 기간" };

export default function AdminFeedbackPage(props: PageProps<"/admin/feedback">) {
  return (
    <>
      <AdminHeader title="답변 평가" description="사용자가 남긴 좋아요·아쉬워요로 모델 품질을 살펴봐요." />
      <Suspense fallback={<AdminSkeleton rows={3} />}>
        <Feedback searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Feedback({ searchParams }: { searchParams: PageProps<"/admin/feedback">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const period = pick(sp.period, FEEDBACK_PERIODS, "30");
  const model = param(sp.model, 200);
  const page = parsePage(sp.page);
  const [{ byModel, reasons, recent }, opinions] = await Promise.all([adminFeedback({ period, model, page }), talkOpinionReport(period)]);

  const href = (patch: { period?: FeedbackPeriod; model?: string; page?: number }) => {
    const p = patch.period ?? period;
    return adminHref("/admin/feedback", { period: p === "30" ? "" : p, model: patch.model ?? model, page: patch.page ?? 1 });
  };
  const totalDislikes = reasons.reduce((s, r) => s + r.count, 0);
  const modelName = byModel.find((m) => m.modelId === model)?.name ?? model;

  return (
    <>
      <FilterChips items={FEEDBACK_PERIODS.map((p) => ({ label: PERIOD_LABEL[p], href: href({ period: p }), active: p === period }))} />

      <AdminSection title="오늘 대화 의견" description="무료 답변을 다 쓴 화면에서 고른 횟수">
        {opinions.length === 0 ? (
          <EmptyState>아직 없어요</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[620px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">모델</TableHead>
                  <TableHead className="text-right">좋았어요</TableHead>
                  <TableHead className="text-right">아쉬웠어요</TableHead>
                  <TableHead className="pr-4">아쉬운 점</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {opinions.map((o) => (
                  <TableRow key={o.modelId || "none"} className="align-top">
                    <TableCell className="px-4 font-medium">{o.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(o.good)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(o.bad)}</TableCell>
                    <TableCell className="whitespace-normal pr-4 text-xs text-muted-foreground">
                      {o.reasons.map((r) => `${feedbackReasonLabel(r.reason)} ${num(r.count)}`).join(" · ") || "-"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>

      <AdminSection title="모델별 평가" description="모델 이름을 누르면 그 모델의 아쉬워요만 볼 수 있어요.">
        {byModel.length === 0 ? (
          <EmptyState>이 기간에 받은 평가가 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[620px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">모델</TableHead>
                  <TableHead className="text-right">좋아요</TableHead>
                  <TableHead className="text-right">아쉬워요</TableHead>
                  <TableHead className="w-48 pr-4">좋아요 비율</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {byModel.map((m) => {
                  const total = m.likes + m.dislikes;
                  const ratio = total ? (m.likes / total) * 100 : 0;
                  return (
                    <TableRow key={m.modelId || "none"} className={m.modelId === model && model ? "bg-primary/[0.06]" : undefined}>
                      <TableCell className="px-4">
                        <Link href={href({ model: m.modelId === model ? "" : m.modelId })} className="flex flex-col hover:underline">
                          <span className="font-medium">{m.name}</span>
                          {m.modelId && m.modelId !== m.name && <code className="text-[11px] text-muted-foreground">{m.modelId}</code>}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-emerald-400">{num(m.likes)}</TableCell>
                      <TableCell className="text-right tabular-nums text-rose-400">{num(m.dislikes)}</TableCell>
                      <TableCell className="pr-4">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-rose-500/30">
                            <div className="h-full rounded-full bg-emerald-400" style={{ width: `${ratio}%` }} />
                          </div>
                          <span className="w-10 text-right text-xs tabular-nums">{percent(m.likes, total)}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>

      <AdminSection
        title={model ? `아쉬워요 사유 · ${modelName}` : "아쉬워요 사유"}
        action={
          model ? (
            <Link href={href({ model: "" })} className="text-sm text-primary hover:underline">
              모든 모델 보기
            </Link>
          ) : undefined
        }
      >
        {reasons.length === 0 ? (
          <EmptyState>아쉬워요 평가가 없어요.</EmptyState>
        ) : (
          <Panel className="flex flex-col gap-2.5">
            {reasons.map((r) => (
              <div key={r.reason || "none"} className="flex items-center gap-3 text-sm">
                <span className="w-40 shrink-0 truncate sm:w-56">{feedbackReasonLabel(r.reason)}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-rose-400/80" style={{ width: `${(r.count / totalDislikes) * 100}%` }} />
                </div>
                <span className="w-20 text-right text-xs tabular-nums text-muted-foreground">
                  {num(r.count)} · {percent(r.count, totalDislikes)}
                </span>
              </div>
            ))}
          </Panel>
        )}
      </AdminSection>

      <AdminSection title="최근 아쉬워요">
        {recent.items.length === 0 ? (
          <EmptyState>최근 아쉬워요가 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[860px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">답변 일부</TableHead>
                  <TableHead>사유</TableHead>
                  <TableHead>모델</TableHead>
                  <TableHead>캐릭터·사용자</TableHead>
                  <TableHead className="pr-4">일시</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.items.map((r) => (
                  <TableRow key={r.messageId} className="align-top">
                    <TableCell className="max-w-md whitespace-normal px-4 py-3">
                      <p className="line-clamp-3 text-xs text-muted-foreground">{r.excerpt}</p>
                    </TableCell>
                    <TableCell className="max-w-56 whitespace-normal py-3">
                      <Pill tone="danger">{feedbackReasonLabel(r.reason)}</Pill>
                      {r.detail && <p className="mt-1 text-xs text-muted-foreground">{r.detail}</p>}
                    </TableCell>
                    <TableCell className="py-3 text-sm">{r.modelName}</TableCell>
                    <TableCell className="py-3 text-sm">
                      <div className="flex flex-col">
                        <Link href={`/character/${r.characterId}`} target="_blank" className="hover:underline">
                          {r.characterName}
                        </Link>
                        <Link href={`/admin/users/${r.userId}`} className="text-xs text-muted-foreground hover:underline">
                          {r.userName}
                        </Link>
                      </div>
                    </TableCell>
                    <TableCell className="py-3 pr-4 text-xs text-muted-foreground">{formatDateTime(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
        <Pager page={page} hasNext={recent.hasNext} href={(p) => href({ page: p })} />
      </AdminSection>
    </>
  );
}
