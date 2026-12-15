import "server-only";
import type { BetterAuthOptions } from "better-auth";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { account, user } from "@/db/schema";
import { generateAppleClientSecret } from "./apple-client-secret";
import { getSocialProviderAvailability, socialNickname } from "./social-auth-shared";

export const authProviders = getSocialProviderAvailability(process.env);

export const socialProviders = {
  ...(authProviders.google && {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      disableImplicitSignUp: true,
      mapProfileToUser: (profile) => ({ name: socialNickname(profile.name) }),
    },
  }),
  ...(authProviders.kakao && {
    kakao: {
      clientId: process.env.KAKAO_CLIENT_ID!.trim(),
      clientSecret: process.env.KAKAO_CLIENT_SECRET!.trim(),
      disableImplicitSignUp: true,
      // scope는 카카오의 추가 동의 요청이다. 닉네임을 거절한 회원이 재로그인할 때
      // 필수로 바뀌지 않도록 콘솔에서 지정한 이메일 필수·닉네임 선택만 사용한다.
      disableDefaultScope: true,
      mapProfileToUser: ({ kakao_account: account }) => ({
        name: socialNickname(account?.profile?.nickname),
        image: undefined,
        emailVerified: account?.is_email_valid === true && account?.is_email_verified === true,
      }),
    },
  }),
  ...(authProviders.apple && {
    apple: async () => ({
      clientId: process.env.APPLE_CLIENT_ID!,
      clientSecret: await generateAppleClientSecret({
        clientId: process.env.APPLE_CLIENT_ID!,
        teamId: process.env.APPLE_TEAM_ID!,
        keyId: process.env.APPLE_KEY_ID!,
        privateKey: process.env.APPLE_PRIVATE_KEY!,
      }),
      disableImplicitSignUp: true,
      mapProfileToUser: async (profile) => {
        if (profile.email) return { name: socialNickname(profile.name) };
        // Apple은 재로그인 때 이메일·이름을 생략할 수 있다. 검증된 sub에 이미 연결된 회원만 조회한다.
        // 새 회원에게 가짜 이메일을 만들거나 요청 본문의 user.email을 믿지 않는다.
        const [existing] = await db
          .select({ email: user.email, emailVerified: user.emailVerified, name: user.name })
          .from(account)
          .innerJoin(user, eq(user.id, account.userId))
          .where(and(eq(account.providerId, "apple"), eq(account.accountId, profile.sub)))
          .limit(1);
        return existing ?? { name: socialNickname(profile.name) };
      },
    }),
  }),
} satisfies NonNullable<BetterAuthOptions["socialProviders"]>;
