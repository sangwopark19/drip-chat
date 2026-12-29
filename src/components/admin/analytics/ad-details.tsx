"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { CREATIVES } from "@/lib/ads/creatives";
import { withCreativeCosts, type CreativeCost } from "@/lib/ads/metrics";
import type { SyncState } from "@/lib/ads/spend";
import { SOCIAL_STEP_NAMES, SOCIAL_STEPS } from "@/lib/analytics/social-steps";
import type { AdRow } from "@/lib/queries/ad-conversions";
import type { CreativeCounts } from "@/lib/queries/creative-funnel";
import { num } from "@/components/admin/format";
import { EmptyState } from "@/components/admin/ui";
import { AdCost } from "./ad-cost";
import { CostEditor, CreativeResults } from "./creative-report";
import { SpendSync } from "./spend-sync";

function useDetail<T>(section: "campaigns" | "creatives", from: string) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);
  async function load() {
    if (started.current) return;
    started.current = true;
    setFailed(false);
    try {
      const response = await fetch("/api/admin/analytics/ads?" + new URLSearchParams({ section, from }), { cache: "no-store" });
      if (!response.ok) throw Error("report");
      setData(await response.json());
    } catch {
      started.current = false;
      setFailed(true);
    }
  }
  const status = failed
    ? <p role="alert" className="text-sm">상세 정보를 불러오지 못했어요. <button type="button" onClick={load} className="underline">다시 시도</button></p>
    : <p role="status" className="text-sm text-muted-foreground">불러오는 중…</p>;
  return { data, load, status };
}

export function AdDetails({ from, costs, days, states }: {
  from: string; costs: CreativeCost[]; days: string[]; states: SyncState[];
}) {
  const creative = useDetail<CreativeCounts[]>("creatives", from);
  const campaigns = useDetail<AdRow[]>("campaigns", from);
  const rows = creative.data && withCreativeCosts(creative.data, costs);
  return <>
    <Fold title="소재별 성과" load={creative.load}>
      <p className="text-xs leading-5 text-muted-foreground">채성현 작품에 직접 연결된 방문 기준이에요. 인증 화면에만 출처가 남은 가입은 광고 연결 가입의 매체별 요약에 포함해요.</p>
      {rows ? <CreativeResults rows={rows} /> : creative.status}
    </Fold>
    <Fold title="캠페인과 첫 화면" load={campaigns.load}>
      {campaigns.data ? <Campaigns rows={campaigns.data} /> : campaigns.status}
    </Fold>
    <Fold title="광고비 수집·수정" load={creative.load}>
      <SpendSync states={states} />
      {rows ? <CostEditor rows={rows} days={days} /> : creative.status}
    </Fold>
  </>;
}

function Fold({ title, children, load }: { title: string; children: ReactNode; load: () => void }) {
  return <details onToggle={event => { if (event.currentTarget.open) load(); }} className="group/fold min-w-0 rounded-xl border bg-card">
    <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold">
      {title}<ChevronDown className="size-4 group-open/fold:rotate-180" />
    </summary>
    <div className="grid min-w-0 grid-cols-1 gap-3 border-t px-2 py-4 sm:px-4">{children}</div>
  </details>;
}

function Campaigns({ rows }: { rows: AdRow[] }) {
  return (
    <>
      <p className="text-xs text-muted-foreground">모든 유료 소셜 광고 · 방문 브라우저가 많은 순으로 최대 50개</p>
      {!rows.length && <EmptyState>이 기간에 방문 분석과 연결된 유료 소셜 광고 방문이 없어요.</EmptyState>}
      {rows.map((row) => (
        <Result key={JSON.stringify([row.source, row.campaign, row.creative, row.placement, row.landing, row.tiktokOnly])} row={row} />
      ))}
      <section className="space-y-2 text-xs leading-relaxed text-muted-foreground">
        <h2 className="text-sm font-semibold text-foreground">집계 기준</h2>
        <p>유입 주소에 utm_medium=paid_social과 매체·캠페인 값이 있고 방문 분석을 켠 브라우저만 포함해요. 로그인한 관리자는 제외해요. 틱톡과 제휴 앱은 직전 사이트로 구분한 추정치예요. 한 브라우저가 여러 항목에 들어갈 수 있어요.</p>
        <p>각 가입과 충전은 같은 계정에 연결된 직전 24시간의 마지막 광고 방문 한 곳에만 반영해요. 이 표의 첫 대화는 가입 24시간 안에 체험 대화를 옮겼거나 직접 메시지를 보낸 신규 회원이에요. 이관 후 새 답변은 독자 전환에서 확인하세요. 비율은 가입 후 24시간이 지난 회원만으로 계산해요. 기존 회원의 충전도 포함하며 자동 충전, 이용권, 시험 결제와 환불액은 제외해요.</p>
        <p>틱톡 단독 링크는 수정된 주소의 표식으로 구분해요. 실제 지면과 비용은 광고 관리자에서 확인하세요. 웹 이동과 카카오톡 호출은 브라우저별로 한 번만 세요. 신규 가입은 회원 생성 기록으로, 기존 회원의 세션 발급은 서버 콜백 로그에서 확인해요.</p>
        <p>브라우저를 바꿔도 체험 이관으로 확인된 가입과 충전은 원래 광고 방문에 연결해요. ‘브라우저 전환 링크’에서는 인증 경로별 행동을 볼 수 있어요. 연결된 광고 방문이 없으면 인증 화면에서 확인된 가입과 충전을 이 표에 표시해요. 등록된 쇼츠와 메타 소재의 인증 경로 가입은 매체별 요약에도 포함해요.</p>
      </section>
    </>
  );
}

