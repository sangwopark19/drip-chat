import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AnalyticsTabs, DailyColumns, deviceLabel, duration, krRegionLabel, PERIOD_LABEL, ShareTable } from "@/components/admin/analytics/parts";
import { SOCIAL_STEPS } from "@/lib/analytics/social-steps";
import { num, percent } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, FilterChips, StatCard, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pick } from "@/lib/queries/admin";
import { ANALYTICS_PERIODS, analyticsOverview, type AnalyticsPeriod } from "@/lib/queries/analytics";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "방문 분석" };

/** 이름 있는 이벤트 → 화면에 보이는 이름 (lib/analytics/track.ts, data-track) */
const EVENT_LABEL: Record<string, string> = {
  ...SOCIAL_STEPS,
  reader_interaction: "첫 화면 조작",
  guest_choices_visible: "체험 추천 답장 표시",
  guest_opening_visible: "체험 첫 대사 전체 표시",
  guest_input_visible: "체험 입력창 표시",
  guest_disclosure_accept: "체험 전송 동의",
  guest_first_send: "체험 첫 전송",
  guest_first_reply: "체험 첫 답변 수신",
  guest_reply_visible: "체험 답변 표시",
  guest_signup_prompt: "체험 5회 수신",
  guest_prompt_visible: "체험 가입 안내 표시",
  guest_submit_error: "체험 전송 실패",
  guest_adult_gate: "체험 성인 인증 안내",
  guest_early_entry: "체험 중 가입·로그인 선택",
  guest_auth_entry: "체험 종료 후 가입·로그인 선택",
  guest_join_start: "인증 후 체험 이관 요청",
  guest_join_error: "이관 안내·오류",
  guest_join_auto: "체험 자동 복귀",
  guest_join_pass: "다른 브라우저에서 자동 복귀",
  guest_code_copy: "이어가기 번호 복사",
  guest_join_code: "이어가기 번호로 복귀",
  reader_first_text: "회원 답변 첫 본문 표시",
  reader_answer_visible: "회원 답변 완료 표시",
  room_low: "대화방 낮은 잔액",
  room_insufficient: "대화 중 잔액 부족",
  room_offer_visible: "대화방 충전 제안 표시",
  room_offer_later: "충전 제안 나중에 선택",
  room_defer_reason: "충전 보류 이유 응답",
  room_product_select: "대화방 충전 상품 선택",
  room_coupon_visible: "대화방 쿠폰 표시",
  room_coupon_verify: "대화방 쿠폰 인증 이동 선택",
  room_coupon_attempt: "대화방 쿠폰 받기 시도",
  room_coupon_registered: "대화방 쿠폰 받음",
  room_coupon_error: "대화방 쿠폰 받기 오류",
  store_coupon_visible: "상점 쿠폰 표시",
  store_coupon_verify: "상점 쿠폰 인증 이동 선택",
  store_coupon_attempt: "상점 쿠폰 받기 시도",
  store_coupon_registered: "상점 쿠폰 받음",
  store_coupon_error: "상점 쿠폰 받기 오류",
  store_product_select: "상점 단건 충전 선택",
  store_checkout_close: "상점 결제 확인창 닫음",
  room_checkout_close: "대화방 결제 확인창 닫음",
  store_checkout_consent: "상점 단건 충전 동의",
  room_checkout_consent: "대화방 결제 동의",
  pay_method_select: "결제수단 선택",
  pay_window_open: "결제창 열기",
  pay_result: "결제 결과",
  room_checkout_return: "결제 후 대화방 복귀",
  room_attendance: "대화방 출석 완료",
  room_free_visible: "잔액 부족 때 무료로 이어갈 방법 표시",
  room_free_select: "잔액 부족 때 무료 답변으로 전환",
  scene_choice: "공유 장면 선택",
  scene_shared: "공개 장면 공유",
  sign_up: "이메일 가입 완료",
  login: "이메일 로그인",
  google_start: "Google 로그인·가입 시작",
  ad_home_recovery: "행사에서 광고 홈으로 자동 이동 시도",
  ad_home_view: "광고 홈 작품 카드 노출",
  ad_home_chat: "광고 홈에서 대화 시작 선택",
  ad_home_browse: "광고 홈에서 다른 작품 탐색",
  ad_home_offer: "광고 홈에서 행사 보기",
  ad_gift_coupon: "행사에서 쿠폰 선택",
  ad_gift_exhibit: "행사에서 기획전 선택",
  coupon_verify: "쿠폰 이메일 인증 요청",
  coupon_redeemed: "쿠폰 받음(자동·버튼·코드)",
  coupon_receive_error: "쿠폰 자동 받기 오류",
  auth_email_attempt: "이메일 가입 시도",
  auth_email_error: "이메일 가입 오류",
  auth_login_form: "로그인 폼 표시",
  auth_google_start: "Google 인증 시작",
  auth_kakao_start: "카카오 인증 시작",
  auth_social_error: "간편 인증 오류",
  auth_social_consent: "간편 가입 동의 화면",
  auth_browser_guide: "Google 브라우저 안내 선택",
  auth_chrome_open: "Chrome 열기 시도",
  auth_browser_copy: "외부 브라우저용 주소 복사",
  webapp_open: "홈 화면 아이콘으로 열기",
  webapp_tip_view: "홈 화면 추가 안내 표시",
  webapp_install_tap: "홈 화면 추가 버튼 누름",
  webapp_installed: "홈 화면에 추가 완료 (Android)",
};

