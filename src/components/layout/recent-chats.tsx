import Link from "next/link";
import { AvatarImg } from "@/components/common/avatar-img";
import { getRecentRooms } from "@/lib/queries/chats";
import { canSeeAdult, getCurrentUser } from "@/lib/session";

/** 사이드바 '최근 대화' (로그인 사용자만) */
export async function RecentChats() {
  const current = await getCurrentUser();
  if (!current) return null;
  const rooms = await getRecentRooms(current.id, 12, { allowAdult: canSeeAdult(current), excludeAdult: !current.adultContentVisible });
  if (!rooms.length) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">최근 대화</p>
      {rooms.map((r) => (
        <Link
          key={r.id}
          href={`/chat/${r.id}`}
          className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
        >
          <AvatarImg src={r.characterImage} name={r.characterName} className="size-6" />
          <span className="truncate">{r.title || r.characterName}</span>
        </Link>
      ))}
    </div>
  );
}
