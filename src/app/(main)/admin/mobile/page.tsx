import { AdminSubmit } from "@/components/admin/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { refresh } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { adminActions, aiBudgets } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import { isSuspended } from "@/lib/moderation-options";
import { controls, updateControl } from "@/lib/mobile/controls";
import { reviewDb } from "@/lib/store/review";
import { caps } from "@/lib/mobile/budget";
import { internalConfig } from "@/lib/mobile/environment";
import { campaign, deliveryCounts, previewCampaign, scheduleCampaign, sweepLocal } from "@/lib/mobile/campaign";
import { listWorks } from "@/lib/access";
import { kstDay } from "@/lib/points";

async function operator() {
  if (!process.env.MOBILE_CONFIG) notFound();
  await internalConfig();
  const current = await requireAdmin();
  if (isSuspended(current)) notFound();
  return current.id;
}
async function flags(platform: "ios" | "android", revision: number, form: FormData) {
  "use server";
  const actor = await operator();
  const ok = await updateControl(
    actor,
    {
      platform,
      revision,
      turns: form.has("turns"),
      store: form.has("store"),
      ads: form.has("ads"),
      minBuild: Number(form.get("min")),
      recommendedBuild: Number(form.get("recommend")),
    },
    String(form.get("reason") ?? ""),
  );
  redirect(ok ? "/admin/mobile" : "/admin/mobile?stale=1");
}
async function budget(pool: keyof typeof caps, month: string, form: FormData) {
  "use server";
  const actor = await operator();
  if (pool === "trial" && process.env.NODE_ENV === "production") notFound();
  const note = z.string().trim().min(1).max(150).parse(form.get("reason"));
  const stopped = form.has("stopped");
  const limit =
    pool === "trial"
      ? caps.trial
      : z.coerce
          .number()
          .int()
          .min(0)
          .max(caps.inspection / 1e6)
          .parse(form.get("won")) * 1e6;
  await db.transaction(async (tx) => {
    await tx.insert(aiBudgets).values({ pool, month, limit: caps[pool] }).onConflictDoNothing();
    const where = and(eq(aiBudgets.pool, pool), eq(aiBudgets.month, month));
    const [was] = await tx.select().from(aiBudgets).where(where).for("update");
    await tx.update(aiBudgets).set({ limit, stopped }).where(where);
    await tx.insert(adminActions).values({
      adminId: actor,
      targetId: pool,
      targetType: "mobile_budget",
      action: "budget",
      note: JSON.stringify({ was, limit, stopped, note }),
    });
  });
  refresh();
}
async function tick() {
  "use server";
  const actor = await operator();
  if (process.env.NODE_ENV === "production") notFound();
  const result = await sweepLocal();
  await db.insert(adminActions).values({
    adminId: actor,
    targetId: (await internalConfig()).realm,
    targetType: "mobile_campaign",
    action: "tick",
    note: JSON.stringify(result),
  });
  refresh();
}
async function queue(data: z.infer<typeof campaign>, proof: string) {
  "use server";
  const actor = await operator();
  const ok = await scheduleCampaign(actor, data, proof);
  if (ok && process.env.NODE_ENV !== "production") await sweepLocal();
  redirect(ok ? "/admin/mobile" : "/admin/mobile?stale=1");
}
type Params = Promise<Record<string, string | string[] | undefined>>;
export default function MobileAdmin({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<p>설정을 확인하고 있어요.</p>}>
      <Panel params={searchParams} />
    </Suspense>
  );
}
const field = "rounded-lg border px-3 py-2";
const button = "rounded-lg bg-primary px-4 py-2 text-primary-foreground";
const card = "grid gap-3 rounded-xl border p-4 text-sm";
async function Panel({ params }: { params: Params }) {
  await connection();
  await operator();
  const query = await params;
  const now = new Date();
  const month = kstDay(now).slice(0, 7) + "-01";
  const rows = await db.select().from(aiBudgets).where(eq(aiBudgets.month, month));
  // 심사용 프로젝트에서는 집계만 읽는다. 운영 관리자 식별자나 감사 기록을 시험 영역에 복사하지 않는다.
  const trial =
    process.env.NODE_ENV === "production"
      ? await reviewDb()
          .then(
            async (isolated) =>
              (
                await isolated
                  .select()
                  .from(aiBudgets)
                  .where(and(eq(aiBudgets.pool, "trial"), eq(aiBudgets.month, month)))
              )[0] ?? null,
          )
          .catch(() => undefined)
      : null;
  const items = await listWorks(db);
  const date = (v: unknown, def: number) =>
    typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) ? Date.parse(v + ":00+09:00") : def;
  const due = date(query.due, now.getTime()),
    expires = date(query.expires, now.getTime() + 86400000);
  const draft = campaign.safeParse({
    key: randomUUID(),
    kind: query.kind,
    night: query.night === "on",
    workId: query.kind === "recommend" ? query.work : undefined,
    due: new Date(due).toJSON(),
    expires: new Date(expires).toJSON(),
  });
  const preview = draft.success ? await previewCampaign(draft.data) : null;
  const labels: Record<string, string> = {
    event: "이벤트",
    recommend: "일반 작품 추천",
    feature: "새 기능",
    reply: "답변 완료",
    new: "신작",
    return: "복귀",
    cancelled: "제외",
    ready: "대기",
    reserved: "발송 선점",
    invalid: "토큰 만료",
    failed: "실패",
    uncertain: "전달 확인 필요",
    sent: "발송 접수",
  };
  return (
    <>
      <h1 className="text-2xl font-bold">앱 운영</h1>
      <p>
        {process.env.NODE_ENV === "production"
          ? "운영 설정 변경 내역을 기록해요."
          : "합성 자료로 시험해요. 알림은 시험함에만 기록해요."}
      </p>
      <nav className="flex gap-4 text-primary">
        <Link href="/admin/mobile/review">작품 검토</Link>
        <Link href="/admin/reports">신고 처리</Link>
        <Link href="/admin/mobile/orders">주문 대조</Link>
      </nav>
      {query.stale && <p role="alert">상태가 바뀌었거나 설치할 수 없는 버전이에요. 새로 확인해 주세요.</p>}
      <h2 className="font-bold">플랫폼별 기능과 업데이트</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {(await Promise.all([controls("ios"), controls("android")])).map((r) => (
          <form className={card} key={r.platform} action={flags.bind(null, r.platform, r.revision)}>
            <h3 className="font-bold">
              {r.platform === "ios" ? "iOS" : "Android"} · 설치 확인 빌드 {r.availableBuild}
            </h3>
            <label>
              필수 빌드{" "}
              <input
                type="number"
                className={field}
                min="1"
                max={r.availableBuild}
                defaultValue={r.minBuild}
                name="min"
              />
            </label>
            <label>
              권장 빌드{" "}
              <input type="number" className={field} min="1" defaultValue={r.recommendedBuild} name="recommend" />
            </label>
            <div className="flex gap-3">
              {(["turns", "store", "ads"] as const).map((k, i) => (
                <label key={k}>
                  <input name={k} type="checkbox" defaultChecked={r[k]} /> {["대화", "구매", "광고"][i]}
                </label>
              ))}
            </div>
            <input className={field} required name="reason" maxLength={150} placeholder="변경 사유" />
            <AdminSubmit className={button}>설정 저장</AdminSubmit>
          </form>
        ))}
      </div>
      <h2 className="font-bold">{month.slice(0, 7)} AI 비용</h2>
      {(["trial", "inspection"] as const).map((pool) => {
        const review = pool === "trial" && process.env.NODE_ENV === "production";
        if (review && trial === undefined)
          return <p key={pool}>심사 전용 AI 사용액을 확인할 수 없어요. 심사 계정과 연결을 확인해 주세요.</p>;
        const row = review ? trial : rows.find((r) => r.pool === pool);
        const limit = row?.limit ?? caps[pool];
        return (
          <form key={pool} action={budget.bind(null, pool, month)} className={card}>
            <strong>
              {pool === "trial" ? "시험 전체" : "운영 정밀 검사"} {row?.warned ? "· 80% 도달" : ""}
            </strong>
            <p>
              사용 {(row?.used ?? 0) / 1e6}원 · 미결 {(row?.reserved ?? 0) / 1e6}원 · 잔여{" "}
              {(limit - (row?.used ?? 0) - (row?.reserved ?? 0)) / 1e6}원
            </p>
            {review ? (
              <p>
                월 상한 30,000원 ·{" "}
                {row?.stopped || process.env.MOBILE_REVIEW_AI_ENABLED !== "true" ? "중단" : "사용 설정"} · 시험 전송은
                심사 전용 서버 설정에서 중지해요.
              </p>
            ) : (
              <>
                <label>
                  한도{" "}
                  <input
                    name="won"
                    className={field}
                    type="number"
                    min="0"
                    max={caps[pool] / 1e6}
                    readOnly={pool === "trial"}
                    defaultValue={limit / 1e6}
                  />
                  원
                </label>
                <label>
                  <input name="stopped" type="checkbox" defaultChecked={row?.stopped} /> 새 호출 중단
                </label>
                <input name="reason" required className={field} maxLength={150} placeholder="변경 사유" />
                <AdminSubmit className={button}>한도와 중단 상태 저장</AdminSubmit>
              </>
            )}
          </form>
        );
      })}
      <h2 className="font-bold">광고 알림</h2>
      <form method="get" className={card}>
        <select className={field} name="kind">
          {["event", "feature", "recommend"].map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
        <label>
          추천 작품{" "}
          <select className={field} name="work">
            {items.map((w) => (
              <option key={w.workId} value={w.workId}>
                {w.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          예약 시각 (한국 시간, 비우면 즉시) <input name="due" type="datetime-local" />
        </label>
        <label>
          마감 (비우면 24시간 후) <input name="expires" type="datetime-local" />
        </label>
        <label>
          <input type="checkbox" name="night" /> 야간 이벤트
        </label>
        <button className={button}>대상과 문구 미리보기</button>
      </form>
      {preview && draft.success ? (
        <form action={queue.bind(null, draft.data, preview.proof)} className={card}>
          <p>(광고) 아른 · {labels[draft.data.kind]} 소식이 있어요. 설정에서 무료 수신거부</p>
          <p>예상 {preview.eligible.length}명 · 전달 직전 차단과 시간 및 횟수 제한을 다시 확인해요.</p>
          <AdminSubmit className={button}>발송 예약</AdminSubmit>
        </form>
      ) : query.kind ? (
        <p>추천 작품과 시각을 확인해 주세요. 야간 지정은 이벤트만 가능해요.</p>
      ) : null}
      {(await deliveryCounts()).map((r) => (
        <p key={r.kind + r.state}>
          {labels[r.kind]} · {labels[r.state]} {r.count}건
        </p>
      ))}
      {process.env.NODE_ENV !== "production" && (
        <form action={tick}>
          <AdminSubmit className={button}>지금 대기 건 재검사</AdminSubmit>
        </form>
      )}
    </>
  );
}
