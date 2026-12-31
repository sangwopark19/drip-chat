import "server-only";
import { sql } from "drizzle-orm";
import { chatRooms, messages } from "@/db/schema";

/** 독자를 부르는 말(lib/reader-word.ts roomReaderWord)을 정하는 데 읽는 chat_rooms 컬럼. 다른 표를 함께 조인한 조회에서 쓴다 */
export const storyStart = {
  adScene: chatRooms.adScene,
  createdAt: chatRooms.createdAt,
  firstMessageAt: sql<Date | null>`(select min(${messages.createdAt}) from ${messages} where ${messages.roomId} = ${chatRooms.id})`
    .mapWith(messages.createdAt),
};
