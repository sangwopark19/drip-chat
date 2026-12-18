import { audioFiles, sourceHash } from "./audio-files";
import "server-only";
import { webAiGuard } from "@/lib/mobile/web-ai";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { messages, speechReservations, storageDeletions, user, type Message } from "@/db/schema";
import { synthesizeSpeech, type SpeechRequest } from "@/lib/ai/venice-media";
import { failureNote, recordUsage } from "@/lib/ai/usage";
import { TTS_COST_PER_100 } from "@/lib/config";
import { getBalance, refundPoints, spendPoints } from "@/lib/points";
import { selectedLayout } from "@/lib/reply-layout";
import { storage } from "@/lib/storage";

export function speechHash({ model, voice, input }: SpeechRequest) {
  return createHash("sha256").update(`${model}\n${voice}\n${input}`).digest("hex").slice(0, 16);
}

export function speechQuote(audio: Message["audio"], speech: SpeechRequest) {
  const hash = speechHash(speech);
  const url = audioFiles(audio).find(file => file.hash === hash)?.url;
  return { hash, url, cost: url ? 0 : Math.ceil(speech.input.length / 100) * TTS_COST_PER_100 };
}

export class SpeechConflict extends Error {}

type SpeechJob = {
  userId: string;
  characterId: string;
  name: string;
  bonusOnly: boolean;
  msg: Pick<Message, "roomId" | "id" | "content">;
  speech: SpeechRequest;
};

/** 저장 성공과 실패·중단 환불 중 예약을 먼저 회수한 한 쪽만 정산한다. */
async function refundSpeech(userId: string, token: string) {
  return db.transaction(async tx => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const [pending] = await tx.delete(speechReservations)
      .where(and(eq(speechReservations.token, token), eq(speechReservations.userId, userId))).returning();
    if (!pending) return false;
    await refundPoints(userId, pending.spent, "음성 듣기 실패 환불", {}, tx);
    await tx.update(messages).set({ ttsJob: null })
      .where(and(eq(messages.id, pending.messageId), sql`${messages.ttsJob}->>'token' = ${token}`));
    return true;
  });
}

/** 서버가 응답 도중 종료된 경우 다음 합성 요청이나 일일 정리에서 복구한다. */
export async function recoverExpiredSpeech(userId?: string) {
  const rows = await db.select({ token: speechReservations.token, userId: speechReservations.userId })
    .from(speechReservations)
    .where(and(lte(speechReservations.expiresAt, new Date()), userId ? eq(speechReservations.userId, userId) : undefined))
    .orderBy(speechReservations.expiresAt).limit(userId ? 10 : 100);
  let refunded = 0;
  for (const row of rows) if (await refundSpeech(row.userId, row.token)) refunded++;
  return refunded;
}

/** 지갑 → 메시지 순으로 잠그고 합성 전에 비용과 작업을 함께 확보한다. 외부 호출 중에는 잠금을 풀어 둔다. */
export async function saveSpeech(job: SpeechJob, synthesize = synthesizeSpeech) {
  const { userId, characterId, name, bonusOnly, msg, speech } = job;
  await recoverExpiredSpeech(userId);
  const target = and(eq(messages.id, msg.id), eq(messages.roomId, msg.roomId));
  const token = randomUUID();
  const changed = "답변이 바뀌었어요. 듣기를 다시 열어 주세요.";
  const claim = await db.transaction(async tx => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const [row] = await tx.select().from(messages).where(target).for("update");
    if (!row || row.content !== msg.content || selectedLayout(row.meta.layouts).format !== "chat") throw new SpeechConflict(changed);
    const quote = speechQuote(row.audio, speech);
    if (quote.url) return { cached: true as const, url: quote.url };
    if (row.ttsJob && row.ttsJob.until > Date.now()) throw new SpeechConflict("이미 음성을 만들고 있어요. 잠시 뒤 다시 열어 주세요.");
    const spent = await spendPoints(userId, quote.cost, "tts", `음성 듣기 · ${name}`, { bonusOnly }, tx);
    const until = Date.now() + 120_000;
    await tx.insert(speechReservations).values({ token, userId, messageId: msg.id, spent, expiresAt: new Date(until) });
    await tx.update(messages).set({ ttsJob: { token, until } }).where(target);
    return { cached: false as const, cost: quote.cost, hash: quote.hash, spent, until };
  });
  if (claim.cached) return { url: claim.url, cost: 0, cached: true };
  const { cost, hash, spent, until } = claim;
  const key = `tts/${msg.roomId}/${msg.id}-${hash}-${token}.mp3`;
  const mine = and(target, sql`${messages.ttsJob}->>'token' = ${token}`);
  const usage = { kind: "tts", userId, roomId: msg.roomId, characterId, messageId: msg.id, modelId: speech.model, units: speech.input.length } as const;
  let billed = false;
  try {
    const audio = await synthesize(speech, webAiGuard(usage, "voice", speech.model));
    billed = true;
    if (!audio.bytes.byteLength) throw new Error("빈 음성");
    // 업로드 직후 프로세스가 종료돼도 미완료 파일은 정리한다. 실행 중에는 정리 대상에서 제외한다.
    await db.insert(storageDeletions).values({ key, createdAt: new Date(until) });
    const { url } = await storage().put(key, audio.bytes, audio.contentType || "audio/mpeg");
    const balance = await db.transaction(async tx => {
      const [pending] = await tx.delete(speechReservations).where(eq(speechReservations.token, token))
        .returning({ token: speechReservations.token });
      if (!pending) throw new SpeechConflict("합성 요청이 만료됐어요. 다시 시도해 주세요.");
      const [row] = await tx.select().from(messages).where(mine).for("update");
      // 후보를 바꿔도 요청한 음성을 돌려준다. 삭제로 원문이 사라지면 재생만 허용하고 정리 대기열에 남긴다.
      if (row && (row.content === msg.content || row.variants.includes(msg.content))) {
        await tx.update(messages).set({ audio: { url, hash, source: sourceHash(speech.input), others: audioFiles(row.audio) }, ttsJob: null }).where(mine);
        await tx.delete(storageDeletions).where(eq(storageDeletions.key, key));
      } else if (row) {
        await tx.update(messages).set({ ttsJob: null }).where(mine);
      }
      return getBalance(userId, tx);
    });
    await recordUsage({ ...usage, chargedDrips: cost, paidDrips: spent.paid });
    return { url, cost, cached: false, balance };
  } catch (err) {
    await refundSpeech(userId, token);
    await recordUsage({ ...usage, ok: false, billed, note: billed ? "save_failed" : failureNote(err) });
    throw err;
  }
}
