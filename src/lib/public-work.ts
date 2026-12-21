import type { Character } from "@/db/schema";
import { pairingBadges, pairingsFor } from "@/lib/pairing";

export const PUBLIC_ORIGIN = "https://areun.ai";

/** 로그인한 제작자나 관리자도 공개 링크를 만들 때는 익명 목록과 동일한 기준을 적용한다. */
export function isPublicWork(work: Pick<Character, "status" | "visibility" | "reviewStatus" | "moderation" | "isAdult">) {
  return work.status === "published" && work.visibility === "public" &&
    work.reviewStatus === "approved" && work.moderation === "ok" && !work.isAdult;
}

export function publicTitle(work: { name: string; pairing: string; category?: { name: string } | null; tags: string[] }) {
  const labels = [...new Set([...pairingBadges(work.pairing), work.category?.name, ...work.tags].filter(Boolean))];
  return [work.name, ...labels.slice(0, 3), "AI 캐릭터 대화"].join(" · ");
}

export function suppliedGenres(works: { pairing: string; isExclusive: boolean; romance: boolean }[]) {
  const paths = ["bl", "hl", "gl"].filter(key => works.some(w => pairingsFor(key)?.some(value => w.pairing === value)));
  if (works.some(w => w.romance)) paths.push("romance");
  if (works.some(w => w.isExclusive)) paths.push("drip-only");
  return paths;
}
