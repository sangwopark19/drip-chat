import { CreditCard, FlaskConical, Wrench } from "lucide-react";
import { APP_NAME, POINT_NAME } from "@/lib/config";
import { payMenu } from "@/lib/pay-routing";
import type { PaymentProvider } from "@/lib/payments";
import { getCurrentUser } from "@/lib/session";

/** 결제 환경 안내: 퍼스트페이(KPN) / 토스페이먼츠 / 모의 결제 / 결제 준비 중. test는 퍼스트페이 개발계(가상 승인) */
export async function ProviderBanner({ provider, test = false }: { provider: PaymentProvider; test?: boolean }) {
  if (provider === "firstpay") {
    // 결제수단은 회원마다 다르게 열리므로 로그인하기 전에는 결제사를 안내하지 않는다.
    const me = await getCurrentUser();
    if (!me) return null;
    // 토스로 받는 간편결제가 이 회원에게 열려 있으면 KPN만 적은 안내가 사실과 달라진다.
    const toss = (await payMenu(me)).routes.some((r) => r.gateway === "toss");
    return (
      <p className="flex items-start gap-2 rounded-xl border border-border/70 bg-card px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
        <CreditCard className="mt-px size-3.5 shrink-0 text-primary" />
        <span>
          결제는 {toss ? "고른 결제수단에 따라 한국결제네트웍스(KPN)나 토스페이먼츠" : "한국결제네트웍스(KPN)"} 결제창에서 안전하게 진행돼요. 카드번호는 {APP_NAME}에 저장되지 않아요.
          {toss && " 토스페이먼츠로 결제하려면 먼저 성인 인증(만 19세 이상)을 해야 해요."}
          {test && <b className="font-semibold text-amber-800 dark:text-amber-200"> 테스트 결제 환경이라 실제로 청구되지 않아요.</b>}
        </span>
      </p>
    );
  }
  if (provider === "toss") {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-border/70 bg-card px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
        <CreditCard className="mt-px size-3.5 shrink-0 text-primary" />
        <span>
          토스페이먼츠 심사용 테스트 결제예요. 실제 청구되지 않으며 충전한 크라운은 개발용으로 지급돼요. 결제하기 전에 휴대폰
          본인확인으로 만 19세 이상인지 확인해요.
        </span>
      </p>
    );
  }
  if (provider === "mock") {
    return (
      <p className="flex items-start gap-2 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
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
