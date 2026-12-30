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

/**
 * 제작자 프로필 머리. 좁은 화면은 가운데 정렬로 쌓고, 넓은 화면은 사진 | 이름·소개·수치 | 버튼으로 가로로 놓는다.
 * 수치는 작품 쪽(작품 수·누적 대화)을 앞에 둔 한 줄이다. 강조색 버튼은 팔로우 하나만 쓴다.
 */
export function CreatorHeader({ creator, relation }: { creator: CreatorProfileData; relation: CreatorRelation }) {
  const stats = [
    { label: "작품", value: creator.characters },
    { label: "누적 대화", value: creator.totalChats },
    { label: "팔로워", value: creator.followers },
    { label: "팔로잉", value: creator.following },
  ];
  const path = `/creator/${creator.id}`;
  const restricted = relation.blockedByMe || relation.blockedMe;

  return (
    <section className="flex flex-col items-center gap-4 text-center md:flex-row md:items-start md:gap-6 md:text-left">
      <Avatar className="size-24 border border-border/60 lg:size-28">
        <AvatarImage src={creator.image ?? undefined} alt="" />
        <AvatarFallback className="bg-muted text-3xl font-bold text-muted-foreground">{creator.name.slice(0, 1)}</AvatarFallback>
      </Avatar>

      <div className="flex w-full min-w-0 flex-1 flex-col items-center gap-2.5 md:items-start md:pt-1">
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-1.5 md:justify-start">
          <h1 className="min-w-0 truncate text-page">{creator.name}</h1>
          <UserBadge badge={creator.badge} showName />
          <GradeBadge grade={creator.grade} />
          {creator.supporter && (
            <span className="rounded-full bg-muted px-2 py-px text-xs leading-4 font-semibold text-foreground/80">서포터</span>
          )}
        </div>
        <p className="max-w-read whitespace-pre-wrap text-body text-muted-foreground">{creator.bio || "아직 소개가 없어요."}</p>
        <dl className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sub text-muted-foreground md:justify-start">
          {stats.map((s) => (
            <div
              key={s.label}
              className="flex items-baseline gap-1 before:mr-1 before:text-muted-foreground/40 before:content-['·'] first:before:hidden"
            >
              <dt>{s.label}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{compactNumber(s.value)}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="flex w-full flex-col items-center gap-2.5 md:w-auto md:shrink-0 md:items-end">
        <div className="flex w-full max-w-sm items-center justify-center gap-2 md:w-auto md:max-w-none">
          {relation.isSelf ? (
            <>
              <Button asChild variant="outline" size="lg" className="flex-1 md:flex-none">
                <Link href="/settings/profile">
                  <Pencil /> 프로필 수정
                </Link>
              </Button>
              <Button asChild variant="outline" size="icon-lg" aria-label="배지 관리">
                <Link href="/badges">
                  <Award />
                </Link>
              </Button>
              <ShareButton path={path} title={`${creator.name} | 제작자`} iconOnly />
            </>
          ) : (
            <>
              {!restricted &&
                (relation.loggedIn ? (
                  <FollowButton creatorId={creator.id} following={relation.following} className="flex-1 px-6 md:flex-none" />
                ) : (
                  <Button asChild size="lg" className="flex-1 px-6 md:flex-none">
                    <Link href={`/login?next=${encodeURIComponent(path)}`}>
                      <UserPlus /> 팔로우
                    </Link>
                  </Button>
                ))}
              <ShareButton path={path} title={`${creator.name} | 제작자`} iconOnly />
              <CreatorMenu creatorId={creator.id} creatorName={creator.name} loggedIn={relation.loggedIn} blocked={relation.blockedByMe} />
            </>
          )}
        </div>
        {!relation.isSelf && !restricted && (
          <DonateButton target={{ userId: creator.id, name: creator.name }} loggedIn={relation.loggedIn} loginNext={path}>
            {creator.name}님 후원하기
          </DonateButton>
        )}
      </div>
    </section>
  );
}

export function CreatorHeaderSkeleton() {
  const pulse = "animate-pulse rounded bg-muted";
  return (
    <div className="flex flex-col items-center gap-4 md:flex-row md:items-start md:gap-6">
      <div className="size-24 shrink-0 animate-pulse rounded-full bg-muted lg:size-28" />
      <div className="flex w-full flex-1 flex-col items-center gap-3 md:items-start md:pt-1">
        <div className={`${pulse} h-7 w-32`} />
        <div className={`${pulse} h-4 w-64 max-w-full`} />
        <div className={`${pulse} h-3.5 w-56 max-w-full`} />
      </div>
      <div className={`${pulse} h-11 w-full max-w-sm rounded-full md:w-48`} />
    </div>
  );
}
