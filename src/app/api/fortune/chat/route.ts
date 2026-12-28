import { z } from "zod";
import { fortuneAccess } from "@/lib/fortune/access";
import { readPass, signPass } from "@/lib/fortune/pass";
import { fortuneReply } from "@/lib/fortune/reply";
import { QUESTION_MAX } from "@/lib/fortune/shared";
import { countDaily, returnTurn, takeTurn } from "@/lib/fortune/usage";
import { visitorIp } from "@/lib/fortune/viewer";
import { classify } from "@/lib/mobile/safety";
import { isSuspended } from "@/lib/moderation-options";
import { kstDay } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { getPendingWithdrawal } from "@/lib/session";

export const maxDuration = 90;
const BODY_MAX = 65_536;
const body = z.strictObject({ pass: z.string().min(1).max(BODY_MAX), question: z.string().trim().min(1).max(QUESTION_MAX) });
/** 모든 이용자가 나눠 쓰는 답변 상한 [이름, 횟수, 초]. 분당 상한은 공급자 처리량을, 하루 상한은 최대 비용을 지킨다. */
const SHARED_LIMITS = [["minute", 40, 60], ["day", 5000, 86_400]] as const;
const fail = (error: string, status = 400, code?: "limit") => Response.json({ error, code }, { status });

async function crowded(owner: string) {
  if (!(await rateLimit("fortune:model:" + owner, 60, 3600))) return true;
  for (const [name, limit, seconds] of SHARED_LIMITS) {
    if (await rateLimit("fortune:model:" + name, limit, seconds)) continue;
    console.warn("[fortune] 전체 대화 상한 도달", name);
    return true;
  }
  return false;
}

/** 운세 결과를 두고 캐릭터에게 묻는다. 질문과 답은 서버에 남기지 않고, 서명한 값에 담아 브라우저에 돌려준다 (lib/fortune/pass.ts). */
export async function POST(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin || !req.headers.get("content-type")?.startsWith("application/json"))
    return fail("같은 사이트에서만 물어볼 수 있어요.", 403);
  if (Number(req.headers.get("content-length")) > BODY_MAX) return fail("입력한 내용이 너무 길어요.", 413);
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("입력한 내용을 확인해 주세요.");
  const [{ me, usable, enabled }, withdrawal, pass] = await Promise.all([fortuneAccess(), getPendingWithdrawal(), readPass(parsed.data.pass)]);
  if (withdrawal || isSuspended(me)) return fail("지금은 물어볼 수 없어요.", 403);
  // 저장한 내 사주는 행사가 끝난 뒤에도 이어서 물어볼 수 있다.
  if (!usable && !(enabled && me && pass?.saved)) return fail("지금은 새해 운세를 볼 수 없어요.", 403);
  if (!pass) return fail("결과를 본 지 하루가 지났어요. 운세를 다시 봐 주세요.", 409);
  const { question } = parsed.data;
  if (classify(question) === "deny") return fail("개인정보나 민감한 표현을 빼고 다시 보내 주세요.");
  if (await crowded(me?.id ?? (await visitorIp()))) return fail("지금은 물어보는 분이 많아요. 잠시 후 다시 보내 주세요.", 429);
  const used = await takeTurn(pass.id, Boolean(me));
  if (used === null) return fail("이 결과로 물어볼 수 있는 횟수를 다 썼어요.", 409, "limit");
  let answered = false;
  try {
    const today = kstDay();
    const answer = await fortuneReply(pass.facts, pass.turns, question, today);
    if (!answer) return fail("이 답변은 보여드리기 어려워요. 다르게 물어봐 주세요.", 422);
    answered = true;
    await countDaily(today, pass.facts.kind, Boolean(me), "turns");
    return Response.json({ answer, used, pass: await signPass({ ...pass, turns: [...pass.turns, { q: question, a: answer }] }) });
  } catch {
    return fail("답변을 받지 못했어요. 잠시 후 다시 보내 주세요.", 503);
  } finally {
    if (!answered) await returnTurn(pass.id);
  }
}
