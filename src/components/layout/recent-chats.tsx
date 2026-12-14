import Link from "next/link";
import { AvatarImg } from "@/components/common/avatar-img";
import { getRecentRooms } from "@/lib/queries/chats";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { NAV_HEADING, NAV_ROW } from "./nav-items";

/** 사이드바·햄버거 메뉴 '최근 대화' (로그인 사용자만) */
export async function RecentChats() {
  const current = await getCurrentUser();
  if (!current) return null;
  const rooms = await getRecentRooms(current.id, 12, { allowAdult: canSeeAdult(current), excludeAdult: !current.adultContentVisible });
  if (!rooms.length) return null;
  return (
    <div role="group" aria-label="최근 대화" className="flex flex-col gap-0.5">
      <p aria-hidden className={NAV_HEADING}>
        최근 대화
      </p>
      {rooms.map((r) => (
        <Link key={r.id} href={`/chat/${r.id}`} className={cn(NAV_ROW, "gap-2.5 text-[13px] text-foreground/75")}>
          <AvatarImg src={r.characterImage} name={r.characterName} className="size-6 shrink-0" />
          <span className="truncate">{r.title || r.characterName}</span>
        </Link>
      ))}
    </div>
  );
}
