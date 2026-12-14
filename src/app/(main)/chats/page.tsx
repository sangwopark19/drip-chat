import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ChatRoomList, type ChatRoomItem } from "@/components/chats/chat-room-list";
import { ChatsEmpty } from "@/components/chats/chats-empty";
import { Skeleton } from "@/components/ui/skeleton";
import { roomLine } from "@/lib/chat-list";
import { homeSerif } from "@/lib/fonts";
import { PAIRING_COOKIE, resolvePairingFilter } from "@/lib/pairing";
import { characterAccess } from "@/lib/queries/characters";
import { listRooms } from "@/lib/queries/chats";
import { firstChatPicks } from "@/lib/queries/home";
import { requireUser } from "@/lib/session";
import { activeStatusWindow } from "@/lib/status-window";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "채팅 목록" };

/*
 * 채팅 목록. 위 '이어서 대화하기'는 지금 열 수 있는 최근 방을 홈 이어하기와 같은 대사 카드로,
 * 아래 '지난 대화'는 나머지 방을 촘촘한 목록으로 보여 준다 (components/chats/chat-room-list.tsx, lib/chat-list.ts).
 * 대화가 하나도 없으면 첫 대화로 권할 캐릭터 카드를 보여 준다 (components/chats/chats-empty.tsx).
 */
export default function ChatsPage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8")}>
      <Suspense fallback={<ChatsSkeleton />}>
        <Rooms />
      </Suspense>
    </div>
  );
}

async function Rooms() {
  const me = await requireUser("/chats");
  const rows = await listRooms(me.id);

  if (!rows.length) {
    const saved = (await cookies()).get(PAIRING_COOKIE)?.value;
    const picks = await firstChatPicks(me, resolvePairingFilter(saved, me.preferredPairing));
    return <ChatsEmpty picks={picks} />;
  }

  const rooms: ChatRoomItem[] = rows.map((r) => {
    const access = characterAccess(
      {
        status: r.characterStatus,
        visibility: r.characterVisibility,
        moderation: r.characterModeration,
        reviewStatus: r.characterReviewStatus,
        isAdult: r.characterIsAdult,
        creatorId: r.characterCreatorId,
      },
      me,
    );
    // 성인작 보기가 꺼져 있으면 성인 캐릭터 대화의 이미지·미리보기를 가린다.
    // 사이트가 성인 콘텐츠를 숨기는 중(adult_closed)이면 19·성인 표시 없이 '대화 불가'로만 보인다.
    const closed = access === "adult_closed";
    const adultHidden = access.startsWith("adult") && !closed;
    const hidden = adultHidden || closed;
    const last = hidden
      ? { line: "", quoted: false, mine: false }
      : roomLine(r.lastMessage, r.lastRole, {
          format: r.lastFormat,
          commandName: r.lastCommandName,
          cast: r.characterSpeakers?.map((m) => ({ name: String(m.name ?? ""), aliases: Array.isArray(m.aliases) ? m.aliases : [] })),
          characterName: r.characterName,
          statusWindow: Boolean(activeStatusWindow(r.characterStatusWindow)),
          names: { user: r.previewUserName || me.name || "나", char: r.characterName },
        });
    return {
      id: r.id,
      title: r.title,
      characterName: r.characterName,
      characterImage: hidden ? null : r.characterImage,
      pairing: r.characterPairing,
      lastMessageAt: r.lastMessageAt,
      ...last,
      adultHidden,
      status: access === "ok" ? "ok" : access === "deleted" ? "deleted" : access === "violated" ? "violated" : adultHidden ? "adult" : "private",
      personaName: r.personaName,
      noteLabel: r.noteTitle ?? (r.hasRoomMemo ? "방 전용 메모" : null),
    };
  });
  return <ChatRoomList rooms={rooms} />;
}

function ChatsSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-7 w-28" />
      <Skeleton className="h-10 w-full rounded-xl" />
      <div className="grid gap-3 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl lg:h-60" />
        ))}
      </div>
      <div className="flex flex-col gap-1">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 py-2.5">
            <Skeleton className="h-16 w-12 shrink-0 rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
