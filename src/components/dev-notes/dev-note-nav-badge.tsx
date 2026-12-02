import { connection } from "next/server";
import { latestDevNoteMemo } from "@/lib/dev-notes/data";
import { DEV_NOTE_FRESH_DAYS } from "@/lib/dev-notes/shared";
import { isNew } from "@/lib/format";

/** 최근 개발자 노트가 일주일 안이면 메뉴 옆에 NEW를 붙인다. 최근 노트는 인스턴스에서 기억하고, 못 읽으면 표시만 숨긴다. */
export async function DevNoteNavBadge() {
  await connection();
  const note = await latestDevNoteMemo.get();
  if (!note || !isNew(note.publishedAt, DEV_NOTE_FRESH_DAYS)) return null;
  return (
    <span className="ml-auto rounded-full bg-primary px-1.5 text-[10px] font-bold leading-4 text-primary-foreground">
      NEW
      <span className="sr-only"> 새 개발자 노트</span>
    </span>
  );
}
