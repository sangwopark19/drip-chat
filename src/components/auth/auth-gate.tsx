import { redirect } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { authProviders } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { LoginForm } from "./login-form";
import { safeNext } from "./safe-next";
import { SignupForm } from "./signup-form";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** 이미 로그인했다면 next로 보내고, 아니면 폼을 보여준다. (Suspense 안에서 렌더) */
export async function AuthGate({ mode, searchParams }: { mode: "login" | "signup"; searchParams: SearchParams }) {
  const next = safeNext((await searchParams).next);
  if (await getCurrentUser()) redirect(next);
  const Form = mode === "login" ? LoginForm : SignupForm;
  return <Form next={next} google={authProviders.google} />;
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
