"use server";

import { randomUUID } from "node:crypto";
import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { fortuneAccess } from "@/lib/fortune/access";
import { birthMoment, oldEnough, sajuInputSchema, starInputSchema, topicSchema } from "@/lib/fortune/input";
import { fortuneSecret, signPass } from "@/lib/fortune/pass";
import { deleteSajuProfile, saveSajuProfile, type SaveOutcome } from "@/lib/fortune/profile";
import { buildReading, type FortuneFacts } from "@/lib/fortune/reading";
import { computeSaju } from "@/lib/fortune/saju";
import type { FortuneView, SajuInput, StarInput } from "@/lib/fortune/shared";
import { computeStar } from "@/lib/fortune/star";
import { drawTarot } from "@/lib/fortune/tarot";
import { countDaily, takeView, type FortuneViewer } from "@/lib/fortune/usage";
import { fortuneViewer, visitorIp } from "@/lib/fortune/viewer";
import { kstDay } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";

/* 새해 운세의 서버 액션. 넣은 생년월일은 저장을 누른 회원의 것만 남기고, 오류나 기록에도 쓰지 않는다. */

export type FortuneOutcome = { status: "ready"; view: FortuneView } | { status: "limit" } | { status: "cusp" };
const CLOSED = "지금은 새해 운세를 볼 수 없어요.";
const CHECK_INPUT = "입력한 내용을 확인해 주세요.";
const BUSY = "잠시 후 다시 시도해 주세요.";

async function openViewer(): Promise<FortuneViewer | string> {
  const { me, usable } = await fortuneAccess();
  if (!usable) return CLOSED;
  // 쿠키를 지워 가며 횟수를 되살리는 일과 자동 요청을 접속 주소로 한 번 더 막는다. 같은 회선을 쓰는 사람을 막지 않게 넉넉히 둔다.
  if (!me && !(await rateLimit("fortune:ip:" + (await visitorIp()), 120, 3600))) return BUSY;
  return (await fortuneViewer(me?.id ?? null, true))!;
}

async function show(viewer: FortuneViewer, facts: FortuneFacts, today: string, savable = false): Promise<ActionResult<FortuneOutcome>> {
  if (!(await takeView(facts.kind, viewer, today))) return ok({ status: "limit" });
  await countDaily(today, facts.kind, viewer.member, "views");
  const pass = await signPass({ id: randomUUID(), facts, turns: [] });
  return ok({ status: "ready", view: { reading: buildReading(facts, today), pass, turnsUsed: 0, savable } });
}

export async function readSaju(input: SajuInput): Promise<ActionResult<FortuneOutcome>> {
  const parsed = sajuInputSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK_INPUT);
  const today = kstDay();
  const birth = birthMoment(parsed.data, today);
  if (typeof birth === "string") return fail(birth);
  const viewer = await openViewer();
  if (typeof viewer === "string") return fail(viewer);
  return show(viewer, { kind: "saju", saju: computeSaju({ ...birth, gender: parsed.data.gender }) }, today, oldEnough(birth, today));
}

/** 별자리가 바뀌는 무렵이면 시각을 한 번 묻는다. asked면 이미 물었으니 그대로 본다. */
export async function readStar(input: StarInput, asked: boolean): Promise<ActionResult<FortuneOutcome>> {
  const parsed = z.tuple([starInputSchema, z.boolean()]).safeParse([input, asked]);
  if (!parsed.success) return fail(CHECK_INPUT);
  const today = kstDay();
  const birth = birthMoment(parsed.data[0], today);
  if (typeof birth === "string") return fail(birth);
  const star = computeStar(birth);
  if (star.cusp && !parsed.data[1]) return ok({ status: "cusp" });
  const viewer = await openViewer();
  if (typeof viewer === "string") return fail(viewer);
  return show(viewer, { kind: "star", star }, today);
}

/** 카드는 서버가 정한다. 화면에서 고른 자리는 결과에 쓰지 않는다. */
export async function readTarot(topic: string): Promise<ActionResult<FortuneOutcome>> {
  const parsed = topicSchema.safeParse(topic);
  if (!parsed.success) return fail(CHECK_INPUT);
  const viewer = await openViewer();
  if (typeof viewer === "string") return fail(viewer);
  const today = kstDay();
  return show(viewer, { kind: "tarot", tarot: drawTarot({ day: today, topic: parsed.data, owner: viewer.owner, secret: fortuneSecret() }) }, today);
}

/** 내 사주 저장. 기본 프로필과 다른 값이면 mismatch로 돌려주고, 확인을 받은 뒤 replace로 다시 부른다. */
export async function saveMySaju(input: SajuInput, replace: boolean): Promise<ActionResult<SaveOutcome>> {
  const { me, usable } = await fortuneAccess();
  if (!usable) return fail(CLOSED);
  if (!me) return fail("로그인이 필요해요.");
  const parsed = z.tuple([sajuInputSchema, z.boolean()]).safeParse([input, replace]);
  if (!parsed.success) return fail(CHECK_INPUT);
  if (!(await rateLimit("fortune:save:" + me.id, 20, 3600))) return fail(BUSY);
  const today = kstDay();
  const birth = birthMoment(parsed.data[0], today);
  if (typeof birth === "string") return fail(birth);
  const outcome = await saveSajuProfile(me.id, parsed.data[0], birth, today, parsed.data[1]);
  if (outcome === "saved") {
    await countDaily(today, "saju", true, "saves");
    revalidatePath("/me");
  }
  return ok(outcome);
}

export async function deleteMySaju(): Promise<ActionResult> {
  const me = await getCurrentUser();
  if (!me) return fail("로그인이 필요해요.");
  await deleteSajuProfile(me.id);
  refresh();
  return ok(undefined);
}
