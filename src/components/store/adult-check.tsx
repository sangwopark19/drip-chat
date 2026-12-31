import { BadgeCheck } from "lucide-react";
import { formatDate } from "@/lib/format";
import { ADULT_MIN_AGE, VERIFY_RESULT_MESSAGES, type VerifyResult } from "@/lib/identity/policy";

/*
 * 토스페이먼츠로 받는 결제의 성인 인증 단계. 상품 선택 → 성인 인증(휴대폰 본인확인) → 동의 → 결제창 순서로 보인다.
 * 필요한지는 서버가 정하고(lib/pay-routing.ts), 인증하지 않은 주문은 createOrder가 만들지 않는다.
 */

/** 구매 확인 창: 인증 전 안내. 인증 버튼은 창 아래 결제 버튼 자리에 있다. */
export function AdultCheck({ fromRoom }: { fromRoom: boolean }) {
  return (
    <section aria-labelledby="adult-check-title" className="flex items-start gap-3 rounded-xl border border-border/70 p-3.5">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-red-600 text-sm font-black text-red-700 dark:border-red-500 dark:text-red-400">
        {ADULT_MIN_AGE}
      </span>
      <div className="flex min-w-0 flex-col gap-1 break-keep">
        <h3 id="adult-check-title" className="text-sm font-semibold">만 {ADULT_MIN_AGE}세 이상 성인 인증</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          만 {ADULT_MIN_AGE}세 이상만 이용할 수 있는 결제예요. 본인 명의 휴대폰으로 본인확인을 마치면 결제를 이어 갈 수 있어요. 한 번
          인증하면 1년 동안 다시 묻지 않아요.
        </p>
        {/* 대화방에서 바로 본인확인 창으로 넘어가면 쓰던 글을 잃을 수 있어 새 탭의 상점에서 인증하게 한다. */}
        {fromRoom && (
          <p className="text-xs leading-relaxed">
            <a href="/store" target="_blank" className="font-semibold text-primary underline underline-offset-2">상점을 새 탭으로 열어</a>{" "}
            같은 결제수단으로 인증한 뒤 이 창을 다시 열어 주세요.
          </p>
        )}
      </div>
    </section>
  );
}

/** 구매 확인 창: 이미 인증한 회원 */
export function AdultChecked({ until }: { until: string }) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <BadgeCheck aria-hidden className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
      <span><b className="font-semibold text-foreground">성인 인증 완료</b> · {formatDate(until)}까지 유효해요</span>
    </p>
  );
}

/** 상점 화면: 본인확인 창에서 돌아온 결과 */
export function AdultCheckResult({ result }: { result: VerifyResult }) {
  const message = result === "verified"
    ? { ...VERIFY_RESULT_MESSAGES.verified, body: "이제 상품을 다시 골라 결제할 수 있어요. 인증은 1년 동안 유효해요." }
    : VERIFY_RESULT_MESSAGES[result];
  return (
    <div role="status" className={`flex flex-col gap-1 rounded-2xl p-3.5 ${message.tone === "success" ? "bg-emerald-500/10" : "bg-destructive/10"}`}>
      <p className="text-sm font-semibold">{message.title}</p>
      <p className="text-xs leading-relaxed text-muted-foreground">{message.body}</p>
    </div>
  );
}
