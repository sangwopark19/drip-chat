import "server-only";
import { catalog, withTalking } from "@/lib/access/catalog";
import { appCover, uploadCover } from "@/lib/access/covers";
import { handleCommunity } from "@/lib/access/community";
import { changeMemory, memoryChange, memoryStatus } from "./memory-pass";
import { controls } from "./controls";
import { pushRoute } from "./push";
import { handleMedia, handleSafety, handleStudio } from "@/lib/access";
import { handleStudioAi } from "./studio-ai";
import { handleStore } from "@/lib/store/handler";
import { createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { generationId, positionUpdate, recent, roomRemoval, turn } from "@areun/mobile-contracts";
import { db, runReview, inReview } from "@/db";
import { reviewDb, isReviewAccount } from "@/lib/store/review";
import { reviewRequest } from "./review-scope";
import { handleMobileAuth, mobileGate, mobilePrincipal } from "./auth";
import type { Principal } from "./auth/session";
import { serverConfig } from "./environment";
import { authorizeRoom, deleteRooms, handleStart, readRoom, recentRooms, savePosition } from "@/lib/access";
import { response } from "@/lib/access/start";
import { expireStaleGenerations, requestStop } from "@/lib/chat/generation";
import { FreeReplyGoneError } from "@/lib/free-replies";
import { InsufficientPointsError } from "@/lib/points";
import { mobileAttendance } from "./attendance";
import { commandStatus, mobilePrice, startTurn, turnStatus, TurnError } from "./turns";

const unavailable = () => response(404, "unavailable");
const ok = (data: unknown) => response(200, data);
const inputError = () => response(400, "invalid_input");
const recovery = /^\/(?:push\/unsubscribe|auth\/revoke|withdrawal|me\/withdrawal|purchases\/sync)$/;
export function versionGate(build: number, min: number, available: number | null, path: string) {
  return !recovery.test(path) && available !== null && available >= min && build < min;
}

type Background = (promise: Promise<unknown>) => void;
export async function mobileRequest(request: Request, background: Background) {
  try {
    const config = await serverConfig(request.headers.get("host"));
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret || secret.length < 32) return unavailable();
    const url = new URL(request.url);
    const path = url.pathname.slice("/api/mobile/v1".length);
    if (
      !url.pathname.startsWith("/api/mobile/v1/") ||
      !/^\/[a-zA-Z0-9_/-]+$/.test(path) ||
      path.includes("//") ||
      request.headers.has("next-action") ||
      url.search
    )
      return unavailable();
    if (request.headers.get("x-contract") !== "1" || !/^\d{1,9}$/.test(request.headers.get("x-app-build") ?? ""))
      return inputError();
    if (versionGate(Number(request.headers.get("x-app-build")), 1, 1, path)) return response(426, "upgrade_required");
    const method = request.method;
    if (config.realm === "prod" && (request.headers.get("x-app-id") !== config.appId ||
      !/^([1-9]\d{0,8})$/.test(request.headers.get("x-app-build") ?? "") ||
      (request.headers.has("origin") && request.headers.get("origin") !== "https://" + config.host))) return unavailable();
    const maxBytes = path === "/studio/covers" ? 2_800_000 :
      path.startsWith("/studio/drafts/") || path === "/studio/preview" ? 2 * 1024 * 1024 :
      path === "/studio/generate" || path === "/studio/cast/candidates" ? 1024 * 1024 :
      path === "/studio/transfer" ? 76 * 1024 :
      path === "/purchases/verify" ? 71680 : 16 * 1024;
    const address = (config.realm === "prod" ? "https://" : "http://") + config.host + url.pathname;
    if (method !== "GET" && method !== "DELETE") {
      if (
        request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
        Number(request.headers.get("content-length")) > maxBytes
      )
        return inputError();
      const reader = request.body?.getReader();
      if (!reader) return inputError();
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        bytes += next.value.byteLength;
        if (bytes > maxBytes) {
          await reader.cancel();
          return inputError();
        }
        chunks.push(next.value);
      }
      request = new Request(address, {
        method,
        headers: request.headers,
        body: Buffer.concat(chunks),
        signal: request.signal,
      });
    }
    if (method === "DELETE")
      request = new Request(address, { method, headers: request.headers });
    const serve = async () => {
      if (inReview() && (path === "/auth/start" || path === "/auth/exchange" ||
        (path === "/auth/email" && !process.env.MOBILE_PRELAUNCH_CONFIG) ||
        path.startsWith("/identity/") || path === "/devices/current" || path === "/auth/simulate")) return unavailable();
      const auth = await handleMobileAuth(request, path, db, config.realm);
      if (auth) return auth;
      const p = await mobilePrincipal(request, db, config.realm);
      if (p?.userId && config.realm === "prod" && inReview() !== isReviewAccount(p.userId)) return unavailable();
      if (p) {
        const flags = await controls(p.platform);
        if (versionGate(Number(request.headers.get("x-app-build")), flags.minBuild, flags.availableBuild, path)) return response(426, "upgrade_required");
        if (
          (!flags.turns && method === "POST" && (path.endsWith("/turns") || path === "/studio/preview")) ||
          (!flags.store && path === "/orders" && method === "POST")
        )
          return response(403, "restricted");
      }
      const push = await pushRoute(request, path, p);
      if (push) return push;
      if (!p || p.scope === "withdrawal") return response(401, "expired");
      const { userId, install } = p;
      if (method === "GET" && path === "/works")
        return ok({ items: userId ? await withTalking(db, userId, await catalog(db, userId)) : await catalog(db), nextCursor: null });
      const [, resource, id, op, gid, action, extra] = path.split("/");
      if (method === "GET" && resource === "works" && op === "cover" && gid && !action) return appCover(db, gid, userId ?? undefined, id);
      if (method === "POST" && path === "/studio/covers" && userId) return uploadCover(request, db, p, userId);
      if (method === "GET" && resource === "studio" && id === "covers" && op && !gid && userId) return appCover(db, op, userId);
      if (method === "GET" && resource === "works" && z.uuid().safeParse(id).success && !op) {
        const [work] = await catalog(db, userId ?? undefined, id);
        if (!work) return unavailable();
        return ok(userId ? (await withTalking(db, userId, [work], id))[0] : work);
      }
      if (path === "/rooms" && method === "POST" && userId) {
        const gate = await mobileGate(db, userId, "chat_memory", p.platform);
        if (gate) return response(403, gate);
      }
      const start = await handleStart(request, path, db, p);
      if (start) return start;
      if (!userId) return response(401, "expired");
      const extension =
        (await handleCommunity(request, path, db, p)) ??
        (await handleMedia(request, path, db, p, background)) ??
        (await handleStudioAi(request, path, db, p)) ??
        (await handleStudio(request, path, db, p)) ??
        (await handleSafety(request, path, db, p)) ??
        (await handleStore(request, path, config, secret, p));
      if (extension) return extension;
      if (method === "GET" && path === "/attendance") return ok(await mobileAttendance(userId));
      if (method === "GET" && path === "/rooms") {
        const items = await recentRooms(db, userId, install);
        if (items.length && Number(request.headers.get("x-app-build")) >= 7) {
          const visible = await catalog(db, userId);
          const covers = new Map(visible.map(w => [w.workId, w.coverId]));
          return ok({ ...recent.parse({items:items.map(item => {
            const id = covers.get(item.workId);
            return id ? {...item,art:{workId:item.workId,id}} : item;
          })}), nextCursor:null });
        }
        return ok({ ...recent.parse({ items }), nextCursor: null });
      }
      if (method === "POST" && path === "/rooms/delete") {
        const { ids } = roomRemoval.parse(await request.json());
        const deleted = await db.transaction((tx) => deleteRooms(tx, userId, ids));
        return deleted ? ok({ deleted }) : unavailable();
      }
      if (method === "GET" && resource === "commands" && z.uuid().safeParse(id).success && !op) {
        const result = await commandStatus(userId, id, p.platform);
        return result ? ok(result) : unavailable();
      }
      if (resource !== "rooms" || !z.uuid().safeParse(id).success || extra !== undefined) return unavailable();
      if (!(await authorizeRoom(db, userId, id))) return unavailable();
      if (method === "GET" && (!op || op === "memory" || op === "events") && !gid) {
        await expireStaleGenerations(id);
        const room = await readRoom(db, userId, id, install);
        if (!room) return unavailable();
        if (op === "events") return events([{ name: "reset", data: { seq: room.seq } }]);
        if (op === "memory") return ok({ memory: room.memory, seq: room.seq });
        return ok({ ...room, base: room.adminTest ? 0 : await mobilePrice(userId), memoryPlus: await memoryStatus(db, userId, id) });
      }
      if (method === "PUT" && op === "memory" && !gid) {
        const reason = await changeMemory(p, id, memoryChange.parse(await request.json()));
        if (!reason) return ok({ saved: true });
        return response(reason === "stale" ? 409 : reason === "expired" ? 401 : reason === "unavailable" ? 404 : 403, reason);
      }
      if (method === "PUT" && op === "position" && !gid) {
        const data = positionUpdate.parse(await request.json());
        return (await savePosition(db, userId, id, install, data)) ? ok({ saved: true }) : response(409, "stale");
      }
      if (op !== "turns") return unavailable();
      if (!gid && method === "POST") {
        const input = turn.parse(await request.json());
        const key = z.uuid().parse(request.headers.get("idempotency-key"));
        const result = await startTurn(p, id, key, input, createHmac("sha256", secret).update("turn-v1").digest());
        if (result.complete) background(result.complete);
        if (!result.duplicate && request.headers.get("accept") === "text/event-stream") {
          return streamTurn(request, config.realm, p.platform, userId, id, input.generationId, input.contextRev);
        }
        return response(202, { generationId: input.generationId, duplicate: result.duplicate });
      }
      if (!generationId.safeParse(gid).success) return inputError();
      if (method === "POST" && action === "stop") {
        if (z.strictObject({ generationId }).parse(await request.json()).generationId !== gid) return inputError();
        await requestStop(id, gid);
        return response(202, { stopRequested: true });
      }
      if (method === "GET" && (!action || action === "stream")) {
        const state = await turnStatus(userId, id, gid, p.platform);
        if (!state) return unavailable();
        if (!action) return ok(state);
        return streamTurn(request, config.realm, p.platform, userId, id, gid);
      }
      return unavailable();
    };
    // 공개 전에는 손님 세션도 심사 DB에서만 발급한다. 연결 장애 시 운영 DB로 대체하지 않는다.
    if (config.realm === "prod" && (process.env.MOBILE_PRELAUNCH_CONFIG || await reviewRequest(request, path)))
      return await runReview(await reviewDb(), serve);
    return await serve();
  } catch (error) {
    if (error instanceof TurnError) return response(error.status, error.message);
    if (error instanceof FreeReplyGoneError) return response(409, "free_reply_gone");
    if (error instanceof InsufficientPointsError) return response(422, "insufficient_balance");
    if (error instanceof SyntaxError || error instanceof z.ZodError) return inputError();
    return Response.json(
      { v: 1, requestId: randomUUID(), error: { code: "temporary", retryable: true } },
      { status: 503, headers: { "cache-control": "private, no-store" } },
    );
  }
}

