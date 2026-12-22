import "server-only";
import { sql } from "drizzle-orm";
import { chatGenerations } from "@/db/schema";

/** 라우트 제한 300초에 여유를 둔다. 복구 여부는 DB 시계로 판정한다. */
export const STALE_AFTER_MS = 330_000;
export const staleGeneration = sql<boolean>`${chatGenerations.createdAt} < now() - (${STALE_AFTER_MS}::int * interval '1 millisecond')`;
