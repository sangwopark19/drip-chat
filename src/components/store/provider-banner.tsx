import { CreditCard, FlaskConical, Wrench } from "lucide-react";
import { APP_NAME, POINT_NAME } from "@/lib/config";
import type { PaymentProvider } from "@/lib/payments";

/** 결제 환경 안내: 퍼스트페이(KPN) / 토스페이먼츠 / 모의 결제 / 결제 준비 중. test는 퍼스트페이 개발계(가상 승인) */
export function ProviderBanner({ provider, test = false }: { provider: PaymentProvider; test?: boolean }) {
  if (provider === "firstpay") {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-border/70 bg-card px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
        <CreditCard className="mt-px size-3.5 shrink-0 text-primary" />
        <span>
          결제는 한국결제네트웍스(KPN) 결제창에서 안전하게 진행돼요. 카드 정보는 {APP_NAME}에 저장되지 않아요.
          {test && <b className="font-semibold text-amber-300"> 테스트 결제 환경이라 실제로 청구되지 않아요.</b>}
        </span>
      </p>
    );
  }
  if (provider === "toss") {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-border/70 bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
        <CreditCard className="size-3.5 shrink-0 text-primary" />
        결제는 토스페이먼츠 결제창에서 안전하게 진행돼요. 카드 정보는 {APP_NAME}에 저장되지 않아요.
      </p>
    );
  }
  if (provider === "mock") {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
        <FlaskConical className="mt-px size-3.5 shrink-0" />
        <span>
          <b className="font-semibold">모의 결제 (테스트)</b> — 실제 결제 수단이 연결되지 않은 환경이라 결제 없이 바로 지급돼요.
        </span>
      </p>
    );
  }
  return (
    <p className="flex items-start gap-2 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
      <Wrench className="mt-px size-3.5 shrink-0" />
      <span>
        <b className="font-semibold text-foreground">결제 준비 중</b> — 지금은 충전과 이용권 구매를 이용할 수 없어요. 리워드 탭의 출석 체크로{" "}
        {POINT_NAME}을 모아 보세요.
      </span>
    </p>
  );
}
