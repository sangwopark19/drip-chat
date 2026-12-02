import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { auth, authProviders } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { getCurrentUser, getPendingWithdrawal } from "@/lib/session";
import { LoginForm } from "./login-form";
import { safeNext } from "./safe-next";
import { SignupForm } from "./signup-form";
import { SocialSignupForm } from "./social-signup-form";
import { authErrorMessage } from "./auth-error";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** 이미 로그인했다면 next로(탈퇴 대기 계정은 대기 화면으로) 보내고, 아니면 폼을 보여준다. (Suspense 안에서 렌더) */
export async function AuthGate({ mode, searchParams }: { mode: "login" | "signup"; searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getPendingWithdrawal()) redirect("/withdrawal");
  if (await getCurrentUser()) redirect(next);
  let error = Array.isArray(params.error) ? params.error[0] : params.error;
  if (mode === "login" && typeof params.signup === "string") {
    const signup = params.signup;
    const pending = await auth.api.getPendingSocialSignup({ headers: await headers(), query: { signup } });
    if (pending) return <SocialSignupForm signup={signup} {...pending} />;
    error = "SOCIAL_SIGNUP_EXPIRED";
  }
  const authOrigin = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).origin : undefined;
  return (
    <div className="flex flex-col gap-5">
      {error && <p role="alert" className="text-sm leading-relaxed text-destructive">{authErrorMessage({ code: error })}</p>}
      {mode === "login"
        ? <LoginForm next={next} providers={authProviders} authOrigin={authOrigin} />
        : <SignupForm next={next} providers={authProviders} authOrigin={authOrigin} bonusEnabled={await getSetting("signupBonusEnabled")} />}
    </div>
  );
}

export function AuthFormSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy>
      <div className="flex flex-col items-center gap-2">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
      <Skeleton className="h-11 w-full rounded-xl" />
      <Skeleton className="h-11 w-full rounded-xl" />
      <Skeleton className="h-11 w-full rounded-xl" />
    </div>
  );
}
