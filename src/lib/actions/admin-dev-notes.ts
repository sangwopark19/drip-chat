"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import {
  DevNoteError,
  deleteDevNote as removeNote,
  deleteRoadmapItem as removeRoadmap,
  feedbackLinkOptions,
  latestDevNoteMemo,
  saveDevNote as storeNote,
  saveRoadmapItem as storeRoadmap,
} from "@/lib/dev-notes/data";
import { announceDevNote, type DiscordPostResult } from "@/lib/dev-notes/discord";
import { devNoteSchema, roadmapSchema, type DevNoteInput, type RoadmapInput } from "@/lib/dev-notes/shared";
import type { FeedbackCategory } from "@/lib/feedback/options";
import { currentAdmin, firstIssue, logAdminAction, NOT_ADMIN } from "./admin-guard";
import { fail, ok, type ActionResult } from "./result";

const uuid = z.string().uuid();

const DISCORD_LOG: Record<DiscordPostResult, string> = {
  posted: " · 디스코드 게시",
  skipped: "",
  unconfigured: " · 디스코드 주소 없음",
  failed: " · 디스코드 게시 실패",
};

function failure(err: unknown) {
  if (err instanceof DevNoteError) return fail(err.message);
  throw err;
}

export async function saveDevNote(input: DevNoteInput): Promise<ActionResult<{ id: string; notified: number; discord: DiscordPostResult }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = devNoteSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  try {
    const result = await storeNote(parsed.data);
    latestDevNoteMemo.clear();
    // 노트 저장이 끝난 뒤 처음 공개된 노트만 디스코드에 올린다. 실패해도 저장은 그대로다.
    const discord = await announceDevNote(result.id);
    await logAdminAction(
      admin,
      "dev_note",
      result.id,
      parsed.data.id ? "개발자 노트 수정" : "개발자 노트 작성",
      `${parsed.data.published ? "공개" : "비공개"} · 알림 ${result.notified}명${DISCORD_LOG[discord]}`,
    );
    refresh();
    return ok({ ...result, discord });
  } catch (err) {
    return failure(err);
  }
}

export async function deleteDevNote(id: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  await removeNote(id);
  latestDevNoteMemo.clear();
  await logAdminAction(admin, "dev_note", id, "개발자 노트 삭제");
  refresh();
  return ok(undefined);
}

export async function saveRoadmapItem(input: RoadmapInput): Promise<ActionResult<{ id: string }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = roadmapSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  try {
    const row = await storeRoadmap(parsed.data);
    refresh();
    return ok(row);
  } catch (err) {
    return failure(err);
  }
}

/** 노트 작성 창의 피드백 검색: 최근 목록 밖의 오래된 피드백도 제목·작성자로 찾는다. */
export async function searchFeedbackForNote(query: string): Promise<ActionResult<{ id: string; title: string; category: FeedbackCategory; owner: string; createdAt: string }[]>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const search = z.string().trim().min(1).max(100).safeParse(query);
  if (!search.success) return ok([]);
  const rows = await feedbackLinkOptions({ limit: 50, search: search.data });
  return ok(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })));
}

export async function deleteRoadmapItem(id: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  await removeRoadmap(id);
  refresh();
  return ok(undefined);
}
