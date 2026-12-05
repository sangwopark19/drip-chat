import { Suspense } from "react";
import type { Metadata } from "next";
import { ChatRoomList, type ChatRoomItem } from "@/components/chats/chat-room-list";
import { Skeleton } from "@/components/ui/skeleton";
import { chatPreview } from "@/lib/chat-preview";
import { characterAccess } from "@/lib/queries/characters";
import { listRooms } from "@/lib/queries/chats";
import { requireUser } from "@/lib/session";
import { activeStatusWindow } from "@/lib/status-window";

export const metadata: Metadata = { title: "채팅 목록" };

export default function ChatsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 py-6 sm:px-6 sm:py-8">
      <Suspense fallback={<ChatsSkeleton />}>
        <Rooms />
      </Suspense>
    </div>
  );
}

async function Rooms() {
  const me = await requireUser("/chats");
  const rows = await listRooms(me.id);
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
    return {
      id: r.id,
      title: r.title,
      characterName: r.characterName,
      characterImage: adultHidden || closed ? null : r.characterImage,
      lastMessageAt: r.lastMessageAt,
      messageCount: r.messageCount,
      preview:
        adultHidden || closed
          ? ""
          : chatPreview(r.lastMessage, {
              commandName: r.lastCommandName,
              cast: r.characterSpeakers?.map((m) => ({ name: String(m.name ?? ""), aliases: Array.isArray(m.aliases) ? m.aliases : [] })),
              characterName: r.characterName,
              statusWindow: Boolean(activeStatusWindow(r.characterStatusWindow)),
            }),
      adultHidden,
      isAdult: r.characterIsAdult && !closed,
      status: access === "ok" ? "ok" : access === "deleted" ? "deleted" : access === "violated" ? "violated" : adultHidden ? "adult" : "private",
      personaName: r.personaName,
      noteLabel: r.noteTitle ?? (r.hasRoomMemo ? "방 전용 메모" : null),
    };
  });
  return <ChatRoomList rooms={rooms} />;
}

function ChatsSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-7 w-28" />
      <Skeleton className="h-10 w-full rounded-xl" />
      <div className="flex flex-col gap-1">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 p-3">
            <Skeleton className="size-14 shrink-0 rounded-full" />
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
