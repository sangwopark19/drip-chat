import { measureGuestReply, visitSchema } from "@/lib/analytics/guest-trials";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { guestDisclosure, guestReply } from "@/lib/guest/reply";
import { AD_WORK, GUEST_LIMIT, GUEST_TEXT_MAX, GUEST_TTL } from "@/lib/guest/scenes";
import { createGuest, digest, finishTurn, GUEST_COOKIE, guestByOwner, guestEligible, guestView, reserveTurn } from "@/lib/guest/store";
import { classify } from "@/lib/mobile/safety";
import { getCharacter } from "@/lib/queries/characters";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser, getPendingWithdrawal } from "@/lib/session";

export const maxDuration = 90;
const scene = z.enum(["wish", "box"]);
const body = z.union([
  z.strictObject({ scene }),
  z.strictObject({ scene, id: z.uuid(), visit: visitSchema.optional(), expected: z.int().min(0).max(GUEST_LIMIT),
    text: z.string().trim().min(1).max(GUEST_TEXT_MAX), consent: z.string().max(120).optional() }),
]);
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
  const work = await getCharacter(AD_WORK);
  if (!work || !guestEligible(work)) return fail("지금은 이 작품과 대화할 수 없어요.", 403);
  const jar = await cookies();
  const token = jar.get(GUEST_COOKIE)?.value;
  const data = parsed.data;
  if (!("text" in data)) {
    const existing = await guestByOwner(token);
    if (existing) return Response.json({ view: guestView(existing) });
    if (!await rateLimit("guest:start:" + ip, 12, 3600)) return limited();
    const value = randomBytes(32).toString("hex");
    const created = await createGuest(value, data.scene);
    jar.set(GUEST_COOKIE, value, { httpOnly: true, secure: req.url.startsWith("https:"), sameSite: "lax", path: "/", maxAge: GUEST_TTL });
    return Response.json({ view: guestView(created) });
  }
  if (!token) return fail("쿠키를 허용하고 새로고침해 주세요.", 403);
  if (classify(data.text) !== "allow") return fail("개인정보나 민감한 표현을 빼고 다시 보내 주세요.");
  const disclosure = guestDisclosure();
  if (disclosure && data.consent !== disclosure.copyVersion) return fail("AI 전송 안내가 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요.", 403);
  const hold = await reserveTurn(token, data.id, data.scene, data.expected);
  if (hold.error) return fail({
    busy: "답변을 작성 중이에요. 잠시 후 새로고침해 주세요.", expired: "체험이 만료됐어요. 새로고침해 주세요.",
    limit: "무료 대화가 끝났어요. 가입하거나 로그인해 주세요.", changed: "다른 화면에서 대화가 바뀌었어요. 새로고침해 주세요.",
  }[hold.error], 409);
  let saved = false;
  try {
    if (!await rateLimit("guest:model:" + ip, 40, 3600) || !await rateLimit("guest:model:all", 2000, 3600)) return limited();
    const turn = await guestReply(work, { scene: data.scene, turns: hold.turns }, data.text, data.consent);
    if (!turn) return fail("이 답변은 보여드리기 어려워요. 다른 말로 대화를 이어가 보세요.", 422);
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
