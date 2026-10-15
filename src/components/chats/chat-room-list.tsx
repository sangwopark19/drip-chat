import Link from "next/link";
import { MessageCircleDashed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { parseAssistantText } from "@/lib/chat-format";
import { relativeTime } from "@/lib/format";
import { DeleteRoomButton } from "./delete-room-button";

export type ChatRoomItem = {
  id: string;
  title: string;
  characterName: string;
  characterImage: string | null;
  lastMessageAt: Date;
  messageCount: number;
  lastMessage: string | null;
};

/** 마지막 메시지 한 줄 미리보기: 상태 태그·지문 기호를 걷어낸다. */
function preview(text: string | null) {
  if (!text) return "";
  return parseAssistantText(text).body.replaceAll("*", "").replace(/\s+/g, " ").trim();
}

export function ChatRoomList({ rooms }: { rooms: ChatRoomItem[] }) {
  if (rooms.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
          <MessageCircleDashed className="size-6" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">아직 시작한 대화가 없어요</p>
          <p className="text-sm text-muted-foreground">마음에 드는 캐릭터를 찾아 첫 마디를 건네 보세요.</p>
        </div>
        <Button asChild className="bg-brand mt-1 rounded-xl px-4 font-semibold text-white">
          <Link href="/">캐릭터 둘러보기</Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-1">
      {rooms.map((r) => {
        const text = preview(r.lastMessage);
        return (
          <li key={r.id} className="group flex items-center gap-1 rounded-2xl pr-2 transition-colors hover:bg-muted/50">
            <Link href={`/chat/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-3">
              {r.characterImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={r.characterImage}
                  alt=""
                  loading="lazy"
                  className="size-14 shrink-0 rounded-full bg-muted object-cover ring-1 ring-border"
                />
              ) : (
                <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-lg font-bold text-muted-foreground ring-1 ring-border">
                  {r.characterName.slice(0, 1)}
                </span>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 truncate font-semibold">
                    {r.characterName}
                    {r.title && <span className="ml-1.5 text-sm font-normal text-muted-foreground">{r.title}</span>}
                  </p>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{relativeTime(r.lastMessageAt)}</span>
                </div>
                <p className="truncate text-sm text-muted-foreground">{text || "대화를 시작해 보세요"}</p>
              </div>
            </Link>
            <DeleteRoomButton roomId={r.id} characterName={r.characterName} />
          </li>
        );
      })}
    </ul>
  );
}
