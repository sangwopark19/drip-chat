import { redirect } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { authProviders } from "@/lib/auth";
import { emailVerificationRequired } from "@/lib/mail";
import { getCurrentUser, getPendingEmailVerification, getPendingWithdrawal } from "@/lib/session";
import { LoginForm } from "./login-form";
import { safeNext, verificationPath } from "./safe-next";
import { SignupForm } from "./signup-form";
import { authErrorMessage } from "./auth-error";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** 이미 로그인했다면 next로(탈퇴 대기 계정은 대기 화면으로) 보내고, 아니면 폼을 보여준다. (Suspense 안에서 렌더) */
export async function AuthGate({ mode, searchParams }: { mode: "login" | "signup"; searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getPendingWithdrawal()) redirect("/withdrawal");
  if (await getPendingEmailVerification()) redirect(verificationPath(next));
  if (await getCurrentUser()) redirect(next);
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  const authOrigin = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).origin : undefined;
  return (
    <div className="flex flex-col gap-5">
      {error && <p role="alert" className="text-sm leading-relaxed text-destructive">{authErrorMessage({ code: error })}</p>}
      {mode === "login"
        ? <LoginForm next={next} providers={authProviders} authOrigin={authOrigin} />
        : <SignupForm next={next} providers={authProviders} authOrigin={authOrigin} bonusAfterVerify={emailVerificationRequired()} />}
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
