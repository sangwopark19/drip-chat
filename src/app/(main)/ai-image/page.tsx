import { Suspense } from "react";
import type { Metadata } from "next";
import { AiImageWorkspace, type WorkspaceTarget } from "@/components/ai-image/workspace";
import { Skeleton } from "@/components/ui/skeleton";
import { isMockMode } from "@/lib/ai/provider";
import { imageTierPrices } from "@/lib/images";
import { getWallet } from "@/lib/points";
import { listMyImageCharacters, listMyImages, workspaceBatches } from "@/lib/queries/images";
import { adultContentLevelFor, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "AI 이미지 만들기", description: "그림체를 고르고 장면을 적어 캐릭터 그림을 만들어 보세요" };

export default function AiImagePage({ searchParams }: PageProps<"/ai-image">) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <Workspace searchParams={searchParams} />
    </Suspense>
  );
}

function safePath(value: unknown) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : null;
}

async function Workspace({ searchParams }: Pick<PageProps<"/ai-image">, "searchParams">) {
  const me = await requireUser("/ai-image");
  const query = await searchParams;
  const [prices, characters, images, wallet, adultLevel] = await Promise.all([
    imageTierPrices(),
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
  const target: WorkspaceTarget | null = assetCharacter
    ? {
        kind: "character",
        characterId: assetCharacter.id,
        characterName: assetCharacter.name.trim() || "이 작품",
        returnTo: safePath(query.returnTo) ?? `/character/${assetCharacter.id}/edit?tab=assets`,
      }
    : null;

  return (
    <AiImageWorkspace
      config={{
        proCost: prices.pro,
        normalCost: prices.normal,
        // 성인 이미지(세이프 모드 해제)는 성인 콘텐츠 수위가 노골적일 때만 고를 수 있다.
        canAdult: adultLevel === "explicit",
        mock: isMockMode(),
      }}
      characters={characters}
      initialBatches={workspaceBatches(images)}
      initialWallet={{ paid: wallet.imageUsable, bonus: wallet.bonus }}
      target={target}
    />
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background lg:left-[var(--sidebar-width)]">
      <div className="flex h-14 shrink-0 items-center border-b border-border px-3 lg:h-[60px]">
        <Skeleton className="h-6 w-36" />
      </div>
      <div className="flex flex-1 gap-5 p-5">
        <Skeleton className="h-[28rem] flex-1 rounded-card" />
        <Skeleton className="hidden h-[36rem] w-[340px] rounded-card lg:block" />
      </div>
    </div>
  );
}
