import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { asc, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { listableWhere, romanceWhere } from "@/lib/queries/characters";
import { PUBLIC_ORIGIN, suppliedGenres } from "@/lib/public-work";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // 숨김·심사 변경 직후 이전 목록을 정적 캐시에서 계속 제공하지 않는다.
  await connection();
  const works = await db.select({
    id: characters.id,
    updatedAt: characters.updatedAt,
    pairing: characters.pairing,
    isExclusive: characters.isExclusive,
    romance: sql<boolean>`(${romanceWhere()}) is true`,
  }).from(characters).where(listableWhere(null)).orderBy(asc(characters.id));
  return [
    ...["", "pricing", ...suppliedGenres(works)].map(path => ({ url: `${PUBLIC_ORIGIN}/${path}` })),
    ...works.map(work => ({ url: `${PUBLIC_ORIGIN}/character/${work.id}`, lastModified: work.updatedAt })),
  ];
}
