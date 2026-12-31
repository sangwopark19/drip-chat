import "server-only";
import { attachArt } from "@/lib/access/reviewed-art";
import { createHmac, randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Turn } from "@areun/mobile-contracts";
import { db } from "@/db";
import {
  aiModels,
  roomClassifications,
  mobileControls,
  chatGenerations,
  chatRooms,
  workVersions,
  characters,
  consentHeads,
  deliveries,
  messages,
  turnCommands,
  user,
} from "@/db/schema";
import { approveMessage, authorizeRoom, readRoom } from "@/lib/access";
import { expireStaleGenerations, getGeneration } from "@/lib/chat/generation";
import { finishGeneration, reserveChatCharge } from "@/lib/chat/charge-recovery";
import { freeRepliesUsed } from "@/lib/free-replies";
import { checkBadges } from "@/lib/badges";
import { attendanceRules } from "@/lib/settings";
import { attendByTurn } from "./attendance";
import { messageCost } from "@/lib/chat/pricing";
import { settleReplyCharge } from "@/lib/chat/reply-charge";
import { projectedText } from "@/lib/access/rooms";
import { templateShowsImages } from "@/lib/system-template";
import { fillPlaceholders } from "@/lib/chat-format";
import { parseCommand, type CommandRef } from "@/lib/chat-commands";
import { mobileTurnContext } from "./turn-context";
import { roomBodyImages } from "./room-images";
import { approvedIllustrations, selectedScene } from "./reader-scene";
import { statusWindowTag, type StatusWindowValues } from "@/lib/status-window";
import { statusWindowReserveTokens, usageWithoutStatusWindow } from "@/lib/ai/status-window-budget";
import { CONTINUE_STORY_TURN } from "@/lib/chat/memory-text";
import { refreshMemoryBook } from "@/lib/chat/memory";
import { aiPolicy, chatModelAllowed, chatModelId } from "./ai-policy";
import { liveProvider } from "./live-provider";
import { liveAiAvailable } from "./web-ai";
import { recordUsage } from "@/lib/ai/usage";
import { resolvePersona } from "@/lib/chat/context";
import { mobileHistory, memoryStatus } from "./memory-pass";
import { activePasses } from "@/lib/passes";
import { rateLimit } from "@/lib/rate-limit";
import { kstDay, type Executor } from "@/lib/points";
import { mobileGate } from "./auth/consent";
import { lockFamily, type Principal } from "./auth/session";
import { reserveCall, settleCall } from "./budget";
import { classify, checkedText } from "./safety";
import { appendMobileStatus, mobileStatusConfig, mobileStatusRule, splitMobileStatus } from "./status-window";

export class TurnError extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code);
  }
}
type Prompt = {
  /** 제작 테스트에만 쓴다. 실제 앱 대화의 가격 및 출력 상한은 바꾸지 않는다. */
  preview?: { multiplier: number; short: boolean };
  work?: string;
  status?: { rule: string; current: string; reserve: number };
  persona?: string;
  text: string;
  name: string;
  memory: string;
  history: { role: string; text: string }[];
};
export interface LocalProvider {
  generate: (input: Prompt) => AsyncIterable<string>;
  check: (raw: string) => Promise<boolean>;
}
export const mockProvider: LocalProvider = {
  async *generate({ memory, status }) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    yield memory ? "응, 기억해. " : "반가워. ";
    await new Promise((resolve) => setTimeout(resolve, 850));
    yield memory || "오늘은 어떤 이야기를 해 볼까?";
    if (status) {
      // 개발용 모의 모델에서도 웹과 같은 경험치 증가와 간편 호감도 반영을 확인한다.
      yield "\n" + status.current
        .replace(/경험치="(\d+)"/, (_, value) => `경험치="${Number(value) + 25}"`)
        .replace(/호감도="(\d+)"/, (_, value) => `호감도="${Math.min(100, Number(value) + 1)}"`);
    }
  },
  async check() {
    return false;
  },
};
async function mobileModel(tx: Executor, id = chatModelId()) {
  if (!id || !chatModelAllowed(id)) return null;
  const [model] = await tx
    .select()
    .from(aiModels)
    .where(and(eq(aiModels.enabled, true), eq(aiModels.id, id)));
  if (!model || model.cost <= 0 || (model.earlyUntil && model.earlyUntil > new Date())) return null;
  return model;
}
async function quote(
  tx: Executor,
  userId: string,
  model: NonNullable<Awaited<ReturnType<typeof mobileModel>>>,
  freeReply = false,
) {
  const now = new Date();
  const passes = await activePasses(userId, now, tx);
  return messageCost({
    model,
    thinking: "low",
    multiplier: 1,
    noteExtended: false,
    memoryChunks: 0,
    unlimitedPass: passes.some((p) => p.kind === "unlimited" && p.startsAt <= now),
    freeReply,
  });
}
export async function mobilePrice(userId: string) {
  const model = await mobileModel(db);
  return model ? (await quote(db, userId, model)).total : null;
}
const consent = (userId: string) => and(eq(consentHeads.userId, userId), eq(consentHeads.topic, "chat_memory"));
const command = (userId: string, key: string) => and(eq(turnCommands.userId, userId), eq(turnCommands.key, key));

