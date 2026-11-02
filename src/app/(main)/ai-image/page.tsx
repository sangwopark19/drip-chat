import { Suspense } from "react";
import type { Metadata } from "next";
import { ImageStudio, type StudioTab } from "@/components/ai-image/studio";
import { Skeleton } from "@/components/ui/skeleton";
import { isMockMode } from "@/lib/ai/provider";
import { IMAGE_ASPECT_LABELS, IMAGE_MAX_COUNT, IMAGE_STYLES, listImageModels } from "@/lib/images";
import { getWallet } from "@/lib/points";
import { groupImageBatches, LIBRARY_LIMIT, listMyImageCharacters, listMyImages } from "@/lib/queries/images";
import { adultContentLevelFor, canSeeAdult, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "AI 이미지", description: "캐릭터 이미지와 에셋을 AI로 만들어 보세요" };

export default function AiImagePage({ searchParams }: PageProps<"/ai-image">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">AI 이미지</h1>
        <p className="text-sm text-muted-foreground">캐릭터의 대표 이미지와 감정 에셋을 직접 만들어 보세요.</p>
      </div>
      <Suspense fallback={<StudioSkeleton />}>
        <Studio searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const TABS: StudioTab[] = ["generate", "library", "history"];

function safePath(value: unknown) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : null;
}

async function Studio({ searchParams }: Pick<PageProps<"/ai-image">, "searchParams">) {
  const me = await requireUser("/ai-image");
  const query = await searchParams;
  const allowAdult = canSeeAdult(me);
  const [models, characters, images, wallet, adultLevel] = await Promise.all([
    listImageModels({ allowAdult }),
    listMyImageCharacters(me.id),
    listMyImages(me.id),
    getWallet(me.id),
    adultContentLevelFor(me, true),
  ]);

  // ?from=character-asset&characterId=...&returnTo=... : 결과를 바로 그 캐릭터 에셋으로 넣고 돌아간다.
  const assetCharacter =
    query.from === "character-asset" && typeof query.characterId === "string"
      ? characters.find((c) => c.id === query.characterId)
      : undefined;
  const target = assetCharacter
    ? {
        characterId: assetCharacter.id,
        characterName: assetCharacter.name.trim() || "이 캐릭터",
        returnTo: safePath(query.returnTo) ?? `/character/${assetCharacter.id}/edit?tab=assets`,
      }
    : null;
  const tab = TABS.find((t) => t === query.tab) ?? "generate";

  return (
    <ImageStudio
      config={{
        models,
        styles: IMAGE_STYLES.map(({ id, label }) => ({ id, label })),
        aspectLabels: IMAGE_ASPECT_LABELS,
        maxCount: IMAGE_MAX_COUNT,
        // 성인 이미지(세이프 모드 해제)는 성인 콘텐츠 수위가 노골적일 때만 고를 수 있다.
        canAdult: adultLevel === "explicit",
        mock: isMockMode(),
      }}
      characters={characters}
      images={images}
      batches={groupImageBatches(images)}
      libraryLimit={LIBRARY_LIMIT}
      balance={wallet.imageUsable}
      bonusBalance={wallet.bonus}
      initialTab={target ? "generate" : tab}
      target={target}
    />
  );
}

function StudioSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <Skeleton className="h-10 w-64 rounded-lg" />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
        <Skeleton className="h-[36rem] rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    </div>
  );
}
