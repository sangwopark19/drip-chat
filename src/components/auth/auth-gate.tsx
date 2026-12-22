import { guestResumeId } from "@/lib/guest/scenes";
import { guestByOwner, GUEST_COOKIE, recoveryCode } from "@/lib/guest/store";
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
import { AuthShell, AuthSwitch } from "./auth-shell";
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
        <AuthShell character={character}>
          <SocialSignupForm key={signup} signup={signup} {...pending} next={destination}>
            <AuthIntro mode="consent" next={destination} recommended={character?.recommended} />
          </SocialSignupForm>
        </AuthShell>
      );
    }
    error = "SOCIAL_SIGNUP_EXPIRED";
  }
  const authOrigin = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).origin : undefined;
  const ua = authProviders.google || authProviders.kakao ? (await headers()).get("user-agent") : null;
  const browser = authBrowser(ua, error ? undefined : params.open, authProviders);
  const character = await authCharacter(destinationPath, params.scene, params.start, params.inviteWork);
  const next = character?.resumedChatPath ?? destinationPath;
  const resume = guestResumeId(next);
  const guest = resume ? await guestByOwner((await cookies()).get(GUEST_COOKIE)?.value) : null;
  const code = resume && guest?.id === resume ? recoveryCode(resume, (await auth.$context).secret) : null;
  const signupHref = withNext("/signup", next);
  const loginHref = withNext("/login", next);
  return (
    <AuthShell character={character}>
      <div className="flex flex-col gap-4">
        <AuthSwitch mode={mode} signupHref={signupHref} loginHref={loginHref} />
        <AuthIntro mode={mode} next={next} recommended={character?.recommended} />
        {resume && <div data-track-mask className="rounded-xl bg-muted/60 px-4 py-3 text-sm leading-relaxed">
          <p>가입하거나 로그인하면 채성현과 나눈 대화가 이 계정에 저장돼요.</p>
          {code && <p className="mt-1 text-xs text-muted-foreground">
            다른 브라우저에서 열 때만 필요한 이어가기 번호 <strong className="select-all text-sm tracking-wider text-foreground">{code}</strong>
            <br />번호를 다른 사람에게 알려주지 마세요.
          </p>}
        </div>}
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
          callbackError={error ? authErrorMessage({ code: error }) : undefined}
        >
          {mode === "login" ? <LoginForm next={next} /> : <SignupForm next={next} />}
        </SocialAuth>
        <p className="text-center text-sm text-muted-foreground">
          {mode === "login" ? "아른이 처음이신가요?" : "이미 계정이 있나요?"}{" "}
          <Link replace href={mode === "login" ? signupHref : loginHref} className="inline-flex min-h-11 items-center px-1 font-semibold text-primary underline underline-offset-4">
            {mode === "login" ? "회원가입" : "로그인"}
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}

async function AuthIntro({ mode, next, recommended }: { mode: "login" | "signup" | "consent"; next: string; recommended?: string | null }) {
  const coupon = couponTarget(next);
  const christmas = coupon === GIFT_CODE;
  const [bonus, events, models] = await Promise.all([
    mode !== "login" && getSetting("signupBonusEnabled"),
    christmas ? liveEvents() : null,
    mode !== "login" && recommended !== undefined ? listChatModels() : [],
  ]);
  const model = models.find(m => m.id === recommended) ?? models.find(m => m.isDefault) ?? models[0];
  const now = new Date();
  const gift = events && findEvent("christmas-gift", now, events);
  const active = gift && christmasCoupon(gift, now);
  const action = mode === "login" ? "로그인" : "가입";
  return (
    <div className="flex flex-col gap-1.5 break-keep">
      <h1 className="text-2xl font-bold tracking-tight">
        {mode === "consent" ? "가입 동의 확인" : coupon ? `${action}하고 쿠폰 ${christmas ? "받기" : "등록하기"}` : mode === "login" ? "아른 로그인" : "아른 회원가입"}
      </h1>
      {bonus && (
        <p className="text-sm">
          신규 가입 시 <strong className="text-primary">{SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</strong>을 바로 드려요. <span className="text-xs text-muted-foreground">({SIGNUP_BONUS_DAYS}일간 사용)</span>
          {model?.cost ? <span className="mt-1 block text-xs text-muted-foreground">
            {model.name} 기본 약 {Math.floor(SIGNUP_BONUS / model.cost)}회 · 설정에 따라 추가 차감될 수 있어요.
          </span> : null}
        </p>
      )}
      {coupon && (
        <div className="rounded-xl bg-muted/60 px-3 py-2.5 text-[13px] leading-relaxed">
          {active && (
            <p className="mb-1">
              <strong>크리스마스 충전 2배 쿠폰</strong><br />
              원하는 충전에 한 번 쓰면 충전한 만큼 크라운을 최대 5만까지 더 드려요.{" "}
              <Link href="/events/christmas-gift" target="_blank" rel="noreferrer" className="underline underline-offset-2">기간·조건 보기</Link>
            </p>
          )}
          <p className="text-muted-foreground">
            {active ? `${action}하면 쿠폰이 바로 들어와요.${mailEnabled() ? " 이메일로 가입한 계정은 메일 인증 뒤에 들어와요." : ""}`
              : `${action} 후 상점에서 쿠폰을 등록해 주세요.${mailEnabled() ? " 쿠폰 등록에는 이메일 인증이 필요해요." : ""}`}
          </p>
        </div>
      )}
    </div>
  );
}

export function AuthFormSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy>
      <Skeleton className="h-11 w-full rounded-xl" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
      <Skeleton className="h-11 w-full rounded-xl" />
      <Skeleton className="h-11 w-full rounded-xl" />
      <Skeleton className="h-11 w-full rounded-xl" />
    </div>
  );
}
