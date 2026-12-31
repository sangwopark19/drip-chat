import { cookies } from "next/headers";
import { z } from "zod";
import { GUEST_LIMIT, guestEligible, guestScenario } from "@/lib/guest/scenes";
import { digest, GUEST_COOKIE, guestTrial, saveNext } from "@/lib/guest/store";
import { guestNext } from "@/lib/guest/suggest";
import { getCharacter } from "@/lib/queries/characters";
import { rateLimit } from "@/lib/rate-limit";
import { hasAccountSession } from "@/lib/session";

export const maxDuration = 30;
// 값이 늘어도 이전 화면의 요청을 받도록 모르는 키는 버린다.
const body = z.object({ work: z.uuid(), id: z.uuid(), expected: z.int().min(1).max(GUEST_LIMIT) });
/**
 * 전체 비회원이 나눠 쓰는 생성 상한 [횟수, 초]. 답변 생성 상한(api/chat/guest SHARED_LIMITS)과 같은 값을 따로 센다.
 * 닿으면 고를 답장만 없고 대화는 그대로 이어진다.
 */
const SHARED_LIMITS = [["minute", 40, 60], ["day", 2000, 86_400]] as const;
const fail = (error: string, status = 400) => Response.json({ error }, { status });

/**
 * 비회원 체험에서 마지막 답변 뒤에 고를 답장. 답변을 만들거나 저장하지 않으므로 무료 횟수를 쓰지 않는다.
 * 한 번 만든 목록은 그 턴에 적어 두고, 같은 턴을 다시 물으면 적어 둔 것을 돌려준다.
 */
export async function POST(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin || !req.headers.get("content-type")?.startsWith("application/json"))
    return fail("같은 사이트에서만 대화할 수 있어요.", 403);
  if (Number(req.headers.get("content-length")) > 1024) return fail("입력한 내용이 너무 길어요.", 413);
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("입력 내용을 확인해 주세요.");
  if (await hasAccountSession()) return fail("로그인 상태가 바뀌었어요. 새로고침해 주세요.", 409);
  const ip = digest(req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local");
  const limited = () => fail("잠시 후 다시 시도해 주세요.", 429);
  if (!await rateLimit("guest:next:req:" + ip, 60, 60)) return limited();
  const { work: workId, id, expected } = parsed.data;
  const cookie = (await cookies()).get(GUEST_COOKIE)?.value;
  const token = cookie && /^[0-9a-f]{64}$/.test(cookie) ? cookie : undefined;
  const trial = token && await guestTrial(token, id);
  if (!token || !trial || trial.work !== workId) return fail("체험이 만료됐어요. 새로고침해 주세요.", 409);
  if (trial.turns.length !== expected) return fail("대화가 이어졌어요.", 409);
  const last = trial.turns[expected - 1];
  if (last.next) return Response.json({ next: last.next });
  // 더 보낼 수 없거나 성인 인증을 안내한 답변 뒤에는 고를 답장을 만들지 않는다.
  if (!trial.left || last.adult) return Response.json({ next: [] });
  const work = await getCharacter(workId);
  if (!work || !guestEligible(work) || !guestScenario(work, trial.scene)) return fail("지금은 이 작품과 대화할 수 없어요.", 403);
  // 한 턴에 두 번까지만 만든다. 실패한 요청을 다시 보내도 답변 수의 두 배를 넘지 않는다.
  if (!await rateLimit(`guest:next:turn:${id}:${expected}`, 2, 3600)) return limited();
  for (const [name, limit, seconds] of SHARED_LIMITS) {
    if (await rateLimit("guest:next:" + name, limit, seconds)) continue;
    console.warn("[guest] 다음 답장 상한 도달", name);
    return limited();
  }
  let next: string[];
  try {
    next = await guestNext(work, trial);
  } catch {
    return fail("답장을 고르지 못했어요.", 502);
  }
  if (await saveNext(token, id, expected, next)) return Response.json({ next });
  // 같은 턴의 다른 요청이 먼저 적었으면 그 목록을 쓴다.
  const saved = await guestTrial(token, id);
  const stored = saved?.turns.length === expected ? saved.turns[expected - 1].next : undefined;
  return stored ? Response.json({ next: stored }) : fail("대화가 이어졌어요.", 409);
}
