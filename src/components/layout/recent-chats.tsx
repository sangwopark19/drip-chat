import Link from "next/link";
import { FaceImg } from "@/components/common/face-img";
import { getRecentRooms } from "@/lib/queries/chats";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { NAV_HEADING, NAV_ROW } from "./nav-items";

/** 사이드바·햄버거 메뉴 '최근 대화' (로그인 사용자만) */
export async function RecentChats() {
  const current = await getCurrentUser();
  if (!current) return null;
  const rooms = await getRecentRooms(current, 12);
  if (!rooms.length) return null;
  return (
    <div role="group" aria-label="최근 대화" className="flex flex-col gap-0.5">
      <p aria-hidden className={NAV_HEADING}>
        최근 대화
      </p>
      {rooms.map((r) => (
        <Link data-track-mask key={r.id} href={`/chat/${r.id}`} className={cn(NAV_ROW, "gap-2.5 text-[13px] text-foreground/75")}>
          <FaceImg src={r.characterImage} face={r.characterFace} name={r.characterName} className="size-6 shrink-0" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{r.characterName}</span>
            {r.title && r.title !== r.characterName && <span className="block truncate text-xs text-muted-foreground">{r.title}</span>}
          </span>
        </Link>
      ))}
    </div>
  );
}
