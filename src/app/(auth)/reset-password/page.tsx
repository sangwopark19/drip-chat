import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton } from "@/components/auth/auth-gate";
import { AuthShell } from "@/components/auth/auth-shell";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const metadata: Metadata = { title: "새 비밀번호 설정" };

/** 재설정 메일 링크(/api/auth/reset-password/:token)가 ?token= 또는 ?error= 를 붙여 이곳으로 보낸다. */
export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <AuthShell>
      <Suspense fallback={<AuthFormSkeleton />}>
        <ResetPasswordContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function ResetPasswordContent({ searchParams }: { searchParams: PageProps<"/reset-password">["searchParams"] }) {
  const params = await searchParams;
  const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || null;
  return <ResetPasswordForm token={pick(params.token)} linkError={pick(params.error)} />;
}
