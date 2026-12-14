import { db } from "@/db";
import { adminActions } from "@/db/schema";
import { claimsCsv, entriesCsv, eventAdminData } from "@/lib/event-admin";
import { storedEvent } from "@/lib/event-store";
import { getCurrentUser } from "@/lib/session";

/*
 * 관리자: 이벤트 명단 CSV 내려받기. GET /admin/events/[slug]/export?kind=claims|entries
 * 이메일이 들어 있어 누가 언제 받았는지 운영 기록(admin_actions)에 남긴다.
 */

const KINDS = { claims: "받은 사람", entries: "응모작" } as const;

export async function GET(req: Request, ctx: RouteContext<"/admin/events/[slug]/export">) {
  const current = await getCurrentUser();
  if (!current || current.role !== "admin") return Response.json({ error: "권한이 없어요" }, { status: 403 });
  const { slug } = await ctx.params;
  const event = (await storedEvent(slug))?.event;
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind");
  if (!event || (kind !== "claims" && kind !== "entries")) return Response.json({ error: "찾을 수 없어요" }, { status: 404 });

  const data = await eventAdminData(event);
  const body = kind === "claims" ? claimsCsv(data) : entriesCsv(data, url.origin);
  const rows = kind === "claims" ? data.claims.length : data.entries.length;
  await db.insert(adminActions).values({
    adminId: current.id,
    targetType: "event",
    targetId: event.slug,
    action: "명단 내려받기",
    note: `${KINDS[kind]} ${rows}줄`,
  });
  const stamp = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()).replaceAll("-", "");
  const filename = encodeURIComponent(`${event.title}_${KINDS[kind]}_${stamp}.csv`);
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename*=UTF-8''${filename}`,
      "cache-control": "no-store",
    },
  });
}
