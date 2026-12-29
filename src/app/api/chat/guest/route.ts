import { measureGuestReply, visitSchema } from "@/lib/analytics/guest-trials";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { adultOnly, guestClassify } from "@/lib/guest/check";
import { guestReply } from "@/lib/guest/reply";
import { AD_WORK, GUEST_LIMIT, GUEST_TEXT_MAX, GUEST_TTL, guestEligible, guestScenario } from "@/lib/guest/scenes";
import { createGuest, digest, finishTurn, GUEST_COOKIE, guestState, reserveTurn } from "@/lib/guest/store";
import { getCharacter } from "@/lib/queries/characters";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser, getPendingWithdrawal } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";

export const maxDuration = 90;
// 작품을 넘기지 않던 이전 화면을 열어 둔 채 배포돼도 광고 작품의 체험은 이어진다.
const target = { work: z.uuid().default(AD_WORK), scene: z.string().min(1).max(200) };
/**
 * 전체 비회원이 나눠 쓰는 답변 생성 상한 [횟수, 초]. 분당 상한은 회원이 쓸 공급자 처리량을, 하루 상한은 최대 비용을 지킨다.
 * 막힌 답변은 한 번 다시 쓰므로 실제 생성은 최대 두 배다. 답변을 확인하는 호출은 처리량이 따로인 보조 모델을 써서 세지 않는다.
 */
const SHARED_LIMITS = [["minute", 40, 60], ["day", 2000, 86_400]] as const;
const body = z.union([
  z.strictObject({ ...target, refresh: z.literal(true).optional() }),
  // consent는 동의란이 있던 화면을 열어 둔 사람의 요청도 받기 위해 남긴다. 값은 쓰지 않는다.
  z.strictObject({ ...target, id: z.uuid(), visit: visitSchema.optional(), expected: z.int().min(0).max(GUEST_LIMIT),
    text: z.string().trim().min(1).max(GUEST_TEXT_MAX), consent: z.string().max(120).optional() }),
]);
const REPHRASE = "답변을 보여드리기 어려워요. 무료 횟수는 그대로예요. 다른 말로 보내 주세요.";
const ADULT = "여기부터는 성인 인증이 필요해요. 가입하고 성인 인증을 하거나 다른 말로 이어가 주세요.";
const OVER = "무료 대화가 끝났어요. 가입하거나 로그인해 주세요.";
const fail = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin || !req.headers.get("content-type")?.startsWith("application/json"))
    return fail("같은 사이트에서만 대화할 수 있어요.", 403);
  if (Number(req.headers.get("content-length")) > 8192) return fail("입력한 내용이 너무 길어요.", 413);
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("입력 내용을 확인해 주세요.");
  if (await getCurrentUser() || await getPendingWithdrawal()) return fail("로그인 상태가 바뀌었어요. 새로고침해 주세요.", 409);
  const ip = digest(req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local");
  const limited = () => fail("잠시 후 다시 시도하거나 가입해서 대화를 이어가세요.", 429);
  if (!await rateLimit("guest:req:" + ip, 60, 60)) return limited();
  const data = parsed.data;
  const work = await getCharacter(data.work);
  if (!work || !guestEligible(work) || !guestScenario(work, data.scene)) return fail("지금은 이 작품과 대화할 수 없어요.", 403);
  const jar = await cookies();
  const cookie = jar.get(GUEST_COOKIE)?.value;
  const token = cookie && /^[0-9a-f]{64}$/.test(cookie) ? cookie : undefined;
  if (!("text" in data)) {
    const { view, left } = await guestState(token, work.id);
    if (view || data.refresh) return Response.json({ view });
    if (!left) return fail(OVER, 409);
    if (!await rateLimit("guest:start:" + ip, 30, 3600)) return limited();
    // 다른 작품과 대화하던 브라우저는 같은 쿠키를 이어 써서 남은 횟수를 함께 센다.
    const value = token ?? randomBytes(32).toString("hex");
    const created = await createGuest(value, work.id, data.scene);
    jar.set(GUEST_COOKIE, value, { httpOnly: true, secure: req.url.startsWith("https:"), sameSite: "lax", path: "/", maxAge: GUEST_TTL });
    return Response.json({ view: created });
  }
  if (!token) return fail("쿠키를 허용하고 새로고침해 주세요.", 403);
  // 사이트가 성인 콘텐츠를 숨기는 중에는 성인 인증 화면이 없어 안내하지 않는다. 나머지 말은 답변과 함께 모델이 확인한다 (guestReply).
  const gate = await isAdultContentVisible();
  if (adultOnly(data.text)) {
    if (!gate) return fail(REPHRASE, 422);
  } else if (guestClassify(data.text) === "deny") return fail("개인정보나 민감한 표현을 빼고 다시 보내 주세요.");
  const hold = await reserveTurn(token, { id: data.id, work: work.id, scene: data.scene }, data.expected);
  if (hold.error) return fail({
    busy: "답변을 작성 중이에요. 잠시 후 새로고침해 주세요.", expired: "체험이 만료됐어요. 새로고침해 주세요.",
    limit: OVER, changed: "다른 화면에서 대화가 바뀌었어요. 새로고침해 주세요.",
  }[hold.error], 409);
  let saved = false;
  try {
    if (!await rateLimit("guest:model:" + ip, 60, 3600)) return limited();
    for (const [name, limit, seconds] of SHARED_LIMITS) {
      if (await rateLimit("guest:model:" + name, limit, seconds)) continue;
      console.warn("[guest] 전체 체험 상한 도달", name);
      return limited();
    }
    const turn = await guestReply(work, { scene: data.scene, turns: hold.turns }, data.text, gate);
    if (turn === "adult") return Response.json({ error: ADULT, adult: true }, { status: 422 });
    if (!turn) return fail(REPHRASE, 422);
    const view = await finishTurn(data.id, hold.pending, turn);
    if (!view) return fail("대화 상태가 바뀌었어요. 새로고침해 주세요.", 409);
    saved = true;
    if (data.visit) await measureGuestReply(view, data.visit).catch(() => console.warn("[ads] 체험 집계 실패"));
    return Response.json({ view });
  } catch {
    return fail("답변을 받지 못했어요. 잠시 후 다시 보내 주세요.", 503);
  } finally {
    if (!saved) await finishTurn(data.id, hold.pending);
  }
}