export default function AdminAnalyticsPage(props: PageProps<"/admin/analytics">) {
  return (
    <>
      <AdminHeader
        title="방문 분석"
        description="방문자가 어디서 와서 어떤 화면을 보고 무엇을 눌렀는지 우리 서버에 직접 모아 보여 줘요. 한국 시간, 오늘 포함 기준이에요."
      />
      <AnalyticsTabs active="/admin/analytics" />
      <Suspense fallback={<AdminSkeleton rows={4} />}>
        <Overview searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Overview({ searchParams }: { searchParams: PageProps<"/admin/analytics">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const period = pick(sp.period, ANALYTICS_PERIODS, "7");
  return (
    <>
      <FilterChips
        items={ANALYTICS_PERIODS.map((p) => ({ label: PERIOD_LABEL[p], href: adminHref("/admin/analytics", { period: p === "7" ? null : p }), active: p === period }))}
      />

      <Suspense key={period} fallback={<AdminSkeleton rows={4} />}><Results period={period} /></Suspense>
    </>
  );
}

async function Results({ period }: { period: AnalyticsPeriod }) {
  const d = await analyticsOverview(period);
  const t = d.totals;
  const f = d.funnel;

  const funnel = [
    { label: "방문자", value: f.visitors, note: "방문자를 구분한 방문(방문 분석을 끄지 않은 브라우저)" },
    { label: "가입", value: f.signups, note: "이 기간에 가입하고 방문 기록과 이어진 회원" },
    { label: "첫 대화", value: f.chatted, note: "사용자 메시지가 저장된 회원 · 체험 이관 포함" },
    { label: "결제", value: f.paid, note: "그중 결제를 완료한 회원(모의·테스트 결제 제외)" },
  ];

  return (
    <>
      <AdminSection title="요약" description={`${d.from} ~ ${d.today}`}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          <StatCard label="지금 접속 (5분)" value={num(t.active)} sub="최근 5분 안에 기록이 있는 세션" />
          <StatCard label="페이지 조회" value={num(t.pageviews)} sub={`방문자 구분 ${percent(t.consentPageviews, t.pageviews)}`} />
          <StatCard label="방문자 (구분)" value={num(t.visitors)} sub={`두 번 이상 온 ${num(t.returning)}명 · 회원 ${num(t.members)}명`} href="/admin/analytics/visitors" />
          <StatCard label="세션" value={num(t.sessions)} sub={`방문자 구분 ${num(t.consentSessions)}개`} />
          <StatCard label="이탈률 (구분 세션)" value={percent(t.bounces, t.consentSessions)} sub="한 페이지만 보고 나간 세션" />
          <StatCard label="페이지당 체류 시간" value={duration(t.medianMs)} sub={`중앙값 · 평균 ${duration(t.avgMs)}`} />
          <StatCard label="평균 스크롤 깊이" value={t.avgScroll == null ? "-" : `${Math.round(t.avgScroll)}%`} sub="페이지에서 가장 깊이 내려간 위치" />
          <StatCard label="클릭 (구분)" value={num(t.clicks)} href={adminHref("/admin/analytics/heatmap", { period })} sub="히트맵에서 위치 보기" />
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          2026년 12월 11일부터 방문 분석은 기본으로 켜져 있어 방문자를 구분하고 클릭·이벤트·로그인 연결을 남겨요(그 전에는 쿠키 배너에서
          &lsquo;모두 허용&rsquo;을 고른 방문만). 설정이나 쿠키 정책 페이지에서 끈 브라우저는 아무것도 저장하지 않고 페이지 조회·체류 시간·기기·유입만
          세요(탭마다 세션 1개). 등록한 회사 IP, 관리자와 내부 계정에 연결된 브라우저, 봇으로 의심되는 접속은 제외해요.
        </p>
      </AdminSection>

      <AdminSection title="일별 추이">
        <div className="grid gap-3 lg:grid-cols-2">
          <DailyColumns title="페이지 조회" unit="회" data={d.daily.map((x) => ({ day: x.day, value: x.pageviews }))} />
          <DailyColumns title="방문자 (구분)" unit="명" data={d.daily.map((x) => ({ day: x.day, value: x.visitors }))} />
        </div>
      </AdminSection>

      <AdminSection title="전환 퍼널" description="구분한 방문자가 가입·대화·결제까지 얼마나 이어졌는지예요.">
        <div className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-card p-4">
          {funnel.map((step, i) => (
            <div key={step.label} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 sm:grid-cols-[6rem_1fr_9rem]">
              <span className="text-sm font-medium">{step.label}</span>
              <div className="h-6 overflow-hidden rounded-r-[4px] bg-muted/40">
                <div
                  className="h-full rounded-r-[4px] bg-primary/85"
                  style={{ width: `${funnel[0].value ? (step.value / funnel[0].value) * 100 : 0}%`, minWidth: step.value ? 2 : 0 }}
                  title={step.note}
                />
              </div>
              <span className="text-right text-sm tabular-nums">
                {num(step.value)}
                <span className="ml-1.5 text-xs text-muted-foreground">{i === 0 ? "" : `이전 단계의 ${percent(step.value, funnel[i - 1].value)}`}</span>
              </span>
            </div>
          ))}
          <p className="pt-1 text-xs leading-relaxed text-muted-foreground">
            {funnel.map((s) => `${s.label}: ${s.note}`).join(" · ")}. 이 기간 전체 가입은 {num(f.allSignups)}명이고, 그중 {num(f.signups)}명(
            {percent(f.signups, f.allSignups)})이 방문 기록과 이어졌어요(방문 분석을 껐거나 가입 뒤 로그인 상태로 다시 방문하지 않으면 이어지지 않아요).
          </p>
        </div>
      </AdminSection>

      <AdminSection title="유입 경로">
        <div className="grid gap-5 xl:grid-cols-2">
          <ShareTable
            title="참조 사이트"
            columns={{ value: "세션", extra: ["방문자"] }}
            rows={d.referrers.map((r) => ({ key: r.host || "-", label: r.host || "직접 방문·알 수 없음", value: r.sessions, extra: [num(r.visitors)] }))}
          />
          <ShareTable
            title="첫 페이지(랜딩)"
            columns={{ value: "세션", extra: ["이탈률"] }}
            rows={d.landings.map((r) => ({
              key: r.path,
              label: <code className="text-xs">{r.path}</code>,
              value: r.sessions,
              extra: [percent(r.bounces, r.consentSessions)],
            }))}
          />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">캠페인 (UTM)</h3>
          {d.campaigns.length === 0 ? (
            <EmptyState>
              UTM이 붙은 방문이 없어요. 홍보 링크에 ?utm_source=x&amp;utm_medium=social&amp;utm_campaign=beta 처럼 붙이면 여기서 나눠 볼 수 있어요.
            </EmptyState>
          ) : (
            <TableFrame>
              <Table className="min-w-[640px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-4">source</TableHead>
                    <TableHead>medium</TableHead>
                    <TableHead>campaign</TableHead>
                    <TableHead className="text-right">세션</TableHead>
                    <TableHead className="text-right">방문자</TableHead>
                    <TableHead className="pr-4 text-right">이 기간 가입</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.campaigns.map((c) => (
                    <TableRow key={`${c.source}|${c.medium}|${c.campaign}`}>
                      <TableCell className="px-4">{c.source || "-"}</TableCell>
                      <TableCell>{c.medium || "-"}</TableCell>
                      <TableCell>{c.campaign || "-"}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(c.sessions)}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(c.visitors)}</TableCell>
                      <TableCell className="pr-4 text-right tabular-nums">{num(c.signups)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          )}
        </div>
      </AdminSection>

      <AdminSection title="많이 본 페이지">
        {d.topPages.length === 0 ? (
          <EmptyState>이 기간에 페이지 조회가 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[640px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">경로</TableHead>
                  <TableHead className="text-right">조회</TableHead>
                  <TableHead className="text-right">세션</TableHead>
                  <TableHead className="text-right">평균 체류</TableHead>
                  <TableHead className="text-right">평균 스크롤</TableHead>
                  <TableHead className="pr-4 text-right">히트맵</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.topPages.map((p) => (
                  <TableRow key={p.path}>
                    <TableCell className="max-w-80 truncate px-4">
                      <code className="text-xs">{p.path}</code>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{num(p.views)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(p.sessions)}</TableCell>
                    <TableCell className="text-right tabular-nums">{duration(p.avgMs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.avgScroll == null ? "-" : `${Math.round(p.avgScroll)}%`}</TableCell>
                    <TableCell className="pr-4 text-right">
                      <Link href={adminHref("/admin/analytics/heatmap", { period, path: p.path })} className="text-xs text-primary hover:underline">
                        보기
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>

      <AdminSection title="기기·환경·지역" description="기기 비율은 방문자별 마지막 기기 기준이고 나머지는 세션 기준이에요. 지역은 접속 IP로 추정해요.">
        <div className="grid gap-5 xl:grid-cols-2">
          <ShareTable
            title="기기별 순방문자"
            precision={2}
            columns={{ value: "방문자", extra: ["세션"] }}
            rows={d.devices.map((r) => ({ key: r.label, label: deviceLabel(r.label), value: r.visitors, extra: [num(r.sessions)] }))}
          />
          <ShareTable
            title="브라우저"
            columns={{ value: "세션", extra: ["방문자"] }}
            rows={d.browsers.map((r) => ({ key: r.label || "-", label: r.label || "알 수 없음", value: r.sessions, extra: [num(r.visitors)] }))}
          />
          <ShareTable
            title="운영체제"
            columns={{ value: "세션", extra: ["방문자"] }}
            rows={d.systems.map((r) => ({ key: r.label || "-", label: r.label || "알 수 없음", value: r.sessions, extra: [num(r.visitors)] }))}
          />
          <ShareTable
            title="지역"
            columns={{ value: "세션", extra: ["방문자"] }}
            rows={d.regions.map((r) => ({ key: r.label || "-", label: r.label ? krRegionLabel(r.label) : "알 수 없음(로컬)", value: r.sessions, extra: [num(r.visitors)] }))}
          />
        </div>
      </AdminSection>

      <AdminSection title="이벤트" description="가입·로그인 등 이름을 붙여 남긴 행동이에요(방문자를 구분한 방문만). 버튼에 data-track=&quot;이름&quot;을 붙이면 여기에 더해져요.">
        <ShareTable
          title="이름 있는 이벤트"
          columns={{ value: "횟수", extra: ["세션"] }}
          empty="이 기간에 남은 이벤트가 없어요."
          rows={d.events.map((e) => ({
            key: e.name,
            label: (
              <span className="flex flex-col">
                <span>{EVENT_LABEL[e.name] ?? e.name}</span>
                {EVENT_LABEL[e.name] && <code className="text-[11px] text-muted-foreground">{e.name}</code>}
              </span>
            ),
            value: e.count,
            extra: [num(e.sessions)],
          }))}
        />
      </AdminSection>
    </>
  );
}
