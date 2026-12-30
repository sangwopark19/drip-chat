import "server-only";
import { eq, sql } from "drizzle-orm";
import { chatRooms, user } from "@/db/schema";

/** 방 생성 당시의 용도를 유지한다. 승격·권한 회수 후 이전 용도의 방을 다시 사용하지 않는다. */
export function currentRoomMode(userId: string) {
  return eq(chatRooms.adminTest, sql`(select ${user.role} = 'admin' from ${user} where ${user.id} = ${userId})`);
}

export const ordinaryRoom = eq(chatRooms.adminTest, false);
