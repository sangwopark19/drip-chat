import "server-only";
import { sql } from "drizzle-orm";
import { chatRooms, messages } from "@/db/schema";

/**
 * 독자를 부르는 말(lib/reader-word.ts roomReaderWord)을 정하는 데 읽는 chat_rooms 컬럼. 다른 표를 함께 조인한 조회에서 쓴다.
 * createdAt은 이 방과, 이 방이 갈라져 나온 방들(branched_from)을 거슬러 올라가 가장 이른 방 만든 시각이다.
 * 분기한 방은 새로 만든 시각을 갖고 메시지만 원래 시각으로 복사되므로, 옛 방을 만들어 두고 기준 시각 뒤에 첫 말을 보낸
 * 이야기에서 갈라 나와도 쓰던 말을 이어 가려면 원래 방의 시각을 봐야 한다. 원래 방이 지워졌으면 거기서 멈춘다.
 */
export const storyStart = {
  adScene: chatRooms.adScene,
  // 분기하지 않은 방(거의 모든 방)은 거슬러 올라가는 조회를 아예 돌리지 않는다.
  createdAt: sql<Date>`case when ${chatRooms.branchedFrom} is null then ${chatRooms.createdAt} else (
    with recursive story as (
      select r.branched_from, r.created_at, 0 as depth from chat_rooms r where r.id = ${chatRooms.id}
      union all
      select p.branched_from, p.created_at, s.depth + 1 from chat_rooms p join story s on p.id = s.branched_from where s.depth < 100
    ) select min(created_at) from story
  ) end`.mapWith(chatRooms.createdAt),
  firstMessageAt: sql<Date | null>`(select min(${messages.createdAt}) from ${messages} where ${messages.roomId} = ${chatRooms.id})`
    .mapWith(messages.createdAt),
};
