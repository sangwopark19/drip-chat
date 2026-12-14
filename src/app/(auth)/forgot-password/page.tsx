import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { mailEnabled } from "@/lib/mail";

export const metadata: Metadata = { title: "비밀번호 찾기" };

export default function ForgotPasswordPage() {
  // 메일 발송이 꺼진 로컬 개발 환경에서만 "링크는 서버 로그에" 안내를 보여 준다.
  const devMailNotice = process.env.NODE_ENV !== "production" && !mailEnabled();
  return (
    <AuthShell>
      <ForgotPasswordForm devMailNotice={devMailNotice} />
    </AuthShell>
  );
}
