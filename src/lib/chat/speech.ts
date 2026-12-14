import { audioFiles, sourceHash } from "./audio-files";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { messages, storageDeletions, type Message } from "@/db/schema";
import { synthesizeSpeech, type SpeechRequest } from "@/lib/ai/venice-media";
import { failureNote, recordUsage } from "@/lib/ai/usage";
import { TTS_COST_PER_100 } from "@/lib/config";
import { InsufficientPointsError, spendableBalance, spendPoints } from "@/lib/points";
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

/** 중복 요청은 합성 전 차단한다. 외부 호출 중 지갑·메시지 잠금을 유지하지 않는다. */
export async function saveSpeech(job: SpeechJob, synthesize = synthesizeSpeech) {
  const { userId, characterId, name, bonusOnly, msg, speech } = job;
  const target = and(eq(messages.id, msg.id), eq(messages.roomId, msg.roomId));
  const token = randomUUID();
  const until = Date.now() + 120_000;
  const changed = "답변이 바뀌었어요. 듣기를 다시 열어 주세요.";
  const claim = await db.transaction(async tx => {
    const [row] = await tx.select().from(messages).where(target).for("update");
    if (!row || row.content !== msg.content || selectedLayout(row.meta.layouts).format !== "chat") throw new SpeechConflict(changed);
    const quote = speechQuote(row.audio, speech);
    if (quote.url) return quote;
    if (row.ttsJob && row.ttsJob.until > Date.now()) throw new SpeechConflict("이미 음성을 만들고 있어요. 잠시 뒤 다시 열어 주세요.");
    await tx.update(messages).set({ ttsJob: { token, until } }).where(target);
    return quote;
  });
  if (claim.url) return { url: claim.url, cost: 0, cached: true };
  const { cost, hash } = claim;
  const key = `tts/${msg.roomId}/${msg.id}-${hash}-${token}.mp3`;
  const mine = and(target, sql`${messages.ttsJob}->>'token' = ${token}`);
  const usage = { kind: "tts", userId, roomId: msg.roomId, characterId, messageId: msg.id, modelId: speech.model, units: speech.input.length } as const;
  let attempted = false;
  let billed = false;
  try {
    const balance = await spendableBalance(userId, { bonusOnly });
    if (balance < cost) throw new InsufficientPointsError(cost, balance);
    attempted = true;
    const audio = await synthesize(speech);
    billed = true;
    if (!audio.bytes.byteLength) throw new Error("빈 음성");
    // 업로드 직후 프로세스가 종료돼도 미완료 파일은 정리한다. 실행 중에는 정리 대상에서 제외한다.
    await db.insert(storageDeletions).values({ key, createdAt: new Date(until) });
    const { url } = await storage().put(key, audio.bytes, audio.contentType || "audio/mpeg");
    const spent = await db.transaction(async tx => {
      const charge = await spendPoints(userId, cost, "tts", `음성 듣기 · ${name}`, { bonusOnly }, tx);
      const [row] = await tx.select().from(messages).where(mine).for("update");
      if (!row || row.content !== msg.content || selectedLayout(row.meta.layouts).format !== "chat" || Date.now() >= until) {
        throw new SpeechConflict(changed);
      }
      await tx.update(messages).set({ audio: { url, hash, source: sourceHash(speech.input), others: audioFiles(row.audio) }, ttsJob: null }).where(mine);
      await tx.delete(storageDeletions).where(eq(storageDeletions.key, key));
      return charge;
    });
    await recordUsage({ ...usage, chargedDrips: cost, paidDrips: spent.paid });
    return { url, cost, cached: false, balance: spent.balance };
  } catch (err) {
    await db.update(messages).set({ ttsJob: null }).where(mine);
    if (attempted) await recordUsage({ ...usage, ok: false, billed, note: billed ? "save_failed" : failureNote(err) });
    throw err;
  }
}
