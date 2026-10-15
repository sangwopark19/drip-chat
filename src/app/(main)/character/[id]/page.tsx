import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Heart, MessageCircle, MessageSquareText, Pencil } from "lucide-react";
import { Comments } from "@/components/character/comments";
import { AvatarImg } from "@/components/common/avatar-img";
import { DetailsSection } from "@/components/character/details-section";
import { FollowButton } from "@/components/character/follow-button";
import { LikeButton } from "@/components/character/like-button";
import { ProfileGallery } from "@/components/character/profile-gallery";
import { CharacterStartSection } from "@/components/character/start-chat-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { compactNumber, formatDate } from "@/lib/format";
import { canViewCharacter, getCharacter, hasLiked, isFollowing, listComments } from "@/lib/queries/characters";
import { listCharacterRooms } from "@/lib/queries/chats";
import { getCurrentUser } from "@/lib/session";

export async function generateMetadata(props: PageProps<"/character/[id]">) {
  const { id } = await props.params;
  await connection();
  const c = await getCharacter(id);
  if (!c || c.status !== "published" || c.visibility === "private" || c.isAdult) return { title: "캐릭터" };
  return { title: c.name, description: c.description.slice(0, 140) };
}

export default function CharacterPage(props: PageProps<"/character/[id]">) {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <CharacterProfile params={props.params} />
    </Suspense>
  );
}

const VISIBILITY_LABEL: Record<string, string> = { private: "비공개", link: "링크 공개" };

async function CharacterProfile({ params }: { params: PageProps<"/character/[id]">["params"] }) {
  const { id } = await params;
  const [character, viewer] = await Promise.all([getCharacter(id), getCurrentUser()]);
  if (!character || !canViewCharacter(character, viewer)) notFound();

  const isOwner = viewer?.id === character.creatorId;
  const [liked, following, rooms, comments] = await Promise.all([
    viewer ? hasLiked(viewer.id, character.id) : false,
    viewer && !isOwner ? isFollowing(viewer.id, character.creatorId) : false,
    viewer ? listCharacterRooms(viewer.id, character.id) : [],
    listComments(character.id),
  ]);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:py-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-[calc(var(--header-height)+1.5rem)] lg:self-start">
          <ProfileGallery images={character.images} name={character.name} />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {character.isOfficial && <Badge className="bg-brand text-white">공식</Badge>}
              {character.isAdult && <Badge variant="destructive">19</Badge>}
              {character.category && (
                <Badge variant="secondary" asChild>
                  <Link href={`/category/${character.category.id}`}>{character.category.name}</Link>
                </Badge>
              )}
              {character.status !== "published" && <Badge variant="outline">임시 저장</Badge>}
              {VISIBILITY_LABEL[character.visibility] && <Badge variant="outline">{VISIBILITY_LABEL[character.visibility]}</Badge>}
            </div>
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-2xl font-bold tracking-tight">{character.name}</h1>
              {(isOwner || viewer?.role === "admin") && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/character/${character.id}/edit`}>
                    <Pencil className="size-3.5" /> 수정
                  </Link>
                </Button>
              )}
            </div>
            <div className="flex items-center gap-4 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <MessageCircle className="size-4" /> {compactNumber(character.chatCount)}
              </span>
              <span className="flex items-center gap-1">
                <Heart className="size-4" /> {compactNumber(character.likeCount)}
              </span>
              <span className="flex items-center gap-1">
                <MessageSquareText className="size-4" /> {compactNumber(character.commentCount)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Link href={`/creator/${character.creator.id}`} className="flex min-w-0 items-center gap-2 text-sm">
                <AvatarImg src={character.creator.image} name={character.creator.name} className="size-7" />
                <span className="truncate font-medium">{character.creator.name}</span>
              </Link>
              {!isOwner && <FollowButton creatorId={character.creatorId} initialFollowing={following} loggedIn={Boolean(viewer)} />}
            </div>
          </div>

          <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-foreground/90">{character.description}</p>

          {character.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {character.tags.map((t) => (
                <Link
                  key={t}
                  href={`/tags/${encodeURIComponent(t)}`}
                  className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  #{t}
                </Link>
              ))}
            </div>
          )}

          <DetailsSection details={character.details} creatorComment={character.creatorComment} />

          {character.scenarios.length > 0 ? (
            <CharacterStartSection
              characterId={character.id}
              scenarios={character.scenarios}
              hasRooms={rooms.length > 0}
              names={{ user: viewer?.name ?? "당신", char: character.name }}
              likeButton={
                <LikeButton
                  characterId={character.id}
                  initialLiked={liked}
                  initialCount={character.likeCount}
                  loggedIn={Boolean(viewer)}
                />
              }
            />
          ) : (
            <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">아직 시작 상황이 없어 대화할 수 없어요.</p>
          )}

          <dl className="grid grid-cols-3 gap-2 rounded-xl border border-border p-4 text-center text-xs">
            <div>
              <dt className="text-muted-foreground">생성일</dt>
              <dd className="mt-1 font-medium">{formatDate(character.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">최초 공개일</dt>
              <dd className="mt-1 font-medium">{formatDate(character.publishedAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">최근 업데이트</dt>
              <dd className="mt-1 font-medium">{formatDate(character.updatedAt)}</dd>
            </div>
          </dl>

          <Comments
            characterId={character.id}
            comments={comments}
            viewerId={viewer?.id ?? null}
            isAdmin={viewer?.role === "admin"}
          />
        </div>
      </div>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[380px_1fr]">
      <Skeleton className="aspect-[3/4] w-full rounded-2xl" />
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    </div>
  );
}
