import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { GENDER_COOKIE } from "@/lib/config";
import { randomCharacterId } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

/** 노출 가능한 캐릭터 중 하나로 무작위 이동 (홈 '랜덤 캐릭터' 버튼) */
export async function GET(request: NextRequest) {
  const [viewer, cookieStore] = await Promise.all([getCurrentUser(), cookies()]);
  const saved = cookieStore.get(GENDER_COOKIE)?.value;
  const gender = ["all", "female", "male"].includes(saved ?? "") ? saved! : (viewer?.preferredGender ?? "all");
  // 성향에 맞는 캐릭터가 없으면 전체에서 고른다.
  const id = (await randomCharacterId(viewer, gender)) ?? (gender !== "all" ? await randomCharacterId(viewer) : null);
  const target = request.nextUrl.clone();
  target.pathname = id ? `/character/${id}` : "/";
  target.search = "";
  const response = NextResponse.redirect(target, 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
