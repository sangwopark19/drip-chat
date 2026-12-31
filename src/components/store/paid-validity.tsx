import { companyEmail } from "@/components/legal/company";
import { PAID_POINT_CLAIM_YEARS, POINT_NAME } from "@/lib/config";
import { PAID_EXPIRY_NOTICE_DAYS } from "@/lib/paid-expiry";
import { getPaidValidity } from "@/lib/queries/wallet";
import { EXPIRED_REFUND_RATE } from "@/lib/refund-policy";
import { cn } from "@/lib/utils";
import { ExtendPaidButton } from "./extend-paid-button";
import { formatDay } from "./format";
import { StoreSection } from "./section";

/**
 * 내가 가진 충전 크라운의 유효기간(충전 건마다)과 유효기간이 지난 만료분.
 * 충전 크라운이나 환불할 수 있는 만료분이 없으면 보여 주지 않는다. 알림·메일은 #paid-validity로 여기에 온다.
 */
export async function PaidValidity({ userId }: { userId: string }) {
  const { lots, summary, sources } = await getPaidValidity(userId);
  if (!lots.length && !sources.apple && !sources.playLegacy) return null;
  const email = companyEmail();
  const contact = email ? `이메일(${email})` : "이메일";
  const pct = `${Math.round(EXPIRED_REFUND_RATE * 100)}%`;
  return (
    <StoreSection
      id="paid-validity"
      title={`충전 ${POINT_NAME} 유효기간`}
      description={`유효기간이 있는 충전 ${POINT_NAME}부터 사용해요. 끝나기 ${PAID_EXPIRY_NOTICE_DAYS}일 전부터 여기서 1년씩 늘릴 수 있어요(충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년까지).`}
      action={summary.extendable > 0 ? <ExtendPaidButton amount={summary.extendable} /> : undefined}
    >
      <div className="space-y-1 text-sm tabular-nums">
        <p>웹 {sources.web.toLocaleString()}개 · Google Play {(sources.play + sources.playLegacy).toLocaleString()}개 · App Store {sources.apple.toLocaleString()}개</p>
        <p className="text-xs text-muted-foreground">후원에는 웹에서 충전한 유료 {POINT_NAME}만 사용할 수 있어요.</p>
        {(sources.apple > 0 || sources.playLegacy > 0) && (
          <p className="text-xs text-muted-foreground">유효기간 없음 · {[
            sources.apple > 0 && `App Store ${sources.apple.toLocaleString()}개`,
            sources.playLegacy > 0 && `기존 Google Play ${sources.playLegacy.toLocaleString()}개`,
          ].filter(Boolean).join(" · ")}</p>
        )}
      </div>
      <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 text-sm">
        {lots.map((lot) => {
          const live = lot.state === "live";
          return (
            <li key={lot.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium tabular-nums">
                  {(live ? lot.remaining : lot.expired).toLocaleString()}
                  {POINT_NAME}
                  {!live && <span className="ml-1.5 rounded bg-muted px-1 text-xs font-medium text-muted-foreground">유효기간 지남</span>}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {lot.origin === "play" ? "Google Play" : "웹"} · {formatDay(lot.chargedAt)} 충전 {lot.amount.toLocaleString()}개
                </span>
              </div>
              <div className="flex flex-col items-end gap-0.5 text-right">
                {live ? (
                  <>
                    <span className={cn("tabular-nums", lot.inNoticeWindow && "font-semibold text-amber-700 dark:text-amber-300")}>{formatDay(lot.expiresAt)}까지</span>
                    {lot.inNoticeWindow && (
                      <span className="text-xs text-muted-foreground">
                        {lot.nextExpiry ? `연장하면 ${formatDay(lot.nextExpiry)}까지` : `충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년이라 더 늘릴 수 없어요`}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="tabular-nums text-muted-foreground">{formatDay(lot.expiresAt)}에 끝남</span>
                    <span className="text-xs text-muted-foreground">{formatDay(lot.claimUntil)}까지 환불 신청 가능</span>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <ul className="mt-3 flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
        <li>· 유효기간이 끝나기 전에 {contact}로 요청해도 1년씩 늘려 드려요.</li>
        <li>
          · 유효기간이 지난 충전 {POINT_NAME}은 쓸 수 없지만, 충전한 날부터 {PAID_POINT_CLAIM_YEARS}년 안에 {contact}로 신청하면 남은 금액의 {pct}를 환불해
          드려요.
        </li>
      </ul>
    </StoreSection>
  );
}
