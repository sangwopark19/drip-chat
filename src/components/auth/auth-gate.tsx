import { guestResumeId } from "@/lib/guest/scenes";
import { GUEST_PASS_COOKIE } from "@/lib/guest/pass";
import { GUEST_COOKIE, guestPass, guestPassIssued, ownsGuest, recoveryCode } from "@/lib/guest/store";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { christmasCoupon, GIFT_CODE } from "@/components/events/gift-offer";
import { Skeleton } from "@/components/ui/skeleton";
import { auth, authProviders } from "@/lib/auth";
import { POINT_NAME, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { liveEvents } from "@/lib/event-catalog";
import { findEvent } from "@/lib/events";
import { mailEnabled } from "@/lib/mail";
import { listChatModels } from "@/lib/queries/chats";
import { getSetting } from "@/lib/settings";
import { getCurrentUser, getPendingWithdrawal } from "@/lib/session";
import { authCharacter } from "./auth-character";
import { authBrowser, couponTarget } from "./auth-entry";
import { authErrorMessage } from "./auth-error";
import { AuthBrand, AuthContext, AuthShell, AuthSwitch } from "./auth-shell";
import { GuestTransfer } from "./guest-transfer";
import { LoginForm } from "./login-form";
import { safeNext, withNext } from "./safe-next";
import { SignupForm } from "./signup-form";
import { SocialAuth } from "./social-auth";
import { SocialSignupForm } from "./social-signup-form";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** 동의 화면에서도 주소에 임의로 붙인 next보다 서버가 확인한 복귀 경로를 우선한다. */
export async function AuthGate({ mode, searchParams }: { mode: "login" | "signup"; searchParams: SearchParams }) {
  const params = await searchParams;
  const destinationPath = safeNext(params.next);
  if (await getPendingWithdrawal()) redirect("/withdrawal");
  if (await getCurrentUser()) {
    // 외부 브라우저가 이미 로그인 상태여도 방을 임의로 생성하지 않고 원래 장면을 선택해 둔다.
    const resumed = typeof params.scene === "string" ? await authCharacter(destinationPath, params.scene, params.start, params.inviteWork) : null;
    redirect(resumed?.resumedDetailPath ?? destinationPath);
  }
  let error = Array.isArray(params.error) ? params.error[0] : params.error;
  if (mode === "login" && typeof params.signup === "string") {
    const signup = params.signup;
    const pending = await auth.api.getPendingSocialSignup({ headers: await headers(), query: { signup } });
    if (pending) {
      const destination = safeNext(pending.next);
      const character = await authCharacter(destination);
      return (
        <AuthShell character={character} brand={!character}>
          <SocialSignupForm key={signup} signup={signup} {...pending} next={destination} bonus={await signupBonus()}>
            {character ? <AuthContext character={character} action="가입" /> : <AuthBrand />}
            <AuthIntro mode="consent" next={destination} recommended={character?.recommended} />
          </SocialSignupForm>
        </AuthShell>
      );
    }
    error = "SOCIAL_SIGNUP_EXPIRED";
  }
  const authOrigin = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).origin : undefined;
  const ua = Object.values(authProviders).some(Boolean) ? (await headers()).get("user-agent") : null;
  const browser = authBrowser(ua, error ? undefined : params.open, authProviders);
  const character = await authCharacter(destinationPath, params.scene, params.start, params.inviteWork);
  const next = character?.resumedChatPath ?? destinationPath;
  const resume = guestResumeId(next);
  const jar = resume ? await cookies() : undefined;
  const secret = (await auth.$context).secret;
  const owned = resume && await ownsGuest(jar?.get(GUEST_COOKIE)?.value, resume);
  const carried = resume && !owned && guestPassIssued(resume, jar?.get(GUEST_PASS_COOKIE)?.value, secret);
  const unsure = Boolean(resume && !owned && !carried);
  const signupHref = withNext("/signup", next);
  const loginHref = withNext("/login", next);
  return (
    <AuthShell character={character} brand={!character}>
      <div className="flex flex-col gap-3">
        {character ? <AuthContext character={character} action={mode === "login" ? "로그인" : "가입"} unsure={unsure} /> : <AuthBrand />}
        <AuthSwitch mode={mode} signupHref={signupHref} loginHref={loginHref} />
        <AuthIntro mode={mode} next={next} recommended={character?.recommended} />
        {unsure && (
          <p className="break-keep text-sm">처음 대화한 화면이 아니라면, 로그인한 뒤 그 화면의 이어가기 번호를 입력해 주세요.</p>
        )}
        <SocialAuth
          mode={mode}
          next={next}
          providers={authProviders}
          authOrigin={authOrigin}
          browser={browser}
          showBrowserGuide={error?.toUpperCase() === "DISALLOWED_USERAGENT"}
          workId={character?.publicWorkId}
          scene={character?.publicScene}
          selection={character?.selection}
          pass={owned ? guestPass(resume, secret) : undefined}
          callbackError={error ? authErrorMessage({ code: error }) : undefined}
        >
          {mode === "login" ? <LoginForm next={next} /> : <SignupForm next={next} bonus={await signupBonus()} />}
        </SocialAuth>
        {owned && <GuestTransfer key={resume} code={recoveryCode(resume, secret)} />}
      </div>
    </AuthShell>
  );
}

