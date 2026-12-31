import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import type { Database } from "@/db";
import { mediaJobs, mediaReceipts, mediaPending } from "@/db/mobile-media";
import { user } from "@/db/schema";
import { mobileGate } from "@/lib/mobile/auth/consent";
import { lockFamily, type Principal } from "@/lib/mobile/auth/session";
import { reserveCall, settleCall } from "@/lib/mobile/budget";
import { classify } from "@/lib/mobile/safety";
import type { Executor } from "@/lib/points";
import { openPayload, requestLiveMedia } from "./media-live";
export { recoverMobileMedia } from "./media-live";
import { readRoom } from "./rooms";
import { response } from "./start";
import { digest, MOBILE_POLICY } from "./works";

const command = z.strictObject({
  messageId: z.string().min(1).max(128),
  version: z.uuid(),
  type: z.enum(["scene", "voice", "suggest"]),
  quote: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
type RequestData = z.infer<typeof command>;
type Job = typeof mediaJobs.$inferSelect;
const unavailable = () => response(404, "unavailable");
const issued = (jobId: string) => response(202, { jobId });
const duplicate = () => response(409, "key_conflict");
const visible = (db: Executor, userId: string, job: Job) =>
  readRoom(db, userId, job.roomId).then(
    (room) =>
      room?.versionId === job.workVersion &&
      job.policy === MOBILE_POLICY &&
      room.messages.some((m) => m.role === "assistant" && m.id === job.messageId && m.version === job.version),
  );

/** 로컬 모의 공급자는 고정 견본만 생성한다. 원문이나 음성 원본을 작업 행에 복제하지 않는다. */
async function requestMedia(
  db: Database,
  p: Principal,
  userId: string,
  roomId: string,
  key: string,
  data: RequestData,
) {
  const fingerprint = digest(JSON.stringify([roomId, data]));
  return db.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    if (!(await lockFamily(tx, p))) return response(401, "expired");
    const room = await readRoom(tx, userId, roomId);
    const message = room?.messages.find(
      (m) => m.id === data.messageId && m.version === data.version && m.role === "assistant",
    );
    if (!room || !message) return unavailable();
    const [receipt] = await tx
      .select()
      .from(mediaReceipts)
      .where(and(eq(mediaReceipts.userId, userId), eq(mediaReceipts.key, key)));
    if (receipt && receipt.digest !== fingerprint) return duplicate();
    const [existing] = await tx
      .select()
      .from(mediaJobs)
      .where(
        and(
          eq(mediaJobs.userId, userId),
          eq(mediaJobs.roomId, roomId),
          eq(mediaJobs.workVersion, room.versionId),
          eq(mediaJobs.messageId, message.id),
          eq(mediaJobs.version, message.version),
          eq(mediaJobs.kind, data.type),
          eq(mediaJobs.policy, MOBILE_POLICY),
        ),
      );
    if (receipt) return existing && existing.id === receipt.jobId ? issued(existing.id) : unavailable();
    let jobId = existing?.id;
    if (!jobId) {
      const topics =
        data.type === "scene"
          ? (["chat_memory", "image"] as const)
          : data.type === "voice"
            ? (["voice"] as const)
            : (["chat_memory"] as const);
      for (const topic of topics) {
        const gate = await mobileGate(tx, userId, topic, p.platform);
        if (gate) return response(403, gate);
      }
      jobId = randomUUID();
      const approved = classify(message.text) === "allow";
      if (approved) {
        const kind = data.type === "scene" ? "image" : data.type === "voice" ? "voice" : "chat";
        const call = "media:" + jobId;
        const reserved = await reserveCall(
          { key: call, pool: "trial", kind, generation: jobId, upper: 0 },
          new Date(),
          tx,
        );
        if (!reserved) return response(503, "budget_closed");
        if (!(await settleCall(call, 0, tx))) throw new Error("media_reconciliation");
      }
      await tx.insert(mediaJobs).values({
        id: jobId,
        userId,
        roomId,
        workVersion: room.versionId,
        kind: data.type,
        messageId: message.id,
        version: message.version,
        policy: MOBILE_POLICY,
        state: approved ? "done" : "rejected",
        mediaRef: approved && data.type !== "suggest" ? randomUUID() : null,
      });
    }
    await tx.insert(mediaReceipts).values({ userId, key, jobId, digest: fingerprint });
    return issued(jobId);
  });
}

