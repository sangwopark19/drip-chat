import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { FortuneFlow } from "@/components/fortune/fortune-flow";
import { FortuneStage, PreviewBanner } from "@/components/fortune/stage";
import { Skeleton } from "@/components/ui/skeleton";
import { fortuneAccess, fortuneStory } from "@/lib/fortune/access";
import { FORTUNE_CHARACTERS } from "@/lib/fortune/characters";
import { FORTUNE_KINDS, type FortuneKind } from "@/lib/fortune/shared";
import { kstDay } from "@/lib/points";

const isKind = (value: string): value is FortuneKind => (FORTUNE_KINDS as readonly string[]).includes(value);

export function generateStaticParams() {
  return FORTUNE_KINDS.map((kind) => ({ kind }));
}

export async function generateMetadata({ params }: PageProps<"/fortune/[kind]">): Promise<Metadata> {
  const { kind } = await params;
  if (!isKind(kind)) return {};
  const character = FORTUNE_CHARACTERS[kind];
  return { title: `새해 ${character.kind} 운세`, description: `${character.name}에게 듣는 2027년 ${character.kind} 운세예요. 무료로 볼 수 있어요.` };
}

export default function FortuneKindPage({ params }: PageProps<"/fortune/[kind]">) {
  return (
    <FortuneStage>
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Flow params={params} />
      </Suspense>
    </FortuneStage>
  );
}

async function Flow({ params }: Pick<PageProps<"/fortune/[kind]">, "params">) {
  const { kind } = await params;
  if (!isKind(kind)) notFound();
  const { me, state, usable, preview } = await fortuneAccess();
  if (!usable && state === "hidden") notFound();
  if (!usable) redirect("/fortune");
  return (
    <>
      {preview && <PreviewBanner>관리자 미리보기예요. 지금은 이용자에게 보이지 않아요.</PreviewBanner>}
      <FortuneFlow kind={kind} member={Boolean(me)} today={kstDay()} story={await fortuneStory(kind)} />
    </>
  );
}
