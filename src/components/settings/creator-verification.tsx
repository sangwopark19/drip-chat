import Link from "next/link";
import { MIN_SIGNUP_AGE } from "@/components/me/limits";
import { PhoneVerificationButton } from "@/components/settings/phone-verification-button";
import { VERIFY_RESULT_MESSAGES, VERIFY_RESULTS } from "@/lib/identity/policy";
import { activeIdentityProvider } from "@/lib/identity/providers";

/** 첫 제작과 정산에서 공통으로 사용한다. 성공 여부는 URL이 아닌 서버의 회원 정보로 판단한다. */
export function CreatorVerification({ returnTo, result }: { returnTo: string; result: string | string[] | undefined }) {
  const provider = activeIdentityProvider();
  const failure = VERIFY_RESULTS.find((value) => value !== "verified" && value === result);
  const message = failure === "minor"
    ? { title: "가입 연령을 충족하지 않아요", body: `만 ${MIN_SIGNUP_AGE}세부터 작품을 만들고 정산을 신청할 수 있어요.` }
    : failure && VERIFY_RESULT_MESSAGES[failure];

  return (
    <div className="flex flex-col gap-4 text-sm leading-relaxed">
      {message && (
        <div role="alert" className="rounded-xl bg-destructive/10 p-3.5">
          <p className="font-semibold">{message.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">{message.body}</p>
        </div>
      )}
      <p className="text-pretty text-muted-foreground">
        {provider
          ? `${provider.label}에서 본인 명의 휴대폰으로 인증해 주세요. PASS 앱이나 문자로 인증할 수 있어요.`
          : "지금은 휴대폰 본인인증을 이용할 수 없어요. 잠시 후 다시 시도해 주세요."}
      </p>
      <PhoneVerificationButton purpose="creator" returnTo={returnTo} available={Boolean(provider)}>
        {failure ? "휴대폰 본인인증 다시 하기" : "휴대폰 본인인증"}
      </PhoneVerificationButton>
      <p className="text-pretty text-xs leading-relaxed text-muted-foreground">
        한 사람은 한 계정만 인증할 수 있어요. 인증에 사용한 이름, 생년월일, 휴대폰 번호는 아른에 저장하지 않아요.{" "}
        <Link href="/policy/privacy" className="underline underline-offset-2 hover:text-foreground">개인정보처리방침</Link>
      </p>
    </div>
  );
}
