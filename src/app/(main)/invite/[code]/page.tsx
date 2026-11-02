import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Gift, UserPlus } from "lucide-react";
import { PaymentResultSkeleton } from "@/components/store/payment-result";
import { REFERRAL_CODE_PATTERN, REFERRAL_ENTRY_DAYS } from "@/components/store/referral-cookie";
import { SaveReferralCode } from "@/components/store/save-referral-code";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { APP_NAME, POINT_NAME, REFERRAL_BONUS_DAYS, REFERRAL_REWARD } from "@/lib/config";
import { findReferrer } from "@/lib/queries/wallet";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "친구 초대",
  description: `${APP_NAME}에 가입하고 초대 코드를 등록한 뒤 첫 결제를 하면 나와 친구 모두 ${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}을 받아요.`,
};

export default function InvitePage(props: PageProps<"/invite/[code]">) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-4 py-8 sm:py-12">
      <Suspense fallback={<PaymentResultSkeleton />}>
        <InviteContent params={props.params} />
      </Suspense>
    </div>
  );
}

const REWARDS_PATH = "/store?tab=rewards";

async function InviteContent({ params }: { params: PageProps<"/invite/[code]">["params"] }) {
  const { code: raw } = await params;
  let code = "";
  try {
    code = decodeURIComponent(raw).trim().toUpperCase();
  } catch {
    code = "";
  }
  const valid = REFERRAL_CODE_PATTERN.test(code);
  const [viewer, referrer] = await Promise.all([getCurrentUser(), valid ? findReferrer(code) : Promise.resolve(null)]);

  if (!referrer) {
    return (
      <section className="flex flex-col items-center gap-4 rounded-3xl border border-border/70 bg-card p-8 text-center">
        <UserPlus className="size-10 text-muted-foreground" />
        <div className="flex flex-col gap-1.5">
          <h1 className="text-lg font-bold">초대 코드를 찾을 수 없어요</h1>
          <p className="text-sm text-muted-foreground">링크가 잘못됐거나 더 이상 쓸 수 없는 코드예요.</p>
        </div>
        <Button asChild className="bg-brand h-10 w-full rounded-xl font-semibold text-white">
          <Link href="/">{APP_NAME} 둘러보기</Link>
        </Button>
      </section>
    );
  }

  const self = viewer?.id === referrer.id;
  const reward = `${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}`;
  const signupHref = `/signup?next=${encodeURIComponent(REWARDS_PATH)}`;
  const loginHref = `/login?next=${encodeURIComponent(REWARDS_PATH)}`;

  return (
    <section className="flex flex-col items-center gap-5 rounded-3xl border border-border/70 bg-card p-6 text-center sm:p-8">
      {!self && <SaveReferralCode code={code} />}
      <Avatar className="size-20 ring-4 ring-primary/25">
        <AvatarImage src={referrer.image ?? undefined} alt="" />
        <AvatarFallback className="bg-brand text-2xl font-bold text-white">{referrer.name.slice(0, 1)}</AvatarFallback>
      </Avatar>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-bold">
          {self ? "내 초대 링크예요" : `${referrer.name}님이 ${APP_NAME}에 초대했어요`}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {self
            ? "이 링크를 친구에게 보내 주세요. 친구가 코드를 등록하고 첫 결제를 하면 둘 다 보상을 받아요."
            : `가입하고 초대 코드를 등록한 뒤 첫 결제를 하면 나와 ${referrer.name}님 모두 ${reward}을 받아요.`}
        </p>
      </div>

      <div className="bg-brand flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-white">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <Gift className="size-4" />
          초대 코드
        </span>
        <span className="font-mono text-lg font-bold tracking-[0.2em]">{code}</span>
      </div>

      {!self && (
        <ol className="flex w-full flex-col gap-2 text-left text-sm">
          {[
            viewer ? "이미 로그인했어요" : `${APP_NAME}에 가입해요`,
            "상점 › 리워드 탭에서 초대 코드를 등록해요 (자동으로 채워져요)",
            `첫 결제를 하면 나와 친구 모두 ${reward}을 받아요 (유효기간 ${REFERRAL_BONUS_DAYS}일)`,
          ].map((step, i) => (
            <li key={step} className="flex items-center gap-3 rounded-xl border border-border/70 bg-background/40 px-3.5 py-2.5">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      )}

      <div className="flex w-full flex-col gap-2">
        {viewer ? (
          <Button asChild className="bg-brand h-11 rounded-xl font-semibold text-white">
            <Link href={REWARDS_PATH}>{self ? "초대 현황 보기" : "리워드 탭에서 코드 등록하기"}</Link>
          </Button>
        ) : (
          <>
            <Button asChild className="bg-brand h-11 rounded-xl font-semibold text-white">
              <Link href={signupHref}>가입하고 {reward} 받기</Link>
            </Button>
            <Button asChild variant="outline" className="h-11 rounded-xl font-semibold">
              <Link href={loginHref}>이미 계정이 있어요</Link>
            </Button>
          </>
        )}
        {!self && <p className="text-xs text-muted-foreground">초대 코드는 가입 후 {REFERRAL_ENTRY_DAYS}일 안에, 한 번만 등록할 수 있어요.</p>}
      </div>
    </section>
  );
}
