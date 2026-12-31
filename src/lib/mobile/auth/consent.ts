import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { user } from "@/db/schema";
import {
  ageBands,
  consentActions,
  consentEvents,
  consentHeads,
  consentManifests,
  consentTopics,
  mobileAccounts,
  platforms,
} from "@/db/mobile-auth";
import { isAdultVerificationValid } from "@/lib/identity/policy";
import type { Executor } from "@/lib/points";
import { digest } from "./session";
import { aiDisclosure, aiPolicy, liveConsent, type AiTopic } from "../ai-policy";

export type Topic = (typeof consentTopics)[number];
export type Channel = (typeof consentEvents.$inferInsert)["channel"];
type Band = (typeof ageBands)[number];
type Platform = (typeof platforms)[number];
export const ageChoice = z.strictObject({ band: z.enum(ageBands), rev: z.int().nonnegative() });
export const consentChoice = z.strictObject({
  manifestHash: z.string().max(128),
  action: z.enum(consentActions),
  rev: z.int().nonnegative(),
});

// 이 명세는 로컬 모의 실행 전용이다. 실제 중계사·모델 사용 시 새 해시와 동의가 필요하다.
const manifests = {
  chat_memory: {
    recipients: ["기기 시험용 모의 AI"],
    purposes: ["대화 생성", "기억 갱신", "안전 검사"],
    fields: ["작품 설정", "선택한 호칭과 페르소나", "해당 방의 대화와 기억"],
  },
  image: {
    recipients: ["기기 시험용 모의 이미지 생성기"],
    purposes: ["이미지 생성"],
    fields: ["그림 지시와 선택한 참조 이미지"],
  },
  voice: {
    recipients: ["기기 시험용 모의 음성 합성기"],
    purposes: ["음성 생성"],
    fields: ["선택한 문장과 음성 설정"],
  },
  ad: {
    recipients: ["아른 모의 발송함"],
    purposes: ["광고성 푸시 수신"],
    fields: ["기기 알림 식별자"],
  },
  night: {
    recipients: ["아른 모의 발송함"],
    purposes: ["야간 광고성 푸시 수신"],
    fields: ["기기 알림 식별자"],
  },
} satisfies Record<Topic, { recipients: string[]; purposes: string[]; fields: string[] }>;

function disclosure(topic: Topic) {
  if (!liveConsent()) return { copyVersion: "local-1", ...manifests[topic] };
  if (topic === "ad" || topic === "night") {
    return {
      copyVersion: "push-1",
      recipients: ["아른", "Apple APNs", "Google Firebase Cloud Messaging"],
      purposes: [topic === "night" ? "오후 9시부터 다음 날 오전 8시 전까지 이벤트 광고 푸시 수신" : "이벤트·혜택·추천 작품·신기능 광고 푸시 수신"],
      fields: ["기기 알림 식별자", "알림 내용과 이동용 번호"],
    };
  }
  const policy = aiPolicy();
  if (policy) return aiDisclosure(policy, topic);
  return { copyVersion: "unavailable", recipients: [], purposes: ["현재 이용할 수 없어요"], fields: [] };
}

function manifest(topic: Topic) {
  const value = { topic, ...disclosure(topic) };
  return { ...value, hash: digest(JSON.stringify(value)) };
}

/**
 * AI 기능은 웹처럼 따로 동의를 받지 않고, 회원이 설정에서 끈 기능만 막는다. 끈 설정은 안내 문구가 바뀌어도 유지한다.
 * iOS만 Apple 심사 지침 5.1.2(i)에 따라 지금 문안에 동의해야 켜진다. 광고 알림은 기종과 관계없이 지금 문안에 동의한 때만 보낸다.
 */
function choice(
  topic: Topic,
  hash: string,
  event: Pick<typeof consentEvents.$inferSelect, "action" | "manifestHash"> | undefined,
  platform?: Platform,
) {
  const push = topic === "ad" || topic === "night";
  if (!push && (platform !== "ios" || (event && event.action !== "allow"))) return event?.action ?? "allow";
  return event?.manifestHash === hash ? event.action : null;
}

