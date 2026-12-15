import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, LogOut, ShieldCheck } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { formatDateTime, formatDay, num } from "@/components/admin/format";
import { SuspendButton } from "@/components/admin/suspend-button";
import { AdminSection, AdminSkeleton, EmptyState, Panel, Pill, TableFrame } from "@/components/admin/ui";
import {
  AdultRevokeButton,
  ClubTierSelect,
  FieldRow,
  FoundingSelect,
  GradeSelect,
  PointAdjustForm,
  RoleSelect,
  StarAdjustForm,
} from "@/components/admin/user-admin-controls";
import { GradeBadge } from "@/components/badges/user-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { extendUserPaidCrowns, revokeUserSessions, suspendUser, unsuspendUser } from "@/lib/actions/admin-users";
import { REPORT_STATUS_LABEL } from "@/lib/actions/admin-options";
import { FOUNDING_NAME, POINT_NAME, STAR_NAME } from "@/lib/config";
import { CREATOR_GRADES, gradeInfo } from "@/lib/creator";
import { CLOSED_BETA_COHORT } from "@/lib/creator-rates";
import { adultVerificationExpiresAt, creatorAccess, isAdultVerificationValid } from "@/lib/identity/policy";
import { isSuspended, REPORT_TARGET_LABEL, reportReasonLabel, type ReportTarget } from "@/lib/moderation";
import { listPaidLots } from "@/lib/paid-crowns";
import { adminUserDetail } from "@/lib/queries/admin";
import { realPaymentsOpen } from "@/lib/payments";
import { analyticsUserSummary } from "@/lib/queries/analytics";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "사용자 상세" };

const POINT_TX_LABEL: Record<string, string> = {
  signup: "가입 보너스",
  checkin: "출석",
  charge: "충전",
  chat: "대화",
  length: "답변 길이",
  refund: "환불",
  order_refund: "결제 환불 회수",
  order_refund_release: "환불 보류 해제",
  admin: "운영자 조정",
  generate: "자동 생성",
  roulette: "룰렛",
  coupon: "쿠폰",
  referral: "추천인",
  donation: "후원",
  exchange: "플로린 교환",
  expire: "만료",
  image: "이미지 생성",
  tts: "음성 듣기",
  pass: "패스",
  event: "이벤트",
};

const STAR_TX_LABEL: Record<string, string> = {
  chat: "대화 수익",
  donation: "후원",
  exchange: "교환",
  payout: "정산 신청",
  refund: "환급",
  admin: "운영자 조정",
};

export default function AdminUserDetailPage(props: PageProps<"/admin/users/[id]">) {
  return (
    <>
      <Link href="/admin/users" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> 사용자 목록
      </Link>
      <Suspense fallback={<AdminSkeleton rows={3} />}>
        <UserDetail params={props.params} />
      </Suspense>
    </>
  );
}

