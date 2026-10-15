import { Suspense } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { banners } from "@/db/schema";
import { BannerCarousel } from "@/components/discover/banner-carousel";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { GenderPreferenceDialog, GenderSwitch } from "@/components/discover/gender-preference";
import { CharacterRow, RowSkeleton } from "@/components/discover/section";
import { Skeleton } from "@/components/ui/skeleton";
import { GENDER_COOKIE } from "@/lib/config";
import { listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export default function HomePage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <Suspense fallback={<Skeleton className="aspect-[2.4/1] w-full rounded-2xl sm:aspect-[3.2/1]" />}>
        <Banners />
      </Suspense>
      <DiscoverTabs />
      <Suspense
        fallback={
          <div className="flex flex-col gap-8">
            <RowSkeleton />
            <RowSkeleton />
          </div>
        }
      >
        <HomeSections />
      </Suspense>
    </div>
  );
}

async function Banners() {
  await connection();
  const rows = await db.select().from(banners).where(eq(banners.active, true)).orderBy(asc(banners.sortOrder));
  return <BannerCarousel banners={rows} />;
}

async function HomeSections() {
  const [viewer, cookieStore] = await Promise.all([getCurrentUser(), cookies()]);
  const saved = cookieStore.get(GENDER_COOKIE)?.value;
  const gender = ["all", "female", "male"].includes(saved ?? "") ? saved! : (viewer?.preferredGender ?? "all");
  const base = { viewer, gender, limit: 15 } as const;

  const [trendingNew, popular, newest, official, female, male, fantasy, romance] = await Promise.all([
    listCharacters({ ...base, publishedWithinDays: 30, sort: "popular" }),
    listCharacters({ ...base, sort: "popular" }),
    listCharacters({ ...base, sort: "new" }),
    listCharacters({ ...base, officialOnly: true, sort: "popular" }),
    gender !== "male" ? listCharacters({ viewer, gender: "female", sort: "likes", limit: 15 }) : [],
    gender !== "female" ? listCharacters({ viewer, gender: "male", sort: "likes", limit: 15 }) : [],
    listCharacters({ ...base, categoryId: "fantasy", sort: "popular" }),
    listCharacters({ ...base, categoryId: "romance", sort: "popular" }),
  ]);

  return (
    <div className="flex flex-col gap-9 pb-10">
      <GenderPreferenceDialog initialOpen={!saved} />
      <div className="-mb-5 flex justify-end">
        <GenderSwitch value={gender} />
      </div>
      <CharacterRow title="지금 뜨는 신작" href="/ranking?type=new" items={trendingNew} />
      <CharacterRow title="실시간 인기 캐릭터" href="/ranking" items={popular} />
      <CharacterRow title="드립 공식 캐릭터" href="/official" items={official} />
      <CharacterRow title="여성향 인기 TOP" href="/ranking?gender=female" items={female} />
      <CharacterRow title="남성향 인기 TOP" href="/ranking?gender=male" items={male} />
      <CharacterRow title="판타지 세계로" href="/category/fantasy" items={fantasy} />
      <CharacterRow title="설레는 로맨스" href="/category/romance" items={romance} />
      <CharacterRow title="방금 올라온 캐릭터" href="/new" items={newest} />
    </div>
  );
}
