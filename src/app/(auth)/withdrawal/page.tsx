import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton } from "@/components/auth/auth-gate";
import { AuthShell } from "@/components/auth/auth-shell";
import { WithdrawalPending } from "@/components/settings/withdrawal-pending";

export const metadata: Metadata = { title: "탈퇴 대기" };

export default function WithdrawalPage() {
  return (
    <AuthShell back={false}>
      <Suspense fallback={<AuthFormSkeleton />}>
        <WithdrawalPending />
      </Suspense>
    </AuthShell>
  );
}