async function heads(db: Executor, userId: string) {
  const rows = await db
    .select({ event: consentEvents })
    .from(consentHeads)
    .innerJoin(
      consentEvents,
      and(
        eq(consentEvents.id, consentHeads.eventId),
        eq(consentEvents.seq, consentHeads.seq),
        eq(consentEvents.topic, consentHeads.topic),
        eq(consentEvents.userId, consentHeads.userId),
      ),
    )
    .where(eq(consentHeads.userId, userId));
  return new Map(rows.map(({ event }) => [event.topic, event]));
}

/** 앱 요청을 처리할 때는 세션의 기종을 넘긴다. 기종이 없으면 회원이 끈 기능만 막는다. */
export async function getConsents(db: Executor, userId: string, platform?: Platform) {
  const byTopic = await heads(db, userId);
  return consentTopics.map((topic) => {
    const { hash, ...description } = manifest(topic);
    const event = byTopic.get(topic);
    return {
      ...description,
      manifestHash: hash,
      rev: event?.seq ?? 0,
      action: choice(topic, hash, event, platform),
      changedAt: event?.createdAt ?? null,
    };
  });
}

export async function hasConsent(db: Executor, userId: string, topic: Topic, platform?: Platform) {
  const byTopic = await heads(db, userId);
  const allowed = (key: Topic) => choice(key, manifest(key).hash, byTopic.get(key), platform) === "allow";
  return allowed(topic) && (topic !== "night" || allowed("ad"));
}

async function record(
  tx: Executor,
  userId: string,
  subject: string,
  topic: Topic,
  channel: Channel,
  action: (typeof consentActions)[number],
  seq: number,
) {
  const current = manifest(topic);
  const push = topic === "night" || topic === "ad";
  const confirmDue = new Date();
  confirmDue.setUTCFullYear(confirmDue.getUTCFullYear() + 2);
  await tx.insert(consentManifests).values(current).onConflictDoNothing();
  const [event] = await tx
    .insert(consentEvents)
    .values({
      userId,
      subject,
      topic,
      action,
      channel,
      seq,
      manifestHash: current.hash,
      noticeDue: push ? new Date() : null,
      confirmDue: push && action === "allow" ? confirmDue : null,
    })
    .returning({ id: consentEvents.id });
  await tx
    .insert(consentHeads)
    .values({ userId, topic, eventId: event.id, seq })
    .onConflictDoUpdate({
      target: [consentHeads.userId, consentHeads.topic],
      set: { eventId: event.id, seq },
    });
}

export async function setConsent(
  db: Executor,
  userId: string,
  topic: Topic,
  input: z.infer<typeof consentChoice>,
  channel: Channel,
) {
  return db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ pending: user.deletionRequestedAt, suspended: user.suspendedUntil })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!owner || (input.action === "allow" && (owner.pending || (owner.suspended && owner.suspended > new Date())))) {
      return null;
    }
    const rows = await heads(tx, userId);
    const current = rows.get(topic);
    const notice = manifest(topic);
    if (notice.hash !== input.manifestHash || (notice.copyVersion === "unavailable" && input.action === "allow")) return null;
    if (
      current?.action === input.action &&
      current.manifestHash === input.manifestHash &&
      (input.rev === current.seq || input.rev + 1 === current.seq)
    )
      return { rev: current.seq, action: current.action };
    if ((current?.seq ?? 0) !== input.rev) return null;
    if (topic === "night" && input.action === "allow" && !(await hasConsent(tx, userId, "ad"))) return null;
    await tx.insert(mobileAccounts).values({ userId }).onConflictDoNothing();
    const [account] = await tx
      .select({ subject: mobileAccounts.subject })
      .from(mobileAccounts)
      .where(eq(mobileAccounts.userId, userId));
    await record(tx, userId, account.subject, topic, channel, input.action, input.rev + 1);
    const night = rows.get("night");
    if (topic === "ad" && input.action !== "allow" && night?.action === "allow") {
      await record(tx, userId, account.subject, "night", channel, "revoke", night.seq + 1);
    }
    return { rev: input.rev + 1, action: input.action };
  });
}

