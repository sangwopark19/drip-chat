"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { restoreEventRevision, saveEvent, setEventHidden } from "@/lib/event-store";
import { currentAdmin, NOT_ADMIN } from "./admin-guard";
import { fail, ok, type ActionResult } from "./result";

/*
 * 관리자 '이벤트' 편집(lib/event-store.ts). 규칙에 걸리면 걸린 줄을 모두 돌려준다.
 * 실패 메시지는 줄바꿈으로 이어 붙여 화면에서 목록으로 보여 준다.
 */

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60);
const note = z.string().trim().max(200).default("");

export async function saveEventAction(input: unknown, opts: { create: boolean; note?: string }): Promise<ActionResult<{ slug: string }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const result = await saveEvent(input, admin.id, { create: Boolean(opts.create), note: note.parse(opts.note ?? "") });
  if (!result.ok) return fail(result.errors.join("\n"));
  refresh();
  return ok({ slug: result.slug });
}

export async function setEventHiddenAction(target: string, hidden: boolean): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  if (!slug.safeParse(target).success) return fail("잘못된 요청입니다");
  if (!(await setEventHidden(target, Boolean(hidden), admin.id))) return fail("이벤트를 찾지 못했어요");
  refresh();
  return ok(undefined);
}

export async function restoreEventAction(target: string, revisionId: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  if (!slug.safeParse(target).success || !z.uuid().safeParse(revisionId).success) return fail("잘못된 요청입니다");
  const result = await restoreEventRevision(target, revisionId, admin.id);
  if (!result.ok) return fail(result.errors.join("\n"));
  refresh();
  return ok(undefined);
}
