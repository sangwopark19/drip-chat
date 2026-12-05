"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/session";
import { releaseUploads } from "@/lib/upload-quota";
import { fail, ok, type ActionResult } from "./result";

const urlsSchema = z.array(z.string().max(1000)).max(200);

/**
 * 제작 화면에서 뺀 이미지 중 오늘 올렸고 아무 데서도 쓰지 않는 내 업로드를 지우고 하루 업로드 한도를 돌려준다.
 * 주소는 화면이 보내지만, 소유·오늘 업로드·쓰는 곳 확인은 모두 서버가 한다(lib/upload-quota.ts releaseUploads).
 */
export async function releaseEditorUploads(urls: unknown): Promise<ActionResult<{ releasedKb: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = urlsSchema.safeParse(urls);
  if (!parsed.success) return fail("잘못된 요청입니다");
  return ok({ releasedKb: await releaseUploads(current.id, parsed.data) });
}