function Result({ row: r }: { row: AdRow }) {
  const source = r.source === "tiktok" ? `틱톡 광고 · ${r.placement}` : r.source === "x" ? (r.placement ? `X 광고 · ${r.placement}` : "X 광고") : r.source;
  const landing = r.creative && r.landing.startsWith("/character/") ? "채성현" : r.landing === "/" ? "홈" : r.landing === "/events/christmas-gift" ? "크리스마스 선물" : r.landing;
  const metrics = [
    ["방문 브라우저", num(r.browsers), `세션 ${num(r.sessions)}개`],
    ["다른 화면 이동", num(r.continued), `방문 대비 ${(100 * r.continued / r.browsers).toFixed(1)}%`],
    ["신규 가입", `${num(r.signups)}명`, `방문 대비 ${(100 * r.signups / r.browsers).toFixed(2)}%`],
    ["첫 대화", `${num(r.chatted)}명`, r.matureSignups ? `24시간 경과 ${r.matureChats}/${r.matureSignups}명 · ${(100 * r.matureChats / r.matureSignups).toFixed(1)}%` : r.signups ? "가입 후 24시간 관찰 중" : "가입 집계 전"],
    ["유료 충전", `${num(r.payers)}명`, `쿠폰 사용 ${num(r.couponPayers)}명`],
    ["충전액", `${num(r.amount)}원`, "환불 반영"],
  ];
  const actions = [
    ["광고 홈 자동 이동 시도", r.recovered], ["홈 작품 카드 노출", r.cardView], ["작품 상세", r.detail], ["홈 대화 버튼", r.chatClick], ["행사 쿠폰 선택", r.giftClick],
    ["로그인 경로 (가입 동의 포함)", r.login], ["로그인 폼 표시", r.loginForm], ["가입 화면", r.signupPage], ["이메일 가입 제출", r.emailAttempt],
    ["Google 시작", r.googleStart], ["카카오 시작", r.kakaoStart], ["간편 가입 동의 화면", r.consentPage],
    ["인증 오류 표시", r.authError], ["Google 브라우저 안내", r.browserGuide], ["Google Chrome 열기 시도", r.chromeOpen], ["외부용 주소 복사", r.copied],
  ] as const;
  return (
    <article className="min-w-0 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
      <h3 className="text-base font-semibold [overflow-wrap:anywhere]">{r.creative && <span className="mr-2 text-primary">{CREATIVES[r.creative].label}</span>}{r.creative ? r.placement : source} <span className="text-muted-foreground">→</span> {landing}</h3>
      <p className="mt-0.5 break-all text-xs text-muted-foreground">{r.campaign}{r.tiktokOnly && <strong className="ml-2 text-primary">틱톡 단독 링크</strong>}</p>
      <dl className="my-5 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
        {metrics.map(([label, value, detail]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="my-1 break-all text-lg font-semibold tabular-nums">{value}</dd>
            <dd className="text-xs text-muted-foreground">{detail}</dd>
          </div>
        ))}
      </dl>
      <details className="border-t border-border/60 pt-3">
        <summary className="cursor-pointer text-sm font-medium">가입 전 행동과 경로별 비용 계산</summary>
        <p className="my-3 text-xs text-muted-foreground">이 캠페인에서 각 행동을 한 브라우저 수예요. 여러 행동을 하면 각각 세요.</p>
        <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {actions.map(([label, count]) => (
            <div key={label} className="flex justify-between gap-2"><dt>{label}</dt><dd className="font-medium tabular-nums">{num(count)}</dd></div>
          ))}
        </dl>
        <h4 className="mt-4 text-sm font-semibold">간편 인증 단계</h4>
        <dl className="mt-2 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {SOCIAL_STEP_NAMES.map(name => (
            <div key={name} className="flex justify-between gap-2"><dt>{SOCIAL_STEPS[name]}</dt><dd className="font-medium tabular-nums">{num(r.steps[name] ?? 0)}</dd></div>
          ))}
        </dl>
        <AdCost signups={r.signups} chats={r.chatted} payers={r.payers} />
      </details>
    </article>
  );
}
