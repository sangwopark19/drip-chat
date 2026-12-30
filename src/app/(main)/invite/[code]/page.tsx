import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Gift, UserPlus } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { PageFrame } from "@/components/layout/page-header";
import { PaymentResultSkeleton, ResultBody } from "@/components/store/payment-result";
import { REFERRAL_CODE_PATTERN, REFERRAL_ENTRY_DAYS } from "@/components/store/referral-cookie";
import { SaveReferralCode } from "@/components/store/save-referral-code";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { APP_NAME, POINT_NAME, REFERRAL_BONUS_DAYS, REFERRAL_REWARD } from "@/lib/config";
import { findReferrer } from "@/lib/queries/wallet";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "친구 초대",
  description: `${APP_NAME}에 가입하고 초대 코드를 등록한 뒤 첫 결제를 하면 나와 친구 모두 ${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}을 받아요.`,
};

export default function InvitePage(props: PageProps<"/invite/[code]">) {
  return (
    <PageFrame width="read">
      <Suspense fallback={<PaymentResultSkeleton />}>
        <InviteContent params={props.params} />
      </Suspense>
    </PageFrame>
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
      <ResultBody
        media={<UserPlus aria-hidden className="size-10 text-muted-foreground" />}
        title="초대 코드를 찾을 수 없어요"
        description="링크가 잘못됐거나 더 이상 쓸 수 없는 코드예요."
        actions={<Button asChild size="cta" className="sm:flex-1"><Link href="/">{APP_NAME} 둘러보기</Link></Button>}
      />
    );
  }

  const self = viewer?.id === referrer.id;
  const reward = `${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}`;
  const signupHref = `/signup?next=${encodeURIComponent(REWARDS_PATH)}`;
  const loginHref = `/login?next=${encodeURIComponent(REWARDS_PATH)}`;

  return (
    <ResultBody
      media={
        <Avatar className="size-16 border border-border/60">
          <AvatarImage src={referrer.image ?? undefined} alt="" />
          <AvatarFallback className="bg-muted text-xl font-bold text-muted-foreground">{referrer.name.slice(0, 1)}</AvatarFallback>
        </Avatar>
      }
      title={self ? "내 초대 링크예요" : `${referrer.name}님이 ${APP_NAME}에 초대했어요`}
      description={
        self
          ? "이 링크를 친구에게 보내 주세요. 친구가 코드를 등록하고 첫 결제를 하면 둘 다 보상을 받아요."
          : `가입하고 초대 코드를 등록한 뒤 첫 결제를 하면 나와 ${referrer.name}님 모두 ${reward}을 받아요.`
      }
      actions={
        viewer ? (
          <Button asChild size="cta" className="sm:flex-1">
            <Link href={REWARDS_PATH}>{self ? "초대 현황 보기" : "리워드 탭에서 코드 등록하기"}</Link>
          </Button>
        ) : (
          <>
            <Button asChild size="cta" className="sm:flex-1">
              <Link href={signupHref}>가입하고 {reward} 받기</Link>
            </Button>
            <Button asChild size="cta" variant="outline" className="sm:flex-1">
              <Link href={loginHref}>이미 계정이 있어요</Link>
            </Button>
          </>
        )
      }
    >
      {!self && <SaveReferralCode code={code} />}
      <div className={cn("flex flex-col divide-y divide-border/60 rounded-card text-sm", CARD)}>
        <p className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="flex items-center gap-1.5 text-muted-foreground"><Gift aria-hidden className="size-4" />초대 코드</span>
          <span className="font-mono text-lg font-bold tracking-[0.2em]">{code}</span>
        </p>
        {!self && (
          <ol className="flex flex-col gap-3 px-4 py-3">
            {[
              viewer ? "이미 로그인했어요" : `${APP_NAME}에 가입해요`,
              "상점 › 리워드 탭에서 초대 코드를 등록해요 (자동으로 채워져요)",
              `첫 결제를 하면 나와 친구 모두 ${reward}을 받아요 (유효기간 ${REFERRAL_BONUS_DAYS}일)`,
            ].map((step, i) => (
              <li key={step} className="flex items-start gap-3 break-keep">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold">{i + 1}</span>
                <span className="min-w-0 pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
      {!self && <p className="text-label text-muted-foreground">초대 코드는 가입 후 {REFERRAL_ENTRY_DAYS}일 안에, 한 번만 등록할 수 있어요.</p>}
    </ResultBody>
  );
}
