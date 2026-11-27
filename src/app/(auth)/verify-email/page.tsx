import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFormSkeleton } from "@/components/auth/auth-gate";
import { safeNext } from "@/components/auth/safe-next";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { getCurrentUser, getPendingEmailVerification, getPendingWithdrawal } from "@/lib/session";

export const metadata: Metadata = { title: "이메일 인증" };

async function Verification({ searchParams }: PageProps<"/verify-email">) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getPendingWithdrawal()) redirect("/withdrawal");
  if (await getCurrentUser()) redirect(next);
  const pending = await getPendingEmailVerification();
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  return <VerifyEmailForm email={pending?.email} signedIn={Boolean(pending)} next={next} errorCode={error} />;
}

export default function VerifyEmailPage(props: PageProps<"/verify-email">) {
  return <Suspense fallback={<AuthFormSkeleton />}><Verification {...props} /></Suspense>;
}
