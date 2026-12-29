import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema";
import { APP_NAME } from "@/lib/config";
import { notify } from "@/lib/notifications";
import { kstDay } from "@/lib/points";

/**
 * 광고성 정보 수신 동의를 바꾸고 처리 결과를 알림으로 남긴다. 설정 화면, 재방문 메일 신청, 메일의 수신 거부가 함께 쓴다.
 * 누구의 요청인지는 부르는 쪽이 확인한다. 회원이 없으면 null.
 */
export async function saveMarketingConsent(userId: string, input: { marketing: boolean; night: boolean }, now = new Date()) {
  const { marketing } = input;
  // 야간 수신은 마케팅 수신에 딸린 항목이다.
  const night = marketing && input.night;
  const [before] = await db
    .select({ marketing: user.marketingConsent, night: user.nightConsent })
    .from(user)
    .where(eq(user.id, userId));
  if (!before) return null;
  const result = { marketing, night, changedAt: now };
  if (before.marketing === marketing && before.night === night) return { ...result, changed: false };

  await db
    .update(user)
    .set({ marketingConsent: marketing, nightConsent: night, marketingConsentAt: now })
    .where(eq(user.id, userId));
  const what =
    before.marketing !== marketing
      ? `이벤트·혜택 정보 수신 ${marketing ? "동의" : "거부"}`
      : `야간(오후 9시~오전 8시) 혜택 알림 수신 ${night ? "동의" : "거부"}`;
  await notify(userId, {
    type: "system",
    title: "광고성 정보 수신 설정 변경 안내",
    body: `${APP_NAME}에서 ${kstDay(now)}에 ${what} 처리를 완료했어요.`,
    href: "/settings/notifications",
  });
  return { ...result, changed: true };
}
