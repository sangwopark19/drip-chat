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
import { AuthShell, AuthSwitch } from "./auth-shell";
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
  const ua = Object.values(authProviders).some(Boolean) ? (await headers()).get("user-agent") : null;
  const browser = authBrowser(ua, error ? undefined : params.open, authProviders);
  const character = await authCharacter(destinationPath, params.scene, params.start, params.inviteWork);
  const next = character?.resumedChatPath ?? destinationPath;
  const resume = guestResumeId(next);
  const jar = resume ? await cookies() : undefined;
  const secret = (await auth.$context).secret;
  const owned = resume && await ownsGuest(jar?.get(GUEST_COOKIE)?.value, resume);
  const carried = resume && !owned && guestPassIssued(resume, jar?.get(GUEST_PASS_COOKIE)?.value, secret);
  const signupHref = withNext("/signup", next);
  const loginHref = withNext("/login", next);
  return (
    <AuthShell character={character}>
      <div className={resume ? "flex flex-col gap-2.5" : "flex flex-col gap-4"}>
        <AuthSwitch mode={mode} signupHref={signupHref} loginHref={loginHref} />
        <AuthIntro mode={mode} next={next} recommended={character?.recommended} />
        {resume && <p className="break-keep text-sm">
          {owned || carried ? "가입하거나 로그인하면 나누던 대화가 바로 이어져요."
            : "처음 대화한 화면이 아니라면, 로그인한 뒤 그 화면의 이어가기 번호를 입력해 주세요."}
        </p>}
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
          {mode === "login" ? <LoginForm next={next} /> : <SignupForm next={next} />}
        </SocialAuth>
        <p className="text-center text-sm text-muted-foreground">
          {mode === "login" ? "아른이 처음이신가요?" : "이미 계정이 있나요?"}{" "}
          <Link replace href={mode === "login" ? signupHref : loginHref} className="inline-flex min-h-11 items-center px-1 font-semibold text-primary underline underline-offset-4">
            {mode === "login" ? "회원가입" : "로그인"}
          </Link>
        </p>
        {owned && <GuestTransfer key={resume} code={recoveryCode(resume, secret)} />}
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
  const resume = mode !== "consent" && guestResumeId(next);
  return (
    <div className="flex flex-col gap-1.5 break-keep">
      <h1 className={resume ? "sr-only" : "text-2xl font-bold tracking-tight"}>
        {mode === "consent" ? "가입 동의 확인" : coupon ? `${action}하고 쿠폰 ${christmas ? "받기" : "등록하기"}` : mode === "login" ? "아른 로그인" : "아른 회원가입"}
      </h1>
      {bonus && (
        <p className="text-sm">
          신규 가입 시 <strong className="text-primary">{SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</strong>을 바로 드려요. <span className="text-xs text-muted-foreground">({SIGNUP_BONUS_DAYS}일간 사용)</span>
          {model?.cost ? <span className="mt-1 block text-xs text-muted-foreground">
            {model.name} 약 {Math.floor(SIGNUP_BONUS / model.cost)}회 · 1회 {model.cost}{POINT_NAME}(기본 길이), 답변이 길어져도 같아요.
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