type Platform = Principal["platform"];

export async function commandStatus(userId: string, key: string, platform: Platform) {
  const [row] = await db.select().from(turnCommands).where(command(userId, key));
  if (!row || !(await authorizeRoom(db, userId, row.roomId))) return null;
  return turnStatus(userId, row.roomId, row.generationId, platform);
}
export async function turnStatus(userId: string, roomId: string, generationId: string, platform: Platform) {
  const [row] = await db
    .select({
      status: chatGenerations.status,
      receipt: turnCommands.receipt,
      refunded: chatGenerations.refunded,
      messageId: chatGenerations.messageId,
      safe: sql<string>`case when ${chatGenerations.status}='streaming' then ${chatGenerations.text} else '' end`,
    })
    .from(turnCommands)
    .innerJoin(
      chatGenerations,
      and(
        eq(chatGenerations.id, turnCommands.generationId),
        eq(chatGenerations.createdAt, turnCommands.createdAt),
        eq(chatGenerations.roomId, roomId),
      ),
    )
    .where(
      and(
        eq(turnCommands.roomId, roomId),
        eq(turnCommands.userId, userId),
        eq(turnCommands.generationId, generationId),
      ),
    );
  if (!row || !(await authorizeRoom(db, userId, roomId))) return null;
  const { safe, ...state } = row;
  const text = safe && classify(safe) === "allow" && !(await mobileGate(db, userId, "chat_memory", platform)) ? safe : "";
  return { ...state, generationId, safeRev: text.length, ...(text ? { text } : {}), clear: state.status === "failed" };
}