/** 지금 가입하면 받는 크라운. 운영 설정으로 보너스를 끄면 0이다 */
const signupBonus = async () => (await getSetting("signupBonusEnabled")) ? SIGNUP_BONUS : 0;

async function AuthIntro({ mode, next, recommended }: { mode: "login" | "signup" | "consent"; next: string; recommended?: string | null }) {
  const coupon = couponTarget(next);
  const christmas = coupon === GIFT_CODE;
  const [bonus, events, models] = await Promise.all([
    signupBonus(),
    christmas ? liveEvents() : null,
    mode !== "login" && recommended !== undefined ? listChatModels() : [],
  ]);
  const model = models.find(m => m.id === recommended) ?? models.find(m => m.isDefault) ?? models[0];
  const now = new Date();
  const gift = events && findEvent("christmas-gift", now, events);
  const active = gift && christmasCoupon(gift, now);
  const action = mode === "login" ? "로그인" : "가입";
  return (
    <div className="flex flex-col gap-1.5 text-center break-keep">
      <h1 className={coupon || mode === "consent" ? "text-title max-lg:group-has-[[data-email-open]]/auth:sr-only" : "sr-only"}>
        {mode === "consent" ? "가입 동의 확인" : coupon ? `${action}하고 쿠폰 ${christmas ? "받기" : "등록하기"}` : mode === "login" ? "아른 로그인" : "아른 회원가입"}
      </h1>
      {bonus > 0 && (
        <p className="text-sm">
          신규 가입 <strong className="text-primary">{bonus.toLocaleString("ko-KR")}{POINT_NAME}</strong>
          <span className="text-xs text-muted-foreground"> · {SIGNUP_BONUS_DAYS}일{model?.cost ? ` · ${model.name} 약 ${Math.floor(SIGNUP_BONUS / model.cost)}회` : ""}</span>
        </p>
      )}
      {coupon && (
        <p className="text-sm">
          {active ? (
            <>
              충전 2배 쿠폰 <Link href="/events/christmas-gift" target="_blank" rel="noreferrer" className="text-xs underline underline-offset-2">조건 보기</Link>
              {mailEnabled() && <span className="block text-xs text-muted-foreground">이메일 계정은 메일 인증 뒤 들어와요.</span>}
            </>
          ) : `${action} 후 상점에서 등록해 주세요.${mailEnabled() ? " 이메일 인증이 필요해요." : ""}`}
        </p>
      )}
    </div>
  );
}

export function AuthFormSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy>
      <Skeleton className="mx-auto mb-2 h-14 w-56 rounded-card" />
      <Skeleton className="h-11 w-full rounded-card" />
      {[0, 1, 2].map(i => <Skeleton key={i} className="h-12 w-full rounded-full" />)}
    </div>
  );
}
