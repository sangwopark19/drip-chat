import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { count, eq } from "drizzle-orm";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { authErrorMessage } from "@/components/auth/auth-error";
import {
  ChangePasswordForm,
  EmailVerification,
  SetPasswordByEmail,
  SignOutEverywhere,
} from "@/components/settings/account-security";
import { DeleteAccount } from "@/components/settings/delete-account";
import { SettingsCard, SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { db } from "@/db";
import { account, characters } from "@/db/schema";
import { mailEnabled } from "@/lib/mail";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "계정" };

const PROVIDER_LABEL: Record<string, string> = { credential: "이메일·비밀번호", google: "Google" };

export default function AccountSettingsPage({ searchParams }: PageProps<"/settings/account">) {
  return (
    <SettingsPage title="계정" description="로그인 정보와 보안을 관리해요.">
      <Suspense fallback={<SettingsSkeleton blocks={3} />}>
        <AccountContent searchParams={searchParams} />
      </Suspense>
    </SettingsPage>
  );
}

async function AccountContent({ searchParams }: { searchParams: PageProps<"/settings/account">["searchParams"] }) {
  const me = await requireUser("/settings/account");
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const verifyError = pick(sp.error);
  const verifyDone = pick(sp.verify) === "done";

  const [accounts, [{ value: characterCount }]] = await Promise.all([
    db.select({ providerId: account.providerId, password: account.password }).from(account).where(eq(account.userId, me.id)),
    db.select({ value: count() }).from(characters).where(eq(characters.creatorId, me.id)),
  ]);
  const hasPassword = accounts.some((a) => a.providerId === "credential" && a.password);
  const providers = [...new Set(accounts.map((a) => PROVIDER_LABEL[a.providerId] ?? a.providerId))];
  const devMailNotice = process.env.NODE_ENV !== "production" && !mailEnabled();

  return (
    <>
      {verifyError ? (
        <Banner tone="warn">이메일 인증에 실패했어요. {authErrorMessage({ code: verifyError })}</Banner>
      ) : (
        verifyDone && me.emailVerified && <Banner tone="ok">이메일 인증이 완료됐어요.</Banner>
      )}

      <SettingsCard title="로그인 정보">
        <div className="flex flex-col gap-4">
          <EmailVerification email={me.email} verified={me.emailVerified} devMailNotice={devMailNotice} />
          {providers.length > 0 && (
            <p className="text-xs text-muted-foreground">
              로그인 방법: <span className="font-medium text-foreground">{providers.join(", ")}</span>
            </p>
          )}
        </div>
      </SettingsCard>

      <SettingsCard title={hasPassword ? "비밀번호 변경" : "비밀번호 만들기"}>
        {hasPassword ? <ChangePasswordForm /> : <SetPasswordByEmail email={me.email} devMailNotice={devMailNotice} />}
      </SettingsCard>

      <SettingsCard title="로그인 기기">
        <SignOutEverywhere />
      </SettingsCard>

      <SettingsCard title="회원 탈퇴" className="border-destructive/25">
        <DeleteAccount hasPassword={hasPassword} points={me.points} stars={me.stars} characterCount={characterCount} />
      </SettingsCard>
    </>
  );
}

function Banner({ tone, children }: { tone: "ok" | "warn"; children: ReactNode }) {
  return (
    <p
      role="status"
      className={
        tone === "ok"
          ? "flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300"
          : "flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200"
      }
    >
      {tone === "ok" ? <CircleCheck className="size-4 shrink-0" /> : <TriangleAlert className="size-4 shrink-0" />}
      {children}
    </p>
  );
}
