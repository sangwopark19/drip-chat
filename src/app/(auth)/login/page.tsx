import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton, AuthGate } from "@/components/auth/auth-gate";

export const metadata: Metadata = { title: "로그인" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <AuthGate mode="login" searchParams={searchParams} />
    </Suspense>
  );
}
