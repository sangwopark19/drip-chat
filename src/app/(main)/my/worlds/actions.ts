"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { isSuspended } from "@/lib/moderation";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import type { DraftProblem } from "@/lib/validation/character";
import { WORLDS_MAX, type WorldDetail, type WorldSummary } from "@/lib/worlds/shared";
import { deleteWorld, getWorld, listWorlds, reviewLinkedWorks, saveWorld } from "@/lib/worlds/store";

/*
 * 내 세계관 서버 액션. 세계관은 만든 제작자만 보고 고치고 연결한다(lib/worlds/store.ts가 소유자로만 찾는다).
 * 세계관을 고치거나 지워 공개 작품의 프롬프트가 바뀌면 그 작품을 심사 대기로 돌리고, 응답 뒤 자동 심사한다.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type WorldOptions = {
  worlds: WorldSummary[];
  /** 내 세계관인지. 관리자가 다른 제작자의 작품을 볼 때는 그 제작자의 세계관을 읽기만 한다 */
  editable: boolean;
  max: number;
};

/**
 * 작품에 연결할 수 있는 세계관 목록. 작품 ID를 주면 그 작품 제작자의 세계관이다
 * (관리자가 다른 제작자의 작품을 수정할 때 연결된 세계관이 보이게 한다. 그 밖에는 늘 내 세계관).
 */
export async function listWorldOptions(characterId?: string): Promise<ActionResult<WorldOptions>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  let ownerId = current.id;
  if (characterId && current.role === "admin" && UUID.test(characterId)) {
    const [row] = await db.select({ creatorId: characters.creatorId }).from(characters).where(eq(characters.id, characterId));
    if (row) ownerId = row.creatorId;
  }
  return ok({ worlds: await listWorlds(ownerId), editable: ownerId === current.id, max: WORLDS_MAX });
}

/** 세계관 하나 (글·로어북·연결한 작품). 내 것만, 관리자는 읽기만 */
export async function getWorldDetail(id: string): Promise<ActionResult<WorldDetail>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const world = await getWorld(String(id), current);
  return world ? ok(world) : fail("세계관을 찾을 수 없어요");
}

export type SaveWorldResult =
  | { ok: true; data: { world: WorldDetail; /** 다시 심사에 들어간 공개 작품 수 */ reviewing: number } }
  | { ok: false; error: string; problems?: DraftProblem[] };

/** 세계관 만들기(id 없음)·고치기. 고친 내용은 연결한 모든 작품에 바로 반영된다 */
export async function saveMyWorld(input: unknown, id?: string): Promise<SaveWorldResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정이에요");
  if (!(await rateLimit(`world-save:${current.id}`, 120, 3600))) return fail("세계관을 너무 자주 저장하고 있어요. 잠시 후 다시 시도해 주세요");
  const saved = await saveWorld(current.id, input, typeof id === "string" ? id : undefined);
  if (!saved.ok) return saved;
  const { world, reviewIds } = saved.data;
  if (reviewIds.length) after(() => reviewLinkedWorks(reviewIds));
  refresh();
  return { ok: true, data: { world, reviewing: reviewIds.length } };
}

/**
 * 세계관 삭제. 연결한 작품은 연결만 풀리고, 공개 작품은 다시 심사한다.
 * 화면 새로 고침(refresh)은 하지 않는다: 세계관 수정 화면에서 지우면 그 화면이 잠깐 "찾을 수 없음"으로 바뀐다.
 * 지운 뒤에는 화면이 목록으로 옮기거나(내 세계관) 선택 목록을 다시 읽는다(캐릭터 제작 화면).
 */
export async function deleteMyWorld(id: string): Promise<ActionResult<{ unlinked: number; reviewing: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정이에요");
  const removed = await deleteWorld(current.id, String(id));
  if (!removed.ok) return fail(removed.error);
  const { unlinked, reviewIds } = removed.data;
  if (reviewIds.length) after(() => reviewLinkedWorks(reviewIds));
  return ok({ unlinked, reviewing: reviewIds.length });
}
