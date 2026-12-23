import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { MySaju } from "@/components/fortune/my-saju";
import { FortuneStage, PreviewBanner } from "@/components/fortune/stage";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fortuneAccess, fortuneStory } from "@/lib/fortune/access";
import { signPass } from "@/lib/fortune/pass";
import { getSajuProfile } from "@/lib/fortune/profile";
import { buildReading, type FortuneFacts } from "@/lib/fortune/reading";
import { turnsUsed } from "@/lib/fortune/usage";
import { digest } from "@/lib/guest/store";
import { kstDay } from "@/lib/points";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "내 사주", robots: { index: false } };

export default function MySajuPage() {
  return (
    <FortuneStage>
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Saved />
      </Suspense>
    </FortuneStage>
  );
}

async function Saved() {
  const me = await requireUser("/me/saju");
  const [profile, { usable }, story] = await Promise.all([getSajuProfile(me.id), fortuneAccess(), fortuneStory("saju")]);
  if (!profile) return <Empty usable={usable} />;
  const today = kstDay();
  const facts: FortuneFacts = { kind: "saju", saju: profile.result };
  // 저장한 사주의 질문 횟수는 하루마다 새로 센다.
  const id = digest(`fortune:saved:${me.id}:${today}`);
  const [pass, used] = await Promise.all([signPass({ id, facts, turns: [], saved: true }), turnsUsed(id)]);
  return (
    <>
      {profile.outdated && <PreviewBanner>저장한 뒤 기본 프로필의 생년월일이나 성별이 바뀌었어요. 아래는 바뀌기 전 정보로 본 결과예요.</PreviewBanner>}
      <MySaju view={{ reading: buildReading(facts, today), pass, turnsUsed: used, savable: false }} story={story} others={usable} />
    </>
  );
}

function Empty({ usable }: { usable: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 py-24 text-center">
      <h1 className="font-serif text-2xl text-accent-foreground">저장한 사주가 없어요</h1>
      <Button asChild className="h-11 rounded-xl px-5"><Link href={usable ? "/fortune/saju" : "/me"}>{usable ? "사주 보러 가기" : "마이페이지로 가기"}</Link></Button>
    </div>
  );
}
