import "server-only";
import { createHmac } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db";
import { characters, contentBlocks, user, userBlocks } from "@/db/schema";
import { appText } from "@/lib/mobile/reader-text";
import { setBlock } from "./blocks";
import { reportInput, reportKey, reviewMessageReport } from "./reports";
import { response, type Visitor } from "./start";
import { eligibleWork, readWork } from "./works";
import { workVersions } from "@/db/mobile-access";

async function blocked(db: Database, userId: string) {
  const [works, users] = await Promise.all([
    db
      .select({ id: contentBlocks.value, createdAt: contentBlocks.createdAt, name: characters.name })
      .from(contentBlocks)
      .leftJoin(characters, eq(sql`${characters.id}::text`, contentBlocks.value))
      .where(and(eq(contentBlocks.userId, userId), eq(contentBlocks.kind, "character"))),
    db
      .select({ id: userBlocks.blockedId, createdAt: userBlocks.createdAt, name: user.name })
      .from(userBlocks)
      .innerJoin(user, eq(user.id, userBlocks.blockedId))
      .where(eq(userBlocks.blockerId, userId)),
  ]);
  const records = [
    ...works.map((w) => ({ ...w, kind: "character" as const })),
    ...users.map((u) => ({ ...u, kind: "user" as const })),
  ];
  return records.map((r) => ({
    ...r,
    ref: createHmac("sha256", reportKey("block"))
      .update(JSON.stringify([userId, r.kind, r.id, r.createdAt]))
      .digest("base64url"),
  }));
}

export async function handleSafety(
  request: Request,
  path: string,
  db: Database,
  principal: Visitor,
): Promise<Response | null> {
  const { userId } = principal;
  if (!userId) return null;
  if (path === "/blocks" && request.method === "GET") {
    const items = (await blocked(db, userId)).map(({ kind, createdAt, ref, name }) => ({
      kind, createdAt, ref,
      // 무엇을 차단했는지 알아야 해제할 수 있다. 식별자는 계속 숨긴다.
      ...(name && appText(name) && { name }),
    }));
    return response(200, { items });
  }
  const match = path.match(/^\/blocks\/(character|user)\/([\w-]{1,128})$/);
  if (match && ["PUT", "DELETE"].includes(request.method)) {
    const kind = match[1] as "user" | "character";
    const id = match[2];
    if (request.method === "DELETE") {
      const entry = (await blocked(db, userId)).find((r) => r.kind === kind && r.ref === id);
      if (entry) await setBlock(db, userId, kind, entry.id, false);
      return response(200, { blocked: false });
    }
    const previous = (await blocked(db, userId)).find((r) => r.kind === kind && r.id === id);
    if (previous) return response(200, { blocked: true });
    if (kind === "character") {
      if (!z.uuid().safeParse(id).success || !(await readWork(db, userId, id))) return response(404, "unavailable");
    } else {
      const [creator] = await db
        .select({ id: characters.id })
        .from(characters)
        .innerJoin(workVersions, eq(workVersions.workId, characters.id))
        .where(and(eq(characters.creatorId, id), eligibleWork(userId, true)))
        .limit(1);
      if (!creator || userId === id) return response(404, "unavailable");
    }
    await setBlock(db, userId, kind, id, true);
    return response(200, { blocked: true });
  }
  if (request.method !== "POST" || (path !== "/reports" && path !== "/reports/preview")) return null;
  const parsed = reportInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Boolean(parsed.data.previewProof) !== (path === "/reports"))
    return response(400, "invalid_input");
  const result = await reviewMessageReport(db, userId, parsed.data, {
    kind: "app",
    local: "realm" in principal && principal.realm === "dev",
  });
  return result ? response(200, result) : response(409, "preview_changed");
}