const sseHeaders = { "content-type": "text/event-stream; charset=utf-8", "cache-control": "private, no-store" };
function encode(name: string, data: unknown, rev?: number) {
  return new TextEncoder().encode(
    "event: " + name + "\n" + (rev ? "id: " + rev + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n",
  );
}
function events(first: { name: string; data: unknown }[]) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const e of first) controller.enqueue(encode(e.name, e.data));
        controller.close();
      },
    }),
    { headers: sseHeaders },
  );
}

// 전송이 끊기면 읽기만 종료한다. 생성 수명은 after()와 예약 복구가 관리한다.
function streamTurn(request: Request, realm: string, platform: Principal["platform"], userId: string, roomId: string, generationId: string, seq?: number) {
  let closed = false;
  let rev = 0;
  return new Response(
    new ReadableStream({
      async start(controller) {
        if (seq !== undefined) controller.enqueue(encode("accepted", { generationId, seq, safeRev: 0 }));
        const until = Date.now() + 270000;
        try {
          while (!closed && !request.signal.aborted) {
            const state = await turnStatus(userId, roomId, generationId, platform);
            const current = await mobilePrincipal(request, db, realm);
            if (closed) return;
            if (!state || current?.userId !== userId || current.scope !== "member") {
              controller.enqueue(encode("gone", {}));
              break;
            }
            if (state.status !== "streaming") {
              controller.enqueue(encode("end", state));
              break;
            }
            if (state.text && state.safeRev > rev) {
              rev = state.safeRev;
              controller.enqueue(encode("snapshot", { generationId, safeRev: rev, text: state.text }, rev));
            } else controller.enqueue(encode("hold", { generationId, safeRev: rev }));
            if (Date.now() >= until) {
              controller.enqueue(encode("reset", {}));
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        } catch {
          if (!closed) controller.enqueue(encode("reset", {}));
        } finally {
          if (!closed) controller.close();
        }
      },
      cancel() {
        closed = true;
      },
    }),
    { headers: sseHeaders },
  );
}