async function UserDetail({ params }: { params: PageProps<"/admin/users/[id]">["params"] }) {
  const admin = await requireAdmin();
  const { id } = await params;
  const detail = await adminUserDetail(decodeURIComponent(id));
  if (!detail) notFound();
  const { user: u, wallet, stats } = detail;
  const visits = await analyticsUserSummary(u.id);
  const paidLots = await listPaidLots(u.id, { includeLapsed: true });
  const suspended = isSuspended(u);
  const adultValid = isAdultVerificationValid(u.adultVerifiedAt);
  const access = creatorAccess(u);
  const isSelf = u.id === admin.id;

  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar className="size-14">
          {u.image && <AvatarImage src={u.image} alt="" />}
          <AvatarFallback>{u.name.slice(0, 1)}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h1 className="text-xl font-bold">{u.name}</h1>
            {u.role === "admin" && <Pill tone="primary">관리자</Pill>}
            {suspended ? <Pill tone="danger">이용 정지</Pill> : <Pill tone="success">정상</Pill>}
            {adultValid && <Pill tone="info">성인 인증</Pill>}
            <GradeBadge grade={{ id: u.creatorGrade, label: gradeInfo(u.creatorGrade).label }} />
          </div>
          <p className="truncate text-sm text-muted-foreground">
            {u.email} {u.emailVerified ? "· 이메일 인증됨" : "· 이메일 미인증"}
          </p>
          <p className="text-xs text-muted-foreground">
            가입 {formatDateTime(u.createdAt)} · <code className="rounded bg-muted px-1">{u.id}</code>
          </p>
        </div>
        <Link href={`/creator/${u.id}`} className="text-sm text-primary hover:underline">
          제작자 페이지
        </Link>
      </div>

      {suspended && (
        <div className="flex flex-col gap-1 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm">
          <p className="font-semibold text-rose-300">{formatDateTime(u.suspendedUntil)}까지 이용 정지</p>
          <p className="text-rose-100/80">사유: {u.suspendReason || "-"}</p>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">{POINT_NAME} 지갑</h2>
            <p className="text-2xl font-bold tabular-nums">{num(u.points)}</p>
            <p className="text-xs text-muted-foreground">
              유료 {num(wallet.paid)} · 보너스 {num(wallet.bonus)}
              {wallet.dev > 0 && ` · 개발용 ${num(wallet.dev)}`}
              {wallet.expiringSoon > 0 && ` · 7일 안에 만료 ${num(wallet.expiringSoon)}`}
              {wallet.nextExpiry && ` · 다음 만료 ${formatDay(wallet.nextExpiry)}`}
            </p>
          </div>
          <PointAdjustForm userId={u.id} paidGrantOpen={realPaymentsOpen()} />
        </Panel>

        <Panel className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">{STAR_NAME}</h2>
            <p className="text-2xl font-bold tabular-nums">{num(u.stars)}</p>
            <p className="text-xs text-muted-foreground">제작자 수익 잔액이에요.</p>
          </div>
          <StarAdjustForm userId={u.id} />
        </Panel>

        <Panel>
          <h2 className="mb-1 text-base font-semibold">계정 관리</h2>
          <div className="flex flex-col divide-y divide-border/60">
            <FieldRow label="역할" hint={isSelf ? "본인 계정의 역할은 바꿀 수 없어요" : undefined}>
              <RoleSelect userId={u.id} role={u.role} isSelf={isSelf} />
            </FieldRow>
            <FieldRow
              label="성인 인증"
              hint={
                adultValid && u.adultVerifiedAt
                  ? `휴대폰 본인확인 ${formatDateTime(u.adultVerifiedAt)} · ${formatDateTime(adultVerificationExpiresAt(u.adultVerifiedAt))}까지`
                  : u.adultVerifiedAt
                    ? `만료됨 (${formatDateTime(adultVerificationExpiresAt(u.adultVerifiedAt))})`
                    : detail.identityRequest
                      ? `최근 본인확인 요청: ${formatDateTime(detail.identityRequest.createdAt)} · ${detail.identityRequest.status}`
                      : "성인 인증 내역 없음"
              }
            >
              <AdultRevokeButton userId={u.id} verified={adultValid} />
            </FieldRow>
            <FieldRow
              label="제작자 본인인증"
              hint={access.identityVerified ? "휴대폰 본인확인 완료" : access.canCreateCharacter ? "기존 제작자 · 제작 가능, 현금 정산 보류" : "첫 작품 제작 전 인증 필요"}
            >
              <Pill tone={access.identityVerified ? "success" : "default"}>{access.identityVerified ? "인증 완료" : "미인증"}</Pill>
            </FieldRow>
            <FieldRow label="제작자 등급" hint="오리지널 등급은 자동 갱신으로 바뀌지 않아요">
              <GradeSelect userId={u.id} grade={u.creatorGrade} grades={CREATOR_GRADES.map((g) => ({ id: g.id, label: g.label }))} />
            </FieldRow>
            <FieldRow label="아른 클럽" hint={u.clubGrace ? "유예 중 (다음 심사에서 못 미치면 한 단계 내려가요)" : "최근 90일 실결제 기준 · 대공은 초청"}>
              <ClubTierSelect userId={u.id} tier={u.clubTier} />
            </FieldRow>
            <FieldRow
              label={FOUNDING_NAME}
              hint={
                u.foundingCohort === CLOSED_BETA_COHORT && u.foundingStatus !== "revoked" && u.foundingStatus !== ""
                  ? "클로즈베타 기수 · 유지 조건 없이 배분율 +3%p"
                  : u.foundingStatus === "active" || u.foundingStatus === "resting"
                    ? `활동 조건 미충족 ${u.foundingMissMonths}개월째`
                    : "일반·아른 온리 작품 배분율 +3%p"
              }
            >
              <FoundingSelect userId={u.id} status={u.foundingStatus} cohort={u.foundingCohort} />
            </FieldRow>
            <FieldRow label="이용 정지" hint={suspended ? `${formatDateTime(u.suspendedUntil)}까지` : "정지하면 모든 기기에서 로그아웃되고, 사유는 회원에게 메일로 전달돼요"}>
              {suspended ? (
                <ActionButton
                  action={unsuspendUser.bind(null, u.id)}
                  confirm={{ title: "이용 정지를 해제할까요?", description: "해제하면 사용자에게 알림이 가요.", confirmLabel: "해제" }}
                  success="이용 정지를 해제했어요"
                >
                  <ShieldCheck /> 정지 해제
                </ActionButton>
              ) : (
                !isSelf && u.role !== "admin" && <SuspendButton action={suspendUser.bind(null, u.id)} />
              )}
            </FieldRow>
            <FieldRow label="로그인 세션" hint={`사용 중인 세션 ${detail.activeSessions}개`}>
              <ActionButton
                action={revokeUserSessions.bind(null, u.id)}
                confirm={{ title: "모든 기기에서 로그아웃시킬까요?", confirmLabel: "로그아웃" }}
                success="모든 세션을 끊었어요"
                disabled={detail.activeSessions === 0}
              >
                <LogOut /> 모두 로그아웃
              </ActionButton>
            </FieldRow>
          </div>
        </Panel>

        <Panel>
          <h2 className="mb-3 text-base font-semibold">활동 요약</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
            <Stat label="캐릭터" value={num(detail.characterCount)} />
            <Stat label="공개 캐릭터" value={num(stats.characters)} />
            <Stat label="누적 대화" value={num(stats.chats)} />
            <Stat label="유료 대화 (등급 기준)" value={num(stats.paidChats)} />
            <Stat label="받은 좋아요" value={num(stats.likes)} />
            <Stat label="팔로워" value={num(stats.followers)} />
            <Stat label="결제" value={`${num(detail.paidOrders.count)}건 · ${num(detail.paidOrders.amount)}원`} />
          </dl>
          <div className="mt-4 flex flex-wrap gap-3 text-sm">
            <Link href={`/admin/characters?q=${encodeURIComponent(u.email)}`} className="text-primary hover:underline">
              이 사용자의 캐릭터
            </Link>
            <Link href={`/admin/orders?q=${encodeURIComponent(u.email)}`} className="text-primary hover:underline">
              결제 주문
            </Link>
            <Link href={`/admin/analytics/visitors?user=${encodeURIComponent(u.id)}`} className="text-primary hover:underline">
              방문 기록
              <span className="ml-1 text-xs text-muted-foreground">
                {visits.sessions ? `세션 ${num(visits.sessions)} · 마지막 ${formatDateTime(visits.lastSeen)}` : "없음(쿠키 미동의 또는 로그인 방문 없음)"}
              </span>
            </Link>
          </div>
        </Panel>
      </div>

      {paidLots.length > 0 && (
        <AdminSection
          title={`유료 ${POINT_NAME} 유효기간`}
          description="충전한 날부터 1년(약관 시행일 전 충전분은 2027.12.07까지), 요청하면 1년씩 충전한 날부터 5년까지 늘려요. 유효기간이 지난 만료분은 환불 신청 기한까지 주문 화면에서 90%로 환불하거나, 되살려 다시 쓰게 할 수 있어요."
        >
          <TableFrame>
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">충전</TableHead>
                  <TableHead className="text-right">남은 수량</TableHead>
                  <TableHead className="text-right">만료분</TableHead>
                  <TableHead>유효기간</TableHead>
                  <TableHead>환불 신청 기한</TableHead>
                  <TableHead>주문</TableHead>
                  <TableHead className="pr-4 text-right">조치</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paidLots.map((lot) => (
                  <TableRow key={lot.id}>
                    <TableCell className="px-4 tabular-nums">
                      {formatDay(lot.chargedAt)} · {num(lot.amount)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{num(lot.remaining)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(lot.expired)}</TableCell>
                    <TableCell className="tabular-nums">
                      {formatDay(lot.expiresAt)}{" "}
                      {lot.state === "live" ? (
                        lot.inNoticeWindow && <Pill tone="warn">30일 안</Pill>
                      ) : (
                        <Pill tone={lot.state === "lapsed" ? "default" : "danger"}>{lot.state === "lapsed" ? "소멸" : "만료"}</Pill>
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{formatDay(lot.claimUntil)}</TableCell>
                    <TableCell>
                      {lot.orderId ? (
                        <Link href={`/admin/orders/${lot.orderId}`} className="text-primary hover:underline">
                          환불 관리
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">없음(운영자 지급 등)</span>
                      )}
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      {lot.nextExpiry && lot.state !== "lapsed" ? (
                        <ActionButton
                          action={extendUserPaidCrowns.bind(null, u.id, lot.id)}
                          confirm={{
                            title: lot.state === "live" ? "유효기간을 1년 늘릴까요?" : "만료분을 되살려 유효기간을 늘릴까요?",
                            description:
                              lot.state === "live"
                                ? `${formatDay(lot.expiresAt)} → ${formatDay(lot.nextExpiry)}. 회원에게 알림이 가요.`
                                : `만료분 ${num(lot.expired)}개를 잔액으로 되돌리고 ${formatDay(lot.nextExpiry)}까지 쓸 수 있게 해요. 끝나기 전에 요청했거나 이의신청이 받아들여진 경우에만 쓰세요.`,
                            confirmLabel: lot.state === "live" ? "1년 연장" : "되살리기",
                          }}
                          note={{ label: "사유 (운영 기록에 남아요)", required: true, maxLength: 100 }}
                          success="유효기간을 늘렸어요"
                        >
                          {lot.state === "live" ? "1년 연장" : "되살려 연장"}
                        </ActionButton>
                      ) : (
                        <span className="text-xs text-muted-foreground">{lot.state === "lapsed" ? "-" : "상한(5년)"}</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        </AdminSection>
      )}

      <AdminSection title="받은 신고" description="이 사용자 본인과 작성한 캐릭터·댓글·게시글·이미지에 들어온 최근 신고예요.">
        {detail.reports.length === 0 ? (
          <EmptyState>받은 신고가 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[640px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">대상</TableHead>
                  <TableHead>사유</TableHead>
                  <TableHead>신고자</TableHead>
                  <TableHead>상태</TableHead>
                  <TableHead className="pr-4">접수</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.reports.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="px-4">
                      <Link
                        href={`/admin/reports?status=${r.status}&type=${r.targetType}`}
                        className="hover:underline"
                      >
                        {REPORT_TARGET_LABEL[r.targetType as ReportTarget] ?? r.targetType}
                      </Link>
                    </TableCell>
                    <TableCell className="max-w-72 truncate" title={r.detail}>
                      {reportReasonLabel(r.reason)}
                      {r.detail && <span className="text-muted-foreground"> · {r.detail}</span>}
                    </TableCell>
                    <TableCell>{r.reporterName}</TableCell>
                    <TableCell>
                      <Pill tone={r.status === "open" ? "warn" : r.status === "resolved" ? "success" : "default"}>
                        {REPORT_STATUS_LABEL[r.status] ?? r.status}
                      </Pill>
                    </TableCell>
                    <TableCell className="pr-4 text-muted-foreground">{formatDateTime(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>

      <div className="grid gap-4 xl:grid-cols-2">
        <AdminSection title={`최근 ${POINT_NAME} 내역`}>
          <TxTable
            rows={detail.pointTx.map((t) => ({
              id: t.id,
              label: POINT_TX_LABEL[t.type] ?? t.type,
              description: t.description,
              amount: t.amount,
              extra: t.bonusAmount !== 0 ? `보너스 ${num(t.bonusAmount)}` : "",
              balance: t.balanceAfter,
              createdAt: t.createdAt,
            }))}
          />
        </AdminSection>
        <AdminSection title={`최근 ${STAR_NAME} 내역`}>
          <TxTable
            rows={detail.starTx.map((t) => ({
              id: t.id,
              label: STAR_TX_LABEL[t.type] ?? t.type,
              description: t.description,
              amount: t.amount,
              extra: "",
              balance: t.balanceAfter,
              createdAt: t.createdAt,
            }))}
          />
        </AdminSection>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function TxTable({
  rows,
}: {
  rows: { id: string; label: string; description: string; amount: number; extra: string; balance: number; createdAt: Date }[];
}) {
  if (rows.length === 0) return <EmptyState>내역이 없어요.</EmptyState>;
  return (
    <TableFrame>
      <Table className="min-w-[520px]">
        <TableHeader>
          <TableRow>
            <TableHead className="px-4">내용</TableHead>
            <TableHead className="text-right">변동</TableHead>
            <TableHead className="text-right">잔액</TableHead>
            <TableHead className="pr-4">일시</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((t) => (
            <TableRow key={t.id}>
              <TableCell className="max-w-64 px-4">
                <div className="flex min-w-0 flex-col">
                  <span className="font-medium">{t.label}</span>
                  {t.description && (
                    <span className="truncate text-xs text-muted-foreground" title={t.description}>
                      {t.description}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                <span className={t.amount >= 0 ? "text-emerald-400" : "text-rose-400"}>
                  {t.amount >= 0 ? "+" : ""}
                  {num(t.amount)}
                </span>
                {t.extra && <span className="block text-[11px] text-muted-foreground">{t.extra}</span>}
              </TableCell>
              <TableCell className="text-right tabular-nums">{num(t.balance)}</TableCell>
              <TableCell className="pr-4 text-muted-foreground">{formatDateTime(t.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
