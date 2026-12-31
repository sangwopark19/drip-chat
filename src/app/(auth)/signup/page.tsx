import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton, AuthGate } from "@/components/auth/auth-gate";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = { title: "회원가입" };

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <Suspense
      fallback={
        <AuthShell brand>
          <AuthFormSkeleton />
        </AuthShell>
      }
    >
      <AuthGate mode="signup" searchParams={searchParams} />
    </Suspense>
  );
}
