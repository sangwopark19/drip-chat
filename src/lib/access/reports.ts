import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createHash,
  hkdfSync,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db";
import { evidenceAudit, messageCases } from "@/db/mobile-access";
import { characters, chatRooms, mediaJobs, messages, user } from "@/db/schema";
import { REPORT_REASONS } from "@/lib/moderation-options";
import type { Executor } from "@/lib/points";
import { notBlockedWork } from "./blocks";
import { projectedText, readRoom } from "./rooms";
import { openPayload } from "./media-live";
import { activeAccount, MOBILE_POLICY } from "./works";

export function reportKey(purpose: "seal" | "proof" | "block" = "seal") {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("missing_evidence_key");
  return Buffer.from(hkdfSync("sha256", secret, "areun/v1", "case/" + purpose, 32));
}

export const reportInput = z
  .strictObject({
    target: z.strictObject({
      kind: z.enum(["message", "image"]),
      id: z.string().min(1).max(128),
      version: z.string().min(1).max(128),
    }),
    selectedIds: z.array(z.string().min(1).max(128)).max(10),
    reason: z.enum(REPORT_REASONS.map((r) => r.value)),
    detail: z.string().trim().max(500).optional(),
    previewProof: z
      .string()
      .regex(/^\d{13}\.[a-zA-Z0-9_-]{43}$/)
      .optional(),
  })
  .refine(
    ({ target, selectedIds, reason, detail }) =>
      (target.kind !== "image" ||
        (!selectedIds.length && z.uuid().safeParse(target.id).success && /^[a-f0-9]{64}$/.test(target.version))) &&
      (reason !== "other" || !!detail) &&
      !selectedIds.includes(target.id) &&
      selectedIds.length === new Set(selectedIds).size,
  );

type Input = z.infer<typeof reportInput>;
type Channel = { kind: "app"; local?: boolean } | { kind: "web"; canSeeAdult: boolean };
type Item = { id: string; role: string; text: string };
type ReportResult = { items: Item[]; previewProof: string } | { reportId: string; duplicated: boolean } | null;
type Evidence = { items: Item[]; detail: string; image?: { format: "webp" | "png"; bytes: string } };
const signature = (data: unknown) =>
  createHmac("sha256", reportKey("proof")).update(JSON.stringify(data)).digest("base64url");

function evidenceKey(version?: string) {
  const raw = process.env.MOBILE_EVIDENCE_KEYS;
  if (version === "v1" || (!raw && !version)) return { version: "v1", key: reportKey() };
  const name = z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,32}$/)
    .refine((v) => v !== "v1");
  const ring = z
    .strictObject({ active: name, keys: z.record(name, z.string().regex(/^[a-f0-9]{64}$/i)) })
    .parse(JSON.parse(raw ?? "{}"));
  const selected = version ?? ring.active;
  if (!Object.hasOwn(ring.keys, selected)) throw Error("unknown_evidence_key");
  return { version: selected, key: Buffer.from(ring.keys[selected], "hex") };
}

function seal(id: string, evidence: Evidence) {
  const { version, key } = evidenceKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(id));
  const body = Buffer.concat([cipher.update(JSON.stringify(evidence), "utf8"), cipher.final()]);
  return version + "." + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

