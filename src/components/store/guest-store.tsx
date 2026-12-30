import type { ReactNode } from "react";
import Link from "next/link";
import { CalendarCheck, LogIn, Ticket, UserPlus, type LucideIcon } from "lucide-react";
import { withNext } from "@/components/auth/safe-next";
import { Button } from "@/components/ui/button";
import { CHECKIN_REWARD, POINT_NAME, REFERRAL_REWARD, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { getSetting } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { StoreSection } from "./section";
import { storeHref, type StoreTab } from "./store-href";

/*
 * 비회원 상점. 상품과 가격은 회원과 같은 탭(charge-tab, pass-tab)으로 보여 주고,
 * 계정이 있어야 하는 일(결제, 보상 받기, 내역)은 로그인한 뒤 보던 탭으로 돌아와 이어가게 한다.
 */

const loginHref = (tab: StoreTab) => withNext("/login", storeHref(tab));

/** 지갑 자리. 휴대폰에서 상품이 첫 화면 밖으로 밀리지 않게 한 줄과 버튼만 둔다. */
export async function GuestWallet({ tab }: { tab: StoreTab }) {
  const bonus = await getSetting("signupBonusEnabled");
  return (
    <section aria-label="로그인 안내" className="flex flex-col gap-3 lg:rounded-2xl lg:border lg:bg-card lg:p-6">
      {bonus && (
        <p className="break-keep text-sub text-muted-foreground">
          처음 가입하면 <span className="font-semibold text-foreground">{SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</span> · {SIGNUP_BONUS_DAYS}일간 사용
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button asChild variant="outline" className="h-11 font-semibold"><Link href={loginHref(tab)} prefetch={false}>로그인</Link></Button>
        <Button asChild className="h-11 font-semibold"><Link href={withNext("/signup", storeHref(tab))} prefetch={false}>가입하기</Link></Button>
      </div>
    </section>
  );
}

/** 결제 확인 창을 여는 버튼(PurchaseButton) 자리에 같은 모양으로 두는 로그인 링크 */
export function GuestPurchaseLink({ tab, emphasis, className, children }: {
  tab: StoreTab; emphasis: boolean; className?: string; children: ReactNode;
}) {
  return (
    <Button asChild variant={emphasis ? "default" : "outline"}
      className={cn("min-h-11 font-semibold tabular-nums", emphasis && "bg-primary text-primary-foreground shadow-sm shadow-primary/20 hover:bg-primary/90", className)}>
      <Link href={loginHref(tab)} prefetch={false}>{children}</Link>
    </Button>
  );
}

const REWARDS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: CalendarCheck, title: "출석 체크", body: `하루 한 번 출석하면 보너스 ${CHECKIN_REWARD}${POINT_NAME}을 받아요.` },
  { icon: Ticket, title: "쿠폰", body: "이벤트로 받은 쿠폰 코드를 등록해요." },
  { icon: UserPlus, title: "친구 초대", body: `친구가 내 초대 코드를 등록하고 첫 결제를 하면 둘 다 ${REFERRAL_REWARD.toLocaleString("ko-KR")}${POINT_NAME}을 받아요.` },
];

/** 리워드·이용 내역 탭 */
export function GuestTab({ tab }: { tab: "rewards" | "history" }) {
  return (
    <StoreSection
      title={tab === "rewards" ? "로그인하면 받을 수 있어요" : "이용 내역"}
      description={tab === "history" ? `${POINT_NAME} 적립·사용과 결제 내역은 로그인하면 볼 수 있어요.` : undefined}
    >
      {tab === "rewards" && (
        <ul className="mb-5 flex flex-col gap-4">
          {REWARDS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex items-start gap-3 break-keep">
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              <div className="flex flex-col gap-0.5">
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Button asChild variant="outline" className="h-11 w-full font-semibold">
        <Link href={loginHref(tab)} prefetch={false}><LogIn />로그인하기</Link>
      </Button>
    </StoreSection>
  );
}
