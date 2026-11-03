import { redirect } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { authProviders } from "@/lib/auth";
import { mailEnabled } from "@/lib/mail";
import { getCurrentUser, getPendingWithdrawal } from "@/lib/session";
import { LoginForm } from "./login-form";
import { safeNext } from "./safe-next";
import { SignupForm } from "./signup-form";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** 이미 로그인했다면 next로(탈퇴 대기 계정은 대기 화면으로) 보내고, 아니면 폼을 보여준다. (Suspense 안에서 렌더) */
export async function AuthGate({ mode, searchParams }: { mode: "login" | "signup"; searchParams: SearchParams }) {
  const next = safeNext((await searchParams).next);
  if (await getPendingWithdrawal()) redirect("/withdrawal");
  if (await getCurrentUser()) redirect(next);
  if (mode === "login") return <LoginForm next={next} google={authProviders.google} />;
  // 메일 인증을 쓰는 환경에서는 이메일 가입의 가입 축하 드립을 인증 후에 준다 (lib/auth.ts).
  return <SignupForm next={next} google={authProviders.google} bonusAfterVerify={mailEnabled()} />;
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