function unseal(id: string, data: string): Evidence {
  const [version, payload] = data.split(".");
  const bytes = Buffer.from(payload, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", evidenceKey(version).key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
}

// 클라이언트는 이미지 바이트나 주소를 제출하지 않는다. 화면에서 본 바이트와 서버 보관본을 대조한다.
async function selectedImage(db: Executor, userId: string, input: Input, channel: Channel) {
  if (channel.kind !== "app") return null;
  const [job] = await db
    .select()
    .from(mediaJobs)
    .where(
      and(
        eq(mediaJobs.userId, userId),
        eq(mediaJobs.mediaRef, input.target.id),
        eq(mediaJobs.kind, "scene"),
        eq(mediaJobs.state, "done"),
        eq(mediaJobs.policy, MOBILE_POLICY),
      ),
    )
    .for("share");
  if (!job) return null;
  const room = await readRoom(db, userId, job.roomId);
  if (
    !room ||
    room.versionId !== job.workVersion ||
    !room.messages.some((m) => m.role === "assistant" && m.id === job.messageId && m.version === job.version)
  )
    return null;
  const local = channel.local && process.env.NODE_ENV !== "production";
  const bytes = local ? await (await import("./media")).trialScene() : await openPayload(db, job);
  if (!bytes || bytes.length > 2_800_000 || createHash("sha256").update(bytes).digest("hex") !== input.target.version)
    return null;
  const version = signature(["scene", job.id, job.version, job.workVersion, input.target.version]);
  const evidence: Evidence = {
    items: [],
    detail: input.detail ?? "",
    image: { format: local ? "png" : "webp", bytes: bytes.toString("base64") },
  };
  return { version, binding: version, evidence };
}

async function selected(db: Executor, userId: string, input: Input, channel: Channel) {
  if (input.target.kind === "image") return selectedImage(db, userId, input, channel);
  const ids = [input.target.id, ...input.selectedIds];
  const matches = await db
    .select({
      id: messages.id,
      room: chatRooms.id,
      role: messages.role,
      text: messages.content,
      createdAt: messages.createdAt,
      editedAt: messages.editedAt,
    })
    .from(messages)
    .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(
      and(
        inArray(messages.id, ids),
        eq(chatRooms.userId, userId),
        activeAccount(userId),
        notBlockedWork(userId),
        channel.kind === "web" && channel.canSeeAdult ? undefined : eq(characters.isAdult, false),
      ),
    )
    .for("share");
  const rows = ids.map((id) => matches.find((m) => m.id === id));
  const target = rows[0];
  if (!target || target.role !== "assistant" || rows.some((m) => !m || m.room !== target.room)) return null;
  if (channel.kind === "app") {
    const room = await readRoom(db, userId, target.room);
    if (!room || room.messages.find((m) => m.id === target.id)?.version !== input.target.version) return null;
    if (ids.some((id) => !room.messages.some((m) => m.id === id))) return null;
  }
  return {
    version: signature(target),
    binding: signature(rows),
    evidence: {
      items: rows.map((row) => ({
        id: row!.id,
        role: row!.role,
        text: channel.kind === "app" ? projectedText(row!.role, row!.text) : row!.text,
      })),
      detail: input.detail ?? "",
    },
  };
}

/** 미리보기는 사건을 만들지 않는다. 확인한 사유와 선택 순서, 제출자, 표시본 모두에 서명한다. */
export function reviewMessageReport(
  db: Database,
  userId: string,
  command: Input,
  channel: Channel,
): Promise<ReportResult> {
  return db.transaction(async (tx) => {
    const input = reportInput.parse(command);
    const shown = await selected(tx, userId, input, channel);
    if (!shown) return null;
    const { target, reason, selectedIds, previewProof } = input;
    const expires = previewProof ? Number(previewProof.split(".")[0]) : Date.now() + 300_000;
    const proof =
      expires +
      "." +
      signature([userId, channel.kind, target, selectedIds, reason, shown.evidence.detail, shown.binding, expires]);
    if (!previewProof) return { items: shown.evidence.items, previewProof: proof };
    if (
      Date.now() >= expires ||
      proof.length !== previewProof.length ||
      !timingSafeEqual(Buffer.from(proof), Buffer.from(previewProof))
    )
      return null;
    const id = randomUUID();
    const targetKey = target.kind === "image" ? "scene:" + target.id : target.id;
    const [created] = await tx
      .insert(messageCases)
      .values({
        id,
        userId,
        target: targetKey,
        reason,
        version: shown.version,
        sealed: seal(id, shown.evidence),
      })
      .onConflictDoNothing()
      .returning({ reportId: messageCases.id });
    if (created) return { ...created, duplicated: false };
    const [existing] = await tx
      .select({ reportId: messageCases.id })
      .from(messageCases)
      .where(
        and(
          eq(messageCases.userId, userId),
          eq(messageCases.target, targetKey),
          eq(messageCases.version, shown.version),
        ),
      );
    return existing ? { ...existing, duplicated: true } : null;
  });
}

async function admin(db: Executor, id: string) {
  const [actor] = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, id), eq(user.role, "admin"), activeAccount(id)));
  return !!actor;
}

export async function openCases(db: Database, actor: string) {
  if (!(await admin(db, actor))) return [];
  return db
    .select({
      id: messageCases.id,
      reason: messageCases.reason,
      image: sql<boolean>`${messageCases.target} like 'scene:%'`,
      assigned: messageCases.assignee,
      createdAt: messageCases.createdAt,
    })
    .from(messageCases)
    .where(isNull(messageCases.closedAt))
    .orderBy(desc(messageCases.createdAt));
}

/** 암호문은 서버에만 두고 동일 트랜잭션에서 배정과 열람·종료를 감사한다. */
export function manageCase(db: Database, actor: string, caseRef: string, action: "claim" | "read" | "close") {
  return db.transaction(async (tx) => {
    if (!(await admin(tx, actor)) || !z.uuid().safeParse(caseRef).success) return null;
    const [row] = await tx
      .select()
      .from(messageCases)
      .where(and(eq(messageCases.id, caseRef), isNull(messageCases.closedAt)))
      .for("update");
    if (!row?.sealed || (row.assignee !== actor && (row.assignee || action !== "claim"))) return null;
    await tx.insert(evidenceAudit).values({ actor, caseRef, action });
    if (action === "read") return unseal(caseRef, row.sealed);
    const patch = action === "claim" ? { assignee: actor } : { sealed: null, closedAt: new Date() };
    await tx.update(messageCases).set(patch).where(eq(messageCases.id, caseRef));
    return true;
  });
}

// 종결·이관과 같은 행을 잠그고, 복호화한 내용은 관리 화면이나 감사 기록에 싣지 않는다.
export async function rotateEvidence(db: Database, actor: string) {
  return db.transaction(async (tx) => {
    if (!(await admin(tx, actor)) || !process.env.MOBILE_EVIDENCE_KEYS) return 0;
    const { version } = evidenceKey();
    const rows = await tx
      .select()
      .from(messageCases)
      .where(and(isNull(messageCases.closedAt), sql`split_part(${messageCases.sealed}, '.', 1) <> ${version}`))
      .limit(50)
      .for("update", { skipLocked: true });
    for (const row of rows) {
      if (!row.sealed) throw Error("missing_evidence");
      const sealed = seal(row.id, unseal(row.id, row.sealed));
      await tx.update(messageCases).set({ sealed }).where(eq(messageCases.id, row.id));
      await tx.insert(evidenceAudit).values({ actor, caseRef: row.id, action: "rotate" });
    }
    return rows.length;
  });
}
