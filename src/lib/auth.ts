import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { NICKNAME_MAX, SIGNUP_BONUS } from "@/lib/config";
import { grantPoints } from "@/lib/points";

const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export const auth = betterAuth({
  appName: "Drip Chat",
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
  }),
  emailAndPassword: { enabled: true, minPasswordLength: 8, autoSignIn: true },
  socialProviders: googleEnabled
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        },
      }
    : {},
  user: {
    additionalFields: {
      role: { type: "string", defaultValue: "user", input: false },
      bio: { type: "string", defaultValue: "", input: false },
      points: { type: "number", defaultValue: 0, input: false },
      adultVerified: { type: "boolean", defaultValue: false, input: false },
      showAdult: { type: "boolean", defaultValue: false, input: false },
      preferredGender: { type: "string", defaultValue: "all", input: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  databaseHooks: {
    user: {
      create: {
        // 닉네임 길이는 클라이언트와 별개로 서버에서 다시 강제한다.
        before: async (data) => {
          const name = String(data.name ?? "").trim();
          if (!name || name.length > NICKNAME_MAX) return false;
          return { data: { ...data, name } };
        },
        after: async (created) => {
          await grantPoints(created.id, SIGNUP_BONUS, "signup", "가입 축하 드립");
        },
      },
    },
  },
  plugins: [nextCookies()],
});

export const authProviders = { google: googleEnabled };
