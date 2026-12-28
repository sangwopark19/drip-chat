import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FortuneStage, PreviewBanner } from "@/components/fortune/stage";
import { Skeleton } from "@/components/ui/skeleton";
import { fortuneAccess } from "@/lib/fortune/access";
import { FORTUNE_CHARACTERS } from "@/lib/fortune/characters";
import { FORTUNE_KINDS, FORTUNE_NOTE } from "@/lib/fortune/shared";
import { viewsLeft } from "@/lib/fortune/usage";
import { fortuneViewer } from "@/lib/fortune/viewer";
import { kstDay } from "@/lib/points";

export const metadata: Metadata = {
  title: "아른 새해 운세",
  description: "마음에 드는 캐릭터에게 2027년 사주, 별자리, 타로 운세를 들어 보세요. 무료예요.",
};

export default function FortunePage() {
  return (
    <FortuneStage>
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <FortuneHome />
      </Suspense>
    </FortuneStage>
  );
}

async function FortuneHome() {
  const { me, state, usable, preview } = await fortuneAccess();
  if (!usable && state === "hidden") notFound();
  if (!usable) return <Ended member={Boolean(me)} />;
  const viewer = await fortuneViewer(me?.id ?? null, false);
  const left = viewer && (await viewsLeft(viewer, kstDay()));
  return (
    <>
      {preview && <PreviewBanner>관리자 미리보기예요. 지금은 이용자에게 보이지 않아요.</PreviewBanner>}
      <header className="flex flex-col gap-2 py-4 text-center">
        <p className="text-xs tracking-[.2em] text-primary">HAPPY NEW YEAR 2027</p>
        <h1 className="font-serif text-4xl text-accent-foreground">아른 새해 운세</h1>
        <p className="break-keep text-sm text-muted-foreground">마음에 드는 사람에게 2027년 운세를 들어 보세요. 무료예요.</p>
      </header>
      <ul className="flex flex-col gap-3">
        {FORTUNE_KINDS.map((kind) => {
          const character = FORTUNE_CHARACTERS[kind];
          return (
            <li key={kind}>
              <Link href={`/fortune/${kind}`} className="flex items-stretch overflow-hidden rounded-2xl border border-border bg-card hover:bg-accent">
                <Image src={character.image} alt="" width={256} height={384} priority className="h-36 w-28 shrink-0 object-cover object-top" />
                <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 p-4">
                  <span className="text-sm font-semibold text-primary">{character.kind}</span>
                  <span className="font-serif text-xl">{character.name}</span>
                  <span className="text-sm text-muted-foreground">{character.job}</span>
                  <span className="mt-1.5 text-xs text-muted-foreground">오늘 {left ? left[kind] : 1}번 더 볼 수 있어요</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="text-center text-xs text-muted-foreground">{FORTUNE_NOTE}</p>
    </>
  );
}

function Ended({ member }: { member: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 py-24 text-center">
      <h1 className="font-serif text-2xl text-accent-foreground">새해 운세가 끝났어요</h1>
      <p className="break-keep text-sm text-muted-foreground">함께해 주셔서 고마워요.{member && " 저장한 사주는 마이페이지에서 계속 볼 수 있어요."}</p>
      <Link href={member ? "/me/saju" : "/"} className="flex min-h-11 items-center text-sm text-primary underline underline-offset-4">{member ? "내 사주 보기" : "홈으로 가기"}</Link>
    </div>
  );
}
