import { cache } from "react";
import { connection } from "next/server";
import { latestDevNote } from "@/lib/dev-notes/data";
import { DEV_NOTE_FRESH_DAYS } from "@/lib/dev-notes/shared";
import { isNew } from "@/lib/format";

/** 사이드바와 모바일 메뉴가 같은 요청에서 한 번만 읽는다. */
const latestForRequest = cache(() => latestDevNote());

/** 최근 개발자 노트가 일주일 안이면 메뉴 옆에 NEW를 붙인다. */
export async function DevNoteNavBadge() {
  await connection();
  const note = await latestForRequest();
  if (!note || !isNew(note.publishedAt, DEV_NOTE_FRESH_DAYS)) return null;
  return (
    <span className="ml-auto rounded-full bg-primary px-1.5 text-[10px] font-bold leading-4 text-primary-foreground">
      NEW
      <span className="sr-only"> 새 개발자 노트</span>
    </span>
  );
}
