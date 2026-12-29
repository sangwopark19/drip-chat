import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, deletedAccounts, guestChats, notifications } from "@/db/schema";
import { syncVenicePrices } from "@/lib/ai/venice-pricing";
import { recoverChatCharges } from "@/lib/chat/charge-recovery";
import { pruneGenerations } from "@/lib/chat/generation";
import { pruneRoomEvents } from "@/lib/chat/room-events";
import { purgeRemovedBillingCards } from "@/lib/billing-cards";
import { REJOIN_BLOCK_DAYS } from "@/lib/config";
import { refreshCreatorGrade, settleCreatorEarnings } from "@/lib/creator";
import { checkClubMonthly, grantBirthdayRewards, sendAnniversaryCards, sendWelcomeBackMails } from "@/lib/club";
import { settleCreatorGrants } from "@/lib/creator-grants";
import { getSettings } from "@/lib/settings";
import { checkFoundingMonthly } from "@/lib/founding";
import { pruneIdentityVerifications, remindAdultVerificationExpiry } from "@/lib/identity/verify";
import { backfillPaidExpiry, lapseExpiredPaidLots, notifyPaidExpiry } from "@/lib/paid-crowns";
import { expirePointLots, kstDay, shiftDay } from "@/lib/points";
import { pruneAxReadLog } from "@/lib/ax-export/read";
import { pruneAnalytics } from "@/lib/analytics/retention";
import { recoverStaleFirstPayOrders } from "@/lib/payments";
import { recoverTossOrders } from "@/lib/toss-approval";
import { pruneIntents } from "@/lib/access/start";
import { pruneMobileAuth } from "@/lib/mobile/auth/session";
import { pruneRateLimits } from "@/lib/rate-limit";
import { recordReaderDays } from "@/lib/reader-daily";
import { purgeStorageDeletions } from "@/lib/storage-cleanup";
import { recoverExpiredSpeech } from "@/lib/chat/speech";
import { purgeWithdrawnAccounts } from "@/lib/withdrawal";

export const maxDuration = 300;

