import { Suspense } from "react";
import type { Metadata } from "next";
import { and, desc, eq, sql } from "drizzle-orm";
import { BlockList } from "@/components/settings/block-list";
import { SettingsCard, SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { db } from "@/db";
import { characters, contentBlocks, user, userBlocks } from "@/db/schema";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "차단 목록" };

export default function BlocksSettingsPage() {
  return (
    <SettingsPage
      title="차단 목록"
      description="차단한 크리에이터의 캐릭터·댓글·게시글과 차단한 캐릭터·태그는 목록과 검색에 보이지 않아요."
    >
      <Suspense fallback={<SettingsSkeleton blocks={1} />}>
        <BlocksContent />
      </Suspense>
    </SettingsPage>
  );
}

async function BlocksContent() {
  const me = await requireUser("/settings/blocks");
  const [users, chars, tags] = await Promise.all([
    db
      .select({ id: user.id, name: user.name, image: user.image })
      .from(userBlocks)
      .innerJoin(user, eq(user.id, userBlocks.blockedId))
      .where(eq(userBlocks.blockerId, me.id))
      .orderBy(desc(userBlocks.createdAt)),
    db
      .select({
        id: contentBlocks.value,
        name: characters.name,
        image: sql<string | null>`${characters.images} -> 0 ->> 'url'`,
        found: characters.id,
      })
      .from(contentBlocks)
      .leftJoin(characters, sql`${characters.id}::text = ${contentBlocks.value}`)
      .where(and(eq(contentBlocks.userId, me.id), eq(contentBlocks.kind, "character")))
      .orderBy(desc(contentBlocks.createdAt)),
    db
      .select({ value: contentBlocks.value })
      .from(contentBlocks)
      .where(and(eq(contentBlocks.userId, me.id), eq(contentBlocks.kind, "tag")))
      .orderBy(desc(contentBlocks.createdAt)),
  ]);

  return (
    <SettingsCard>
      <BlockList
        users={users}
        characters={chars.map((c) => ({
          id: c.id,
          name: c.name ?? "",
          image: c.found ? c.image : null,
          available: Boolean(c.found),
        }))}
        tags={tags.map((t) => t.value)}
      />
    </SettingsCard>
  );
}
