import { measureGuestReply, visitSchema } from "@/lib/analytics/guest-trials";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { adultOnly, guestClassify, guestDenied } from "@/lib/guest/check";
import { guestReply } from "@/lib/guest/reply";
import { AD_WORK, GUEST_LIMIT, GUEST_TEXT_MAX, GUEST_TTL, guestEligible, guestScenario } from "@/lib/guest/scenes";
import { createGuest, digest, finishTurn, GUEST_COOKIE, guestState, reserveTurn } from "@/lib/guest/store";
import { GUEST_STREAM, guestLine, type GuestCode, type GuestResult, type GuestStep } from "@/lib/guest/stream";
import { getCharacter } from "@/lib/queries/characters";
import { rateLimit } from "@/lib/rate-limit";
import { hasAccountSession } from "@/lib/session";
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
/**
 * 내용 때문에 막힌 경우는 까닭을 한 줄로 알린다. 답변을 기다린 뒤에 막힌 경우에는 무료 횟수가 그대로라는 말을 붙인다.
 * level은 체험의 수위를 넘은 장면, content는 그 밖에 보여 줄 수 없는 답변, contact와 words는 이용자의 말에 든 연락처·링크와 금지 표현이다.
 */
const BLOCKED = {
  level: "수위가 높아 이어갈 수 없어요. 무료 횟수는 그대로예요.",
  content: "보여드릴 수 없는 내용이에요. 무료 횟수는 그대로예요.",
  contact: "연락처나 링크는 보낼 수 없어요.",
  words: "보낼 수 없는 표현이 있어요.",
} as const;
const ADULT = "여기부터는 성인 인증이 필요해요. 가입하고 성인 인증을 하거나 다른 말로 이어가 주세요.";
const OVER = "무료 대화가 끝났어요. 가입하거나 로그인해 주세요.";
const FAILED = "답변을 받지 못했어요. 잠시 후 다시 보내 주세요.";
/** 진행을 알리는 간격(ms). 단계가 바뀌면 바로 알린다. */
const STEP_EVERY = 200;
/** code는 방문 분석이 오류 갈래를 세는 값이다 (lib/guest/stream.ts). */
const outcome = (error: string, status: number, code: GuestCode): GuestResult => ({ status, error, code });
const fail = (error: string, status: number, code: GuestCode) => Response.json({ error, code }, { status });