/**
 * 매일 09:00 KST(00:00 UTC) 실행 (vercel.json crons).
 * 미완료 대화 차감 복구 → 크라운 만료(보너스는 사라지고, 유료는 만료분으로 옮겨 환불 대상으로 남김) → 유료 크라운 유효기간 30일 전 안내·환불 신청 기간이 끝난 만료분 소멸
 * → 전날 제작자 수익 정산 → 제작자 등급 갱신 → 성인 인증 만료 알림(30일·7일 전) → (매월 1일) 파운딩 제작자 유지 판정 → 첫 공개·성과 지원금 → 아른 클럽(월간 심사·페이백·생일·웰컴백·기념일)
 * → 재방문 집계 → 탈퇴 대기가 끝난 계정 삭제 → 오래된 데이터(요청 제한·탈퇴 이력·알림·답변 생성 기록·방 이벤트·본인확인 요청·방문 분석·AX 읽기 기록) 정리
 * → 승인 도중 멈춘 퍼스트페이 주문 취소 → 삭제·교체·탈퇴한 자동 충전 카드의 빌키 삭제 → 지운 행·바꾼 이미지가 놓은 저장소 파일 삭제
 * → AI 원가 계산용 Venice 단가 갱신.
 * Vercel은 CRON_SECRET이 있으면 Authorization: Bearer <CRON_SECRET>을 붙여 호출한다.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const yesterday = shiftDay(kstDay(), -1);
  // 이전 코드가 만든 유료 묶음에 유효기간을 채운 뒤 만료를 정리한다(실패해도 만료 정리는 이미 유효기간이 있는 묶음으로 진행한다).
  const paidBackfilled = await backfillPaidExpiry().catch((err: unknown) => {
    console.error("[cron] 유료 크라운 유효기간 채우기 실패", err);
    return null;
  });
  // 복구한 묶음의 원래 유효기간을 적용한 다음 정산한다. 정산 진입점에서도 미확정 여부를 검사한다.
  const chatRefunds = await recoverChatCharges();
  const expiredUsers = await expirePointLots();
  // 유료 크라운: 환불 신청 기간(충전한 날부터 5년)이 끝난 만료분 소멸, 유효기간 30일 전 안내(앱 알림·메일, 묶음마다 한 번) (lib/paid-crowns.ts)
  const paidExpiry = await (async () => {
    const lapsed = await lapseExpiredPaidLots();
    const notices = await notifyPaidExpiry();
    return { backfilled: paidBackfilled, lapsed, notices };
  })().catch((err: unknown) => {
    console.error("[cron] 유료 크라운 유효기간 처리 실패", err);
    return null;
  });
  const earnings = await settleCreatorEarnings(yesterday);

  const creators = await db
    .selectDistinct({ id: characters.creatorId })
    .from(characters)
    .where(eq(characters.status, "published"));
  let gradeChecks = 0;
  for (const c of creators) {
    await refreshCreatorGrade(c.id);
    gradeChecks++;
  }

  const adultReminders = await remindAdultVerificationExpiry();

  // 매월 1일에만 판정한다(같은 달은 한 번만, lib/founding.ts).
  const founding = await checkFoundingMonthly().catch((err: unknown) => {
    console.error("[cron] 파운딩 유지 판정 실패", err);
    return null;
  });

  // 첫 공개·성과 지원금(운영 설정 기간이 있을 때만, 분기 상한 안에서)
  const creatorGrantsResult = await settleCreatorGrants().catch((err: unknown) => {
    console.error("[cron] 첫 공개 지원금 처리 실패", err);
    return null;
  });

  // 아른 클럽: (매월 1일) 등급 심사·월간 페이백, 생일 선물, 웰컴백 메일, 기념일 카드 (lib/club.ts)
  const club = await (async () => {
    const monthly = await checkClubMonthly();
    const birthdays = await grantBirthdayRewards();
    const welcomeMails = await sendWelcomeBackMails();
    const { anniversaryEnabled } = await getSettings(["anniversaryEnabled"]);
    const anniversaries = anniversaryEnabled ? await sendAnniversaryCards() : null;
    return { monthly, birthdays, welcomeMails, anniversaries };
  })().catch((err: unknown) => {
    console.error("[cron] 아른 클럽 처리 실패", err);
    return null;
  });

  // 재방문 집계는 탈퇴·무료 답변 기록이 지워지기 전에 적는다 (lib/reader-daily.ts).
  const readerDays = await recordReaderDays().catch((err: unknown) => {
    console.error("[cron] 재방문 집계 실패", err);
    return null;
  });

  // 탈퇴 대기(30일)가 끝난 계정을 지운다. 다른 이용자의 대화방이 걸린 캐릭터는 설정을 비워 남긴다 (lib/withdrawal.ts).
  const withdrawals = await purgeWithdrawnAccounts().catch((err: unknown) => {
    console.error("[cron] 탈퇴 계정 삭제 실패", err);
    return null;
  });

  await pruneRateLimits();
  await db.delete(guestChats).where(lt(guestChats.expiresAt, new Date()));
  await pruneMobileAuth(db);
  await pruneIntents(db);
  await pruneAxReadLog().catch(() => console.error("[cron] AX 읽기 기록 정리 실패"));
  // 끝난 지 하루 지난 답변 생성 기록(이어보기용)과 방 이벤트(다른 화면 동기화용)는 지운다.
  await pruneGenerations();
  await pruneRoomEvents();
  // 시간이 지난 본인확인 요청의 키를 지우고, 30일 지난 실패·만료 요청은 지운다.
  await pruneIdentityVerifications();
  // 재가입 제한 기간이 지난 탈퇴 이력은 지운다.
  await db.delete(deletedAccounts).where(lt(deletedAccounts.deletedAt, new Date(Date.now() - REJOIN_BLOCK_DAYS * 86_400_000)));
  // 읽은 알림은 90일, 안 읽은 알림도 180일 지나면 지운다.
  await db
    .delete(notifications)
    .where(
      and(
        lt(notifications.createdAt, sql`now() - interval '90 days'`),
        sql`(${notifications.readAt} is not null or ${notifications.createdAt} < now() - interval '180 days')`,
      ),
    );

  // 방문 분석은 이벤트 180일, 세션 1년이 지나면 지운다 (lib/analytics/retention.ts).
  const analytics = await pruneAnalytics().catch((err: unknown) => {
    console.error("[cron] 방문 분석 정리 실패", err);
    return null;
  });

  // 결제창·자동 충전 승인 도중 함수가 멈춰 대기로 남은 주문은 취소하고 실패로 정리한다 (결제사 응답 실패가 다른 작업을 막지 않게).
  const firstPayRecovered = await recoverStaleFirstPayOrders().catch((err: unknown) => {
    console.error("[cron] 퍼스트페이 멈춘 주문 정리 실패", err);
    return null;
  });
  const tossRecovered = await recoverTossOrders().catch(() => {
    console.error("[cron] 토스 승인 확인 실패");
    return null;
  });
  // 결제사 삭제가 실패해 남은 자동 충전 카드(삭제·교체·탈퇴)의 빌키를 다시 지운다.
  const billingCardsPurged = await purgeRemovedBillingCards().catch((err: unknown) => {
    console.error("[cron] 자동 충전 카드 정리 실패", err);
    return null;
  });
  const speechRefunds = await recoverExpiredSpeech().catch((err: unknown) => {
    console.error("[cron] 중단된 음성 합성 환불 실패", err);
    return null;
  });
  // 탈퇴 계정·지운 대화방·삭제하거나 바꾼 이미지의 저장소 파일을 지운다. 아직 다른 곳이 쓰는 파일은 남기고, 실패하면 다음 날 다시 지운다 (lib/storage-cleanup.ts).
  const storageFiles = await purgeStorageDeletions().catch((err: unknown) => {
    console.error("[cron] 저장소 파일 정리 실패", err);
    return null;
  });

  // 단가 갱신이 실패해도 다른 작업 결과는 그대로 돌려준다 (기존 단가로 계속 계산한다).
  const prices = await syncVenicePrices().catch((err: unknown) => {
    console.error("[cron] Venice 단가 갱신 실패", err);
    return null;
  });

  return Response.json({ ok: true, day: yesterday, chatRefunds, expiredUsers, paidExpiry, earnings, gradeChecks, adultReminders, founding, creatorGrants: creatorGrantsResult, club, withdrawals, readerDays, analytics, firstPayRecovered, tossRecovered, billingCardsPurged, speechRefunds, storageFiles, prices });
}
