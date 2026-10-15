import Link from "next/link";
import { Pencil, UserPlus } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { compactNumber } from "@/lib/format";
import { FollowButton } from "./follow-button";

export type CreatorProfile = {
  id: string;
  name: string;
  image: string | null;
  bio: string;
  followers: number;
  following: number;
  characters: number;
  totalChats: number;
};

/** viewer: 로그인 사용자 기준 관계 (null이면 로그아웃) */
export function CreatorHeader({
  creator,
  viewer,
}: {
  creator: CreatorProfile;
  viewer: { isSelf: boolean; following: boolean } | null;
}) {
  const stats = [
    { label: "팔로워", value: creator.followers },
    { label: "팔로잉", value: creator.following },
    { label: "캐릭터", value: creator.characters },
    { label: "누적 대화", value: creator.totalChats },
  ];

  return (
    <section className="relative overflow-hidden rounded-3xl border border-border/70 bg-card">
      <div aria-hidden className="bg-brand h-24 opacity-30 sm:h-28" />
      <div className="flex flex-col gap-5 px-5 pb-6 sm:px-7">
        <div className="-mt-12 flex items-end justify-between gap-3">
          <Avatar className="size-24 ring-4 ring-card">
            <AvatarImage src={creator.image ?? undefined} alt="" />
            <AvatarFallback className="bg-brand text-3xl font-bold text-white">{creator.name.slice(0, 1)}</AvatarFallback>
          </Avatar>
          {viewer?.isSelf ? (
            <Button asChild variant="outline" className="h-9 rounded-full px-4">
              <Link href="/me">
                <Pencil /> 프로필 수정
              </Link>
            </Button>
          ) : viewer ? (
            <FollowButton creatorId={creator.id} following={viewer.following} />
          ) : (
            <Button asChild className="bg-brand h-9 rounded-full px-4 font-semibold text-white">
              <Link href={`/login?next=${encodeURIComponent(`/creator/${creator.id}`)}`}>
                <UserPlus /> 팔로우
              </Link>
            </Button>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-bold sm:text-2xl">{creator.name}</h1>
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
      </div>
    </section>
  );
}
