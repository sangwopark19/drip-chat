import { Suspense } from "react";
import type { Metadata } from "next";
import { ChatRoomList } from "@/components/chats/chat-room-list";
import { Skeleton } from "@/components/ui/skeleton";
import { listRooms } from "@/lib/queries/chats";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "채팅 목록" };

export default function ChatsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 py-6 sm:px-6 sm:py-8">
      <h1 className="px-1 text-xl font-bold">채팅 목록</h1>
      <Suspense fallback={<ChatsSkeleton />}>
        <Rooms />
      </Suspense>
    </div>
  );
}

async function Rooms() {
  const me = await requireUser("/chats");
  const rooms = await listRooms(me.id);
  return <ChatRoomList rooms={rooms} />;
}

function ChatsSkeleton() {
  return (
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
  );
}