// 해지증명의 동의 회차와 현재 회차가 일치할 때만 처리한다. 재동의 뒤 과거 거부 버튼은 무효다.
export async function revokePushConsent(tx: Executor, userId: string, expectedSeq?: number) {
  await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
  const ad = (await heads(tx, userId)).get("ad");
  if (ad?.action !== "allow" || (expectedSeq !== undefined && ad.seq !== expectedSeq)) return;
  await setConsent(
    tx,
    userId,
    "ad",
    { action: "revoke", rev: ad.seq, manifestHash: manifest("ad").hash },
    expectedSeq === undefined ? "withdrawal" : "unsubscribe",
  );
}

export const minimumAge = () => process.env.MOBILE_MIN_AGE === "19" ? 19 : 15;
export async function getAge(db: Executor, userId: string, minAge = 15) {
  minAge = Math.max(minAge, minimumAge());
  const [row] = await db
    .select({
      adult: user.adultVerifiedAt,
      pending: user.deletionRequestedAt,
      suspended: user.suspendedUntil,
      source: mobileAccounts.ageSource,
      band: mobileAccounts.ageBand,
      validUntil: mobileAccounts.validUntil,
      rev: mobileAccounts.ageRev,
    })
    .from(user)
    .leftJoin(mobileAccounts, eq(user.id, mobileAccounts.userId))
    .where(eq(user.id, userId));
  if (!row || row.pending || (row.suspended && row.suspended > new Date())) return null;
  const verifiedAdult = isAdultVerificationValid(row.adult);
  const band: Band | null = verifiedAdult ? "19_plus" : row.validUntil && row.validUntil <= new Date() ? null : row.band;
  const canAct =
    minAge <= 15
      ? band === "15_18" || band === "19_plus"
      : minAge <= 19 && band === "19_plus" && (verifiedAdult || row.source === "verified");
  return { band, canAct, rev: row.rev ?? 0, minAge };
}

export async function declareAge(db: Executor, userId: string, input: z.infer<typeof ageChoice>) {
  return db.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const current = await getAge(tx, userId);
    // 프로필 생일·제작 유예는 인증 근거가 아니다. 이전 신고의 상향 수정은 본인확인만 허용한다.
    if (!current || current.band || current.rev > 0 || current.rev !== input.rev) return null;
    const values = { ageBand: input.band, ageSource: "declared" as const, checkedAt: new Date(), ageRev: 1 };
    await tx
      .insert(mobileAccounts)
      .values({ userId, ...values })
      .onConflictDoUpdate({
        target: mobileAccounts.userId,
        set: values,
      });
    return getAge(tx, userId);
  });
}

// 공급자가 검증한 나이만 입력한다. 생년월일은 보관하지 않는다.
export async function saveVerifiedAge(tx: Executor, userId: string, age: number) {
  const ageBand: Band = age < 15 ? "under15" : age < 19 ? "15_18" : "19_plus";
  const values = { ageBand, ageSource: "verified" as const, checkedAt: new Date(), validUntil: null };
  await tx
    .insert(mobileAccounts)
    .values({ userId, ...values, ageRev: 1 })
    .onConflictDoUpdate({
      target: mobileAccounts.userId,
      set: { ...values, ageRev: sql`${mobileAccounts.ageRev} + 1` },
    });
}

export async function mobileGate(
  db: Executor,
  userId: string,
  ...[topic, platform, minAge = 15]:
    | [topic?: undefined, platform?: undefined, minAge?: number]
    | [topic: AiTopic, platform: Platform, minAge?: number]
) {
  const current = await getAge(db, userId, minAge);
  if (!current) return "restricted" as const;
  if (!current.canAct) return "age_required" as const;
  if (topic && !(await hasConsent(db, userId, topic, platform))) return "consent_required" as const;
  return null;
}