// TTS 기동과 재생을 분리해 확인하는 0.4초 음원. 메시지나 말소리가 들어 있지 않다.
function testSound() {
  const rate = 8000;
  const size = 3200;
  const file = Buffer.alloc(44 + 2 * size);
  file.write("RIFF", 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(2 * rate, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(2 * size, 40);
  for (let i = 0; i < size; ++i) {
    file.writeInt16LE(
      Math.round(2000 * Math.sin((2 * Math.PI * 440 * i) / rate) * Math.sin((Math.PI * i) / size)),
      44 + 2 * i,
    );
  }
  return file;
}

function stream(bytes: Buffer, type: string, range: string | null) {
  const headers = new Headers({
    "content-type": type,
    "cache-control": "private, no-store",
    "accept-ranges": "bytes",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-origin",
  });
  const pattern = range?.match(/^bytes=(\d+)-(\d*)$/);
  const start = Number(pattern?.[1] ?? 0);
  const end = Math.min(bytes.length - 1, Number(pattern?.[2] || bytes.length - 1));
  if (range && (!pattern || start > end || !Number.isSafeInteger(start))) {
    headers.set("content-range", "bytes */" + bytes.length);
    return new Response(null, { status: 416, headers });
  }
  if (range) headers.set("content-range", `bytes ${start}-${end}/${bytes.length}`);
  headers.set("content-length", String(end + 1 - start));
  return new Response(new Uint8Array(bytes.subarray(start, end + 1)), { status: range ? 206 : 200, headers });
}

export async function handleMedia(
  request: Request,
  path: string,
  db: Database,
  p: Principal,
  background?: (promise: Promise<unknown>) => void,
): Promise<Response | null> {
  const { userId } = p;
  if (
    (p.realm !== "prod" && (p.realm !== "dev" || process.env.NODE_ENV === "production")) ||
    p.scope !== "member" ||
    !userId
  )
    return null;
  const match = path.match(/^\/rooms\/([a-f0-9-]+)\/(media|album)$/i);
  if (match && z.uuid().safeParse(match[1]).success) {
    const roomId = match[1];
    if (match[2] === "media" && request.method === "POST") {
      const data = command.parse(await request.json());
      const key = z.uuid().parse(request.headers.get("idempotency-key"));
      if (p.realm === "prod") {
        if (!background) return unavailable();
        return requestLiveMedia(db, p, userId, roomId, key, data, background);
      }
      return requestMedia(db, p, userId, roomId, key, data);
    }
    if (match[2] === "album" && request.method === "GET") {
      const room = await readRoom(db, userId, roomId);
      if (!room) return unavailable();
      const refs = await db
        .select({ version: mediaJobs.version, mediaRef: mediaJobs.mediaRef })
        .from(mediaJobs)
        .where(
          and(
            eq(mediaJobs.userId, userId),
            eq(mediaJobs.roomId, roomId),
            eq(mediaJobs.kind, "scene"),
            eq(mediaJobs.workVersion, room.versionId),
            eq(mediaJobs.policy, MOBILE_POLICY),
            eq(mediaJobs.state, "done"),
            inArray(
              mediaJobs.version,
              room.messages.map((m) => m.version),
            ),
          ),
        )
        .orderBy(desc(mediaJobs.createdAt));
      return response(200, { items: refs });
    }
  }
  const resource = path.match(/^\/(jobs|media)\/([a-f0-9-]+)$/i);
  if (!resource || !z.uuid().safeParse(resource[2]).success || request.method !== "GET") return null;
  const binary = resource[1] === "media";
  const [job] = await db
    .select()
    .from(mediaJobs)
    .where(and(eq(mediaJobs.userId, userId), eq(binary ? mediaJobs.mediaRef : mediaJobs.id, resource[2])));
  if (!job || !(await visible(db, userId, job))) return unavailable();
  if (p.realm === "prod") {
    if (job.state !== "done") {
      if (binary) return unavailable();
      const [pending] = await db.select().from(mediaPending).where(eq(mediaPending.jobId, job.id));
      return response(200, { status: pending ? "pending" : "rejected" });
    }
    if (!binary && job.kind !== "suggest") return response(200, { status: "done", mediaRef: job.mediaRef });
    const bytes = await openPayload(db, job);
    if (!bytes || !(await visible(db, userId, job))) return unavailable();
    if (!binary) return response(200, { status: "done", suggestions: JSON.parse(bytes.toString()) });
    return stream(bytes, job.kind === "voice" ? "audio/mpeg" : "image/webp", request.headers.get("range"));
  }
  if (!binary) {
    if (job.state !== "done") return response(200, { status: job.state });
    return response(200, {
      status: job.state,
      ...(job.kind === "suggest"
        ? {
            suggestions: ["그날 이야기를 더 들려줄래?", "같이 걸을까?"],
          }
        : { mediaRef: job.mediaRef }),
    });
  }
  if (job.state !== "done" || !job.mediaRef) return unavailable();
  const sound = job.kind === "voice";
  const bytes = sound ? testSound() : await trialScene();
  if (!(await visible(db, userId, job))) return unavailable();
  return stream(bytes, sound ? "audio/wav" : "image/png", request.headers.get("range"));
}

export function trialScene() {
  if (process.env.NODE_ENV === "production") throw Error("restricted");
  return sharp("public/seed/mobile-trial.svg").resize(300).png().toBuffer();
}
