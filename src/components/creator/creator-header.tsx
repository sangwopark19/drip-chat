import Link from "next/link";
import { Award, Pencil, UserPlus } from "lucide-react";
import { GradeBadge, UserBadge } from "@/components/badges/user-badge";
import { DonateButton } from "@/components/donation/donate-button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { compactNumber } from "@/lib/format";
import type { CreatorProfileData } from "@/lib/queries/creator";
import { CreatorMenu } from "./creator-menu";
import { FollowButton } from "./follow-button";
import { ShareButton } from "./share-button";

export type CreatorRelation = {
  isSelf: boolean;
  loggedIn: boolean;
  following: boolean;
  blockedByMe: boolean;
  blockedMe: boolean;
};

export function CreatorHeader({ creator, relation }: { creator: CreatorProfileData; relation: CreatorRelation }) {
  const stats = [
    { label: "팔로워", value: creator.followers },
    { label: "팔로잉", value: creator.following },
    { label: "캐릭터", value: creator.characters },
    { label: "누적 대화", value: creator.totalChats },
  ];
  const path = `/creator/${creator.id}`;
  const restricted = relation.blockedByMe || relation.blockedMe;

  return (
    <section className="relative overflow-hidden rounded-3xl border border-border/70 bg-card">
      <div aria-hidden className="bg-brand h-24 opacity-30 sm:h-28" />
      <div className="flex flex-col gap-5 px-5 pb-6 sm:px-7">
        <div className="-mt-12 flex items-end justify-between gap-3">
          <Avatar className="size-24 ring-4 ring-card">
            <AvatarImage src={creator.image ?? undefined} alt="" />
            <AvatarFallback className="bg-brand text-3xl font-bold text-white">{creator.name.slice(0, 1)}</AvatarFallback>
          </Avatar>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ShareButton path={path} title={`${creator.name} | 크리에이터`} iconOnly />
            {relation.isSelf ? (
              <>
                <Button asChild variant="outline" size="icon-lg" className="rounded-full" aria-label="배지 관리">
                  <Link href="/badges">
                    <Award />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="lg" className="rounded-full px-4">
                  <Link href="/me">
                    <Pencil /> 프로필 수정
                  </Link>
                </Button>
              </>
            ) : (
              <>
                <CreatorMenu creatorId={creator.id} creatorName={creator.name} loggedIn={relation.loggedIn} blocked={relation.blockedByMe} />
                {!restricted &&
                  (relation.loggedIn ? (
                    <FollowButton creatorId={creator.id} following={relation.following} />
                  ) : (
                    <Button asChild className="bg-brand h-9 rounded-full px-4 font-semibold text-white">
                      <Link href={`/login?next=${encodeURIComponent(path)}`}>
                        <UserPlus /> 팔로우
                      </Link>
                    </Button>
                  ))}
              </>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h1 className="truncate text-xl font-bold sm:text-2xl">{creator.name}</h1>
            <UserBadge badge={creator.badge} showName />
            <GradeBadge grade={creator.grade} />
            {creator.supporter && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400 ring-1 ring-amber-500/30">서포터</span>
            )}
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
            {creator.bio || "아직 소개가 없어요."}
          </p>
        </div>
        <dl className="grid grid-cols-4 divide-x rounded-2xl border bg-muted/30 py-3">
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col-reverse items-center gap-0.5 px-1">
              <dt className="text-[11px] text-muted-foreground sm:text-xs">{s.label}</dt>
              <dd className="text-base font-bold tabular-nums sm:text-lg">{compactNumber(s.value)}</dd>
            </div>
          ))}
        </dl>
        {!relation.isSelf && !restricted && (
          <DonateButton
            target={{ userId: creator.id, name: creator.name }}
            loggedIn={relation.loggedIn}
            loginNext={path}
            className="w-full sm:w-auto sm:self-start"
          >
            {creator.name}님 후원하기
          </DonateButton>
        )}
      </div>
    </section>
  );
}