export async function POST(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin || !req.headers.get("content-type")?.startsWith("application/json"))
    return fail("같은 사이트에서만 대화할 수 있어요.", 403, "origin");
  if (Number(req.headers.get("content-length")) > 8192) return fail("입력한 내용이 너무 길어요.", 413, "long");
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("입력 내용을 확인해 주세요.", 400, "input");
  if (await hasAccountSession()) return fail("로그인 상태가 바뀌었어요. 새로고침해 주세요.", 409, "account");
  const ip = digest(req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local");
  const limitedText = "잠시 후 다시 시도하거나 가입해서 대화를 이어가세요.";
  const limited = () => fail(limitedText, 429, "rate");
  if (!await rateLimit("guest:req:" + ip, 60, 60)) return limited();
  const data = parsed.data;
  const [work, gate] = await Promise.all([
    getCharacter(data.work),
    "text" in data ? isAdultContentVisible() : false,
  ]);
  if (!work || !guestEligible(work) || !guestScenario(work, data.scene)) return fail("지금은 이 작품과 대화할 수 없어요.", 403, "work");
  const jar = await cookies();
  const cookie = jar.get(GUEST_COOKIE)?.value;
  const token = cookie && /^[0-9a-f]{64}$/.test(cookie) ? cookie : undefined;
  if (!("text" in data)) {
    const { view, left, busy } = await guestState(token, work.id);
    // busy는 이 작품의 답변을 지금 쓰고 있다는 뜻이다. 응답을 못 받은 화면이 다시 보내지 않고 기다리게 한다.
    if (view || data.refresh) return Response.json({ view, ...(busy && { busy }) });
    if (!left) return fail(OVER, 409, "over");
    if (!await rateLimit("guest:start:" + ip, 30, 3600)) return limited();
    // 다른 작품과 대화하던 브라우저는 같은 쿠키를 이어 써서 남은 횟수를 함께 센다.
    const value = token ?? randomBytes(32).toString("hex");
    const created = await createGuest(value, work.id, data.scene);
    jar.set(GUEST_COOKIE, value, { httpOnly: true, secure: req.url.startsWith("https:"), sameSite: "lax", path: "/", maxAge: GUEST_TTL });
    return Response.json({ view: created });
  }
  if (!token) return fail("쿠키를 허용하고 새로고침해 주세요.", 403, "cookie");
  const { id, text, scene, visit } = data;
  // 사이트가 성인 콘텐츠를 숨기는 중에는 성인 인증 화면이 없어 안내하지 않는다. 나머지 말은 답변과 함께 모델이 확인한다 (guestReply).
  if (adultOnly(text)) {
    if (!gate) return fail(BLOCKED.level, 422, "level");
  } else if (guestClassify(text) === "deny") {
    const kind = guestDenied(text);
    return fail(BLOCKED[kind], 400, kind);
  }
  const hold = await reserveTurn(token, { id, work: work.id, scene }, data.expected);
  if (hold.error) return fail({
    busy: "답변을 작성 중이에요. 잠시 후 새로고침해 주세요.", expired: "체험이 만료됐어요. 새로고침해 주세요.",
    limit: OVER, changed: "다른 화면에서 대화가 바뀌었어요. 새로고침해 주세요.",
  }[hold.error], 409, hold.error === "limit" ? "over" : hold.error);
  const { pending, turns } = hold;

  /** 답변을 만들어 저장한다. 저장하지 못했으면 예약을 풀어 무료 횟수를 쓰지 않는다. */
  const answer = async (onStep?: (step: GuestStep) => void): Promise<GuestResult> => {
    let saved = false;
    try {
      if (!await rateLimit("guest:model:" + ip, 60, 3600)) return outcome(limitedText, 429, "rate");
      for (const [name, limit, seconds] of SHARED_LIMITS) {
        if (await rateLimit("guest:model:" + name, limit, seconds)) continue;
        console.warn("[guest] 전체 체험 상한 도달", name);
        return outcome(limitedText, 429, "full");
      }
      const turn = await guestReply(work, { scene, turns }, text, gate, onStep);
      if (turn === "adult") return { status: 422, error: ADULT, code: "adult", adult: true };
      if (turn === "failed") return outcome(FAILED, 503, "failed");
      if (typeof turn === "string") return outcome(BLOCKED[turn], 422, turn);
      const view = await finishTurn(id, pending, turn);
      if (!view) return outcome("대화 상태가 바뀌었어요. 새로고침해 주세요.", 409, "state");
      saved = true;
      if (visit) await measureGuestReply(view, visit).catch(() => console.warn("[ads] 체험 집계 실패"));
      return { status: 200, view };
    } catch (error) {
      // 진행을 알리는 응답은 200으로 시작하므로 실패를 상태 코드로 셀 수 없다. 까닭의 갈래만 남기고 대화 내용과 오류 문구는 남기지 않는다.
      console.warn("[guest] 답변 실패", error instanceof Error && ["generation", "provider"].includes(error.message) ? error.message : "server", work.id);
      return outcome(FAILED, 503, "provider");
    } finally {
      if (!saved) await finishTurn(id, pending);
    }
  };

  if (!req.headers.get("accept")?.includes(GUEST_STREAM)) {
    const { status, ...result } = await answer();
    return Response.json(result, { status });
  }
  // 기다리는 화면에 진행을 알린다. 화면이 연결을 끊어도 답변은 끝까지 만들어 저장하고, 화면은 조회로 찾아간다.
  const encoder = new TextEncoder();
  let open = true;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; }, cancel() { open = false; } });
  const send = (event: GuestStep | GuestResult) => {
    if (!open) return;
    try { controller.enqueue(encoder.encode(guestLine(event))); } catch { open = false; }
  };
  let last = { stage: "", at: 0 };
  const done = answer(step => {
    const now = Date.now();
    if (step.stage === last.stage && now - last.at < STEP_EVERY) return;
    last = { stage: step.stage, at: now };
    send(step);
  // 예약을 풀지 못해 던졌더라도 결과 줄 없이 열어 두지 않는다. 화면은 다시 보내기를 보여 주고, 풀리지 않은 예약은 90초 뒤에 풀린다.
  }).catch((): GuestResult => outcome(FAILED, 503, "provider")).then(result => {
    send(result);
    if (open) try { controller.close(); } catch {}
  });
  after(() => done);
  return new Response(stream, { headers: { "Content-Type": GUEST_STREAM + "; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
