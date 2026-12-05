import { Suspense } from "react";
import type { Metadata } from "next";
import { ChatRoomList, type ChatRoomItem } from "@/components/chats/chat-room-list";
import { Skeleton } from "@/components/ui/skeleton";
import { stripSpeakerMarkers } from "@/lib/cast-format";
import { withoutCommand } from "@/lib/chat-commands";
import { parseAssistantText } from "@/lib/chat-format";
import { plainText } from "@/lib/chat-markdown";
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

/**
 * 마지막 메시지 한 줄 미리보기: 상태 태그·마크다운 기호·이미지를 걷어낸다. 고정 상태창 태그는 상태창을 켠 작품만 빼고,
 * 인물 카드가 있는 작품은 화자 표시(@이름@)도 뺀다.
 */
function preview(text: string | null, commandName: string | null, hasCast: boolean, statusWindow: boolean) {
  if (!text) return "";
  // 마지막 메시지가 단축어를 쓴 사용자 메시지면 명령 대신 "(시간 경과)"·"(제작자 단축어 이름)"처럼 보여 준다.
  const commands = commandName ? [{ id: "", name: commandName }] : [];
  const body = withoutCommand(parseAssistantText(text, { statusWindow }).body, commands);
  return plainText(hasCast ? stripSpeakerMarkers(body) : body).replace(/\s+/g, " ").trim().slice(0, 120);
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
          : preview(r.lastMessage, r.lastCommandName, r.characterHasCast, Boolean(activeStatusWindow(r.characterStatusWindow))),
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
