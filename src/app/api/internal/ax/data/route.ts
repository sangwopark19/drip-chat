import { timingSafeEqual } from "node:crypto";
import { AxReadInvalid, axCatalog, axRead, noteAxRead, parseAxRead } from "@/lib/ax-export/read";

export const maxDuration = 60;

const OPAQUE_SECRET = /^[A-Za-z0-9_-]{16,128}$/;

function authorized(req: Request) {
  const secret = process.env.AX_SYNC_SECRET;
  const given = req.headers.get("authorization");
  if (!secret || !OPAQUE_SECRET.test(secret) || !given?.startsWith("Bearer ")) return false;
  const expected = Buffer.from(secret);
  const actual = Buffer.from(given.slice("Bearer ".length));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const respond = (body: Record<string, unknown>, status: number) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

async function run(input: Record<string, unknown> | null) {
  const read = input ? parseAxRead(input) : null;
  if (!read) {
    await noteAxRead("rejected", input);
    return respond({ error: "invalid_request" }, 400);
  }
  try {
    const table = read.table;
    return respond(table === null ? await axCatalog() : await axRead({ ...read, table }), 200);
  } catch (error) {
    if (error instanceof AxReadInvalid) {
      await noteAxRead("rejected", input);
      return respond({ error: "invalid_request" }, 400);
    }
    // 드라이버 오류의 메시지에는 쿼리와 필터 값이 포함될 수 있다.
    const reason = error instanceof Error && error.message === "ax_read_horizon_unavailable" ? "ax_read_horizon_unavailable" : "read_failed";
    console.error("[ax-data] 읽기 실패", reason);
    await noteAxRead("failed", input);
    return respond({ error: "read_failed" }, 502);
  }
}

/**
 * 사내 업무 플랫폼(AX)이 아른의 업무 표를 읽어 가는 길 (lib/ax-export/read.ts). 읽기 전용이다.
 * 문은 Authorization: Bearer <AX_SYNC_SECRET> 하나다(영문·숫자·_·- 16~128자). 값이 없으면 닫혀 있다(401).
 * 표를 주지 않으면 읽을 수 있는 표·칸 목록, 주면 그 표의 줄을 준다. 무엇이 나가는지는 lib/ax-export/tables.ts가 정한다.
 * GET은 표·칸·한도만 받는다. 값이 실리는 after·where는 POST 본문으로만 받는다(주소는 접근 로그에 남는다).
 */
export async function GET(req: Request) {
  if (!authorized(req)) return respond({ error: "unauthorized" }, 401);
  const params = new URL(req.url).searchParams;
  if (params.has("where") || params.has("after")) return run(null);
  const limit = params.get("limit");
  return run({
    table: params.get("table"),
    columns: params.get("columns")?.split(",").filter(Boolean) ?? null,
    limit: limit === null ? 500 : Number(limit),
  });
}

export async function POST(req: Request) {
  if (!authorized(req)) return respond({ error: "unauthorized" }, 401);
  const body: unknown = await req.json().catch(() => null);
  return run(isObject(body) ? body : null);
}