export async function startTurn(
  p: Principal,
  roomId: string,
  key: string,
  input: Turn,
  secret: Buffer,
  override?: LocalProvider,
) {
  const { userId } = p;
  const policy = p.realm === "prod" && (await liveAiAvailable()) ? aiPolicy() : null;
  if (
    !userId ||
    p.scope !== "member" ||
    (p.realm === "dev" ? process.env.NODE_ENV === "production" : !policy || !!override)
  )
    throw new TurnError(403, "restricted");
  const { generationId } = input;
  const message = input.kind === "submit" ? input.message : undefined;
  const instruction = message?.text ?? (input.kind === "regenerate" ? (input.direction ?? "") : "이야기를 이어 줘.");
  const mac = createHmac("sha256", secret)
    .update(JSON.stringify([roomId, input]))
    .digest("hex");
  const opened = await authorizeRoom(db, userId, roomId);
  if (!opened) throw new TurnError(404, "unavailable");
  await expireStaleGenerations(roomId);
  // 그날 첫 대화면 차감 전에 출석부터 인정한다. 거절할 것이 분명한 요청(재전송, 바뀐 방, 금지 입력, 겹친 단축어, 동의 없음)은 출석으로 세지 않는다.
  const day = kstDay();
  const rules = await attendanceRules(day);
  const [sent] = await db.select({ key: turnCommands.key }).from(turnCommands).where(command(userId, key));
  const commands = message?.text.includes("/") ? (await readRoom(db, userId, roomId))?.commands : undefined;
  const counts =
    !opened.adminTest &&
    !sent &&
    !(message && parseCommand(message.text, commands).multiple) &&
    opened.seq === input.contextRev &&
    classify(instruction) !== "deny" &&
    !(await mobileGate(db, userId, "chat_memory", p.platform));
  const { attended, record } = counts ? await attendByTurn(userId, rules, day) : { attended: false, record: null };
  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('areun.chat-charge'))`);
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    if (!(await lockFamily(tx, p))) throw new TurnError(401, "expired");
    const [prev] = await tx.select().from(turnCommands).where(command(userId, key));
    if (prev) {
      if (prev.mac !== mac) throw new TurnError(409, "key_conflict");
      return null;
    }
    const gate = await mobileGate(tx, userId, "chat_memory", p.platform);
    if (gate) throw new TurnError(403, gate);
    const [head] = await tx.select().from(consentHeads).where(consent(userId));
    if (classify(instruction) === "deny") throw new TurnError(422, "unsafe_input");
    await tx.select({ id: chatRooms.id }).from(chatRooms).where(eq(chatRooms.id, roomId)).for("update");
    const room = await readRoom(tx, userId, roomId, undefined, input.kind === "regenerate" ? input.target : undefined);
    if (!room) throw new TurnError(404, "unavailable");
    if (message && parseCommand(message.text, room.commands).multiple) throw new TurnError(400, "invalid_input");
    if (room.seq !== input.contextRev) throw new TurnError(409, "stale");
    if (!(await rateLimit("chat:" + userId, 20, 60, 1, tx))) throw new TurnError(429, "rate_limited");
    if (input.kind === "regenerate") {
      const [last] = await tx
        .select({ id: messages.id, role: messages.role })
        .from(messages)
        .where(eq(messages.roomId, roomId))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(1);
      if (last?.id !== input.target || last.role !== "assistant" || room.messages.at(-1)?.id !== last.id)
        throw new TurnError(409, "stale");
    }
    if (message) {
      const [used] = await tx.select({ id: messages.id }).from(messages).where(eq(messages.id, message.id));
      if (used) throw new TurnError(409, "key_conflict");
    }
    const messageId = input.kind === "regenerate" ? input.target : randomUUID();
    const [claimed] = await tx
      .insert(chatGenerations)
      .values({ id: generationId, roomId, kind: input.kind, messageId, status: "streaming", withImage: false })
      .onConflictDoNothing()
      .returning({ id: chatGenerations.id });
    if (!claimed) throw new TurnError(409, "busy");
    const [receipt] = await tx
      .insert(turnCommands)
      .values({ userId, key, mac, roomId, generationId })
      .onConflictDoNothing()
      .returning({ key: turnCommands.key });
    if (!receipt) throw new TurnError(409, "key_conflict");
    // 화면이 무료 답변을 골랐으면 관리자가 정한 모델로, 아니면 앱의 기본 모델로 답한다.
    const wanted = input.freeReply ? rules.free?.modelId ?? null : undefined;
    const model = await mobileModel(tx, wanted);
    if (!model || (policy && !Object.hasOwn(policy.recipients.chat_memory, model.id)))
      throw input.freeReply ? new TurnError(409, "free_reply_gone") : new TurnError(503, "unavailable");
    const pass = await memoryStatus(tx, userId, roomId);
    const detailed = !!pass?.active && pass.enabled;
    const free = attended && rules.free?.modelId === model.id ? rules.free : null;
    const price = opened.adminTest ? { base: 0, total: 0, freeReply: false } : await quote(tx, userId, model, !!free && (await freeRepliesUsed(userId, day, tx)) < free.limit);
    // 무료로 보고 보냈는데 남은 횟수가 없으면 말없이 차감하지 않는다.
    if (input.freeReply && !price.freeReply && price.base > 0) throw new TurnError(409, "free_reply_gone");
    const charge = await reserveChatCharge(
      {
        generationId,
        roomId,
        userId,
        characterId: room.workId,
        total: price.total,
        label: "대화",
        bonusOnly: room.nonCommercial,
        freeReply: price.freeReply && free ? { day, ...free } : null,
      },
      tx,
    );
    return { room, model, messageId, charge, detailed, consentSeq: head?.seq ?? 0 };
  });
  if (!claim) return { generationId, duplicate: true, complete: null };

  const { room, model, messageId, charge, consentSeq } = claim;
  const stillAllowed = async (tx: Executor) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, room.workId)).for("share");
    await tx.select({ id: workVersions.id }).from(workVersions).where(eq(workVersions.id, room.versionId)).for("share");
    const [head] = await tx.select().from(consentHeads).where(consent(userId));
    const current = await authorizeRoom(tx, userId, roomId);
    const [control] = await tx
      .select({ enabled: mobileControls.turns })
      .from(mobileControls)
      .where(eq(mobileControls.platform, p.platform));
    if (
      !current ||
      control?.enabled === false ||
      current.activeGeneration !== generationId ||
      current.versionId !== room.versionId ||
      current.seq !== room.seq ||
      (head?.seq ?? 0) !== consentSeq ||
      (await mobileGate(tx, userId, "chat_memory", p.platform)) ||
      !(await lockFamily(tx, p))
    )
      throw Error("restricted");
  };
  const run = async () => {
    const scope = { userId, roomId, characterId: room.workId, messageId };
    const beforeSend = () =>
      db.transaction(async (tx) => {
        await stillAllowed(tx);
        if (claim.detailed) {
          const pass = await memoryStatus(tx, userId, roomId);
          if (!pass?.active || !pass.enabled) throw Error("restricted");
        }
        const [gen] = await tx
          .select({ stop: chatGenerations.stopRequested })
          .from(chatGenerations)
          .where(eq(chatGenerations.id, generationId));
        if (!gen || gen.stop) throw Error("stop");
      });
    const live = policy ? liveProvider(policy, model, generationId, scope, beforeSend) : null;
    const provider = live?.provider ?? override ?? mockProvider;
    let usage: { chargedDrips: number; paidDrips: number } | undefined;
    let settled: typeof usage;
    try {
      const [record] = await db.select().from(chatRooms).where(eq(chatRooms.id, roomId));
      const persona = await resolvePersona(record);
      const [approved] = await db
        .select({ source: workVersions.source, key: roomClassifications.scenarioKey })
        .from(workVersions)
        .innerJoin(roomClassifications, eq(roomClassifications.roomId, roomId))
        .where(and(eq(workVersions.id, room.versionId), eq(workVersions.active, true)));
      if (!approved) throw Error("restricted");
      const source = approved.source;
      const { name } = source;
      const status = room.statusWindow;
      const config = status && mobileStatusConfig(source.chatSettings);
      const fill = (text: string) => fillPlaceholders(text, { char: name, user: persona.name });
      const scene = selectedScene(source.scenarios, approved.key);
      if (policy && !scene) throw Error("restricted");
      const prior = room.messages.filter(m => m.id !== messageId).map(({ role, text }) => ({ role, text }));
      const history = mobileHistory(
        prior,
        input.kind === "continue" ? CONTINUE_STORY_TURN : (message?.text ?? ""),
        claim.detailed,
      );
      // 다시 생성은 직전 본인 입력에 기록한 명령으로만 처리한다. 같은 이름으로 새로 만든 지시는 빌리지 않는다.
      const last = room.messages.at(-2);
      const retry = input.kind === "regenerate" && last?.role === "user" ? last : undefined;
      let recorded: CommandRef | null | undefined;
      if (retry) {
        const [row] = await db.select({ meta: messages.meta }).from(messages)
          .where(and(eq(messages.id, retry.id), eq(messages.roomId, roomId), eq(messages.content, retry.text)));
        recorded = row?.meta?.command ?? null;
      }
      const illustrations = approvedIllustrations(record.imagesEnabled && templateShowsImages(source.systemTemplate) ? await attachArt(db, room.versionId, source.creatorId, source.images) : [], source.cast);
      const resultContext = mobileTurnContext({
        source, scene, user: persona.name, text: retry?.text ?? instruction,
        history: retry ? history.slice(0, -1) : history, recorded,
        roomLimit: record.lorebookLimit, fromStart: prior.length === history.length,
        assets: illustrations.assets?.map(({ code, emotion }) => ({ code, emotion })),
      });
      const prompt = {
        work: resultContext.work,
        ...(config && status && { status: {
          rule: mobileStatusRule(config, fill),
          current: statusWindowTag(status.display, status.values),
          reserve: statusWindowReserveTokens(model.id, config),
        } }),
        persona: persona.description,
        name: persona.name,
        memory: room.memory,
        text: retry ? [resultContext.text, instruction].filter(Boolean).join("\n") : resultContext.text,
        history: retry ? history.slice(0, -1) : history,
      };
      const context = [persona.name, persona.description, room.memory, prompt.text, ...prompt.history.map((m) => m.text)];
      if (context.some((t) => classify(t) === "deny") || Buffer.byteLength(JSON.stringify(prompt)) > 128000)
        throw Error("policy");
      async function allow(kind: "chat" | "check") {
        if (!(await reserveCall({ pool: "trial", key: kind + generationId, generation: generationId, kind, upper: 0 })))
          throw Error("budget_closed");
        await db.transaction(stillAllowed);
      }
      if (!live) await allow("chat");
      const stream = provider.generate(prompt);
      let changes: StatusWindowValues | undefined;
      const output = await checkedText(
        config && status ? splitMobileStatus(stream, status.display, values => { changes = values; }) : stream,
        async (raw) => {
          if (live)
            return provider.check(
              JSON.stringify({ input: instruction, previous: prompt.history.slice(-2), output: raw }),
            );
          await allow("check");
          const allowed = await provider.check(raw);
          await settleCall("check" + generationId, 0);
          return allowed;
        },
        async (safe) => {
          return db.transaction(async (tx) => {
            await stillAllowed(tx);
            const [row] = await tx
              .update(chatGenerations)
              .set({ text: safe })
              .where(
                and(
                  eq(chatGenerations.id, generationId),
                  eq(chatGenerations.roomId, roomId),
                  eq(chatGenerations.status, "streaming"),
                  eq(chatGenerations.stopRequested, false),
                ),
              )
              .returning({ id: chatGenerations.id });
            return !!row;
          });
        },
        classify(instruction) === "hold" || context.some((t) => classify(t) === "hold"),
      );
      if (!live) await settleCall("chat" + generationId, 0);
      if (!output.text.trim()) throw Error("empty");
      const generation = await getGeneration(roomId, generationId);
      const stopped = output.stopped || !!generation?.stopRequested;
      const text = stopped ? (generation?.text ?? "") : output.text;
      if (!text.trim()) throw Error("empty");
      // 진행 중인 답변과 정산은 평문만 사용한다. 중단·잘림은 일부 거래나 보상을 저장하지 않는다.
      const content = stopped || live?.stats.truncated ? text : appendMobileStatus(text, status, changes);
      const result = await finishGeneration(
        charge,
        { status: stopped ? "stopped" : "done", text },
        async (tx, prepaid) => {
          await stillAllowed(tx);
          const [final] = await tx.select().from(chatGenerations).where(eq(chatGenerations.id, generationId));
          if (!stopped && final.stopRequested) throw Error("stop");
          const reply = await settleReplyCharge(tx, {
            userId,
            characterId: room.workId,
            modelId: model.id,
            fixed: { length: 0, thinking: 0 },
            text,
            prepaid,
            truncated: !stopped && !!live?.stats.truncated,
            images: roomBodyImages(illustrations.assets),
            speakerMarkers: true,
            speakerRoster: resultContext.speakers.map(name => ({ name })),
            usage: stopped ? undefined : usageWithoutStatusWindow(live?.stats.usage, content, model.id, config),
            label: "대화",
          });
          const at = Date.now();
          if (message) {
            await tx
              .insert(messages)
              .values({
                id: message.id, roomId, role: "user", readerSubmit: !opened.adminTest, content: message.text, createdAt: new Date(at),
                ...(resultContext.command && { meta: { command: resultContext.command } }),
              });
            if (!(await approveMessage(tx, roomId, message.id, message.text))) throw Error("policy");
          }
          if (input.kind === "regenerate") {
            const target = and(eq(messages.id, messageId), eq(messages.roomId, roomId), eq(messages.role, "assistant"));
            const [prior] = await tx.select().from(messages).where(target).for("update");
            if (!prior || projectedText(prior.role, prior.content) !== room.messages.at(-1)?.text) throw Error("stale");
            const variants = prior.variants.length ? prior.variants : [prior.content];
            await tx
              .update(messages)
              .set({
                content,
                variants: [...variants, content],
                modelId: model.id,
                cost: prior.cost + reply.cost,
                paidCost: prior.paidCost + reply.paid,
                attachments: [],
                meta: {},
                audio: null,
                appliedMemoryIds: [],
              })
              .where(target);
          } else {
            await tx.insert(messages).values({
              id: messageId,
              roomId,
              role: "assistant",
              readerSubmit:
                !opened.adminTest && input.kind === "submit" && !stopped && !reply.receipt.refunded && reply.receipt.freeReply !== "returned",
              content,
              variants: [content],
              cost: reply.cost,
              paidCost: reply.paid,
              modelId: model.id,
              createdAt: new Date(at + 1),
            });
          }
          if (!(await approveMessage(tx, roomId, messageId, content))) throw Error("policy");
          await tx
            .update(chatRooms)
            .set({
              lastMessageAt: new Date(at + 1),
              messageCount: sql`(select count(*)::int from ${messages} where ${messages.roomId}=${roomId})`,
            })
            .where(eq(chatRooms.id, roomId));
          settled = { chargedDrips: reply.cost, paidDrips: reply.paid };
          const r = reply.receipt;
          await tx
            .update(turnCommands)
            .set({
              receipt: {
                base: r.base,
                extra: r.output + r.thinking,
                returned: r.refunded,
                net: reply.cost,
                ...(r.freeReply && { free: r.freeReply }),
              },
            })
            .where(command(userId, key));
          if (!stopped)
            await tx.insert(deliveries).values({
              userId,
              key: "done:" + generationId,
              kind: "reply",
              roomId,
              install: p.install,
              family: p.familyId,
              readSeq: room.seq + 1,
              due: new Date(at + 5000),
              expires: new Date(at + 86400000),
            });
          return r;
        },
        { userMessageId: message?.id },
      );
      if (result?.receipt) usage = settled;
      if (usage && live && !stopped && !live.stats.truncated) {
        // 기억 갱신은 완료된 답변과 독립적이다. 승인된 동일 방 자료만 새로 읽는다.
        try {
          const [fresh] = await db.select().from(chatRooms).where(eq(chatRooms.id, roomId));
          if (fresh && fresh.eventSeq === room.seq + 1)
            await refreshMemoryBook(fresh, { user: persona.name, char: name }, false, {
              versionId: room.versionId,
              consentSeq,
              principal: p,
            });
        } catch {
          console.warn("[mobile] memory_deferred");
        }
      }
    } catch {
      // COMMIT 응답이 유실돼도 이미 커밋된 완료 상태와 예약은 다시 쓰지 않는다.
      await finishGeneration(charge, { status: "failed", text: "" });
    } finally {
      if (live?.stats.started)
        await recordUsage({
          ...scope,
          kind: input.kind === "regenerate" ? "regenerate" : "chat",
          modelId: model.id,
          ...live.stats.charge,
          ...usage,
          ok: !!usage,
          note: live.stats.charge ? "" : "unconfirmed",
        });
    }
    if (record) await checkBadges(userId, "checkin");
    return turnStatus(userId, roomId, generationId, p.platform);
  };
  return { generationId, duplicate: false, complete: run() };
}
