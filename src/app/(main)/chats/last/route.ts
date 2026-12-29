import { redirect } from "next/navigation";
import { recentResumes } from "@/lib/queries/home";
import { requireUser } from "@/lib/session";

/** 마지막으로 이야기하던 방(고정한 방이 있으면 그 방)으로 보낸다. 재방문 메일처럼 방 주소를 적을 수 없는 곳에서 쓴다. */
export async function GET() {
  const me = await requireUser("/chats/last");
  const [room] = await recentResumes(me, 1);
  redirect(room ? `/chat/${room.roomId}` : "/chats");
}
