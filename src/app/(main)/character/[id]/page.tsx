import { Suspense } from "react";
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Heart, Info, MessageCircle, MessageSquareText, Pencil } from "lucide-react";
import { GradeBadge, UserBadge } from "@/components/badges/user-badge";
import { CharacterActions } from "@/components/character/character-actions";
import { CharacterCard, PAIRING_BADGE_TONE } from "@/components/character/character-card";
import { CharacterIntro } from "@/components/character/character-intro";
import { CharacterUnavailable, type UnavailableReason } from "@/components/character/character-unavailable";
import { Comments } from "@/components/character/comments";
import { CastSection } from "@/components/character/cast-section";
import { DetailsSection } from "@/components/character/details-section";
import { FollowButton } from "@/components/character/follow-button";
import { LikeButton } from "@/components/character/like-button";
import { ProfileGallery } from "@/components/character/profile-gallery";
import { CharacterStartSection } from "@/components/character/start-chat-panel";
import { UpdateHistory, type CharacterUpdateItem } from "@/components/character/update-history";
import { AvatarImg } from "@/components/common/avatar-img";
import { HScroll } from "@/components/common/h-scroll";
import { LinkTabs } from "@/components/creator/link-tabs";
import { DonationNudge } from "@/components/donation/donation-nudge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characterUpdates } from "@/db/schema";
import { publicCast } from "@/lib/cast-format";
import { publicUpdates } from "@/lib/character-updates";
import { POINT_NAME } from "@/lib/config";
import { pickPersonaForPairing } from "@/lib/chat/persona-pick";
import { compactNumber, formatDate } from "@/lib/format";
import { PAIRING_BADGE_HREF, pairingBadges } from "@/lib/pairing";
import { characterAccess, getCharacter, hasLiked, isFollowing, type CharacterCardData } from "@/lib/queries/characters";
import { listCharacterRooms } from "@/lib/queries/chats";
import {
  characterBlockState,
  creatorOtherCharacters,
  listCharacterComments,
  recommendedCharacters,
  userBadgeInfo,
} from "@/lib/queries/social";
import { getCurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";
import { cn } from "@/lib/utils";

export async function generateMetadata(props: PageProps<"/character/[id]">) {
  const { id } = await props.params;
  await connection();
  const c = await getCharacter(id);
  // 누구나 볼 수 있는 캐릭터만 이름·소개를 메타데이터에 노출한다.
  if (!c || characterAccess(c, null) !== "ok" || c.visibility !== "public") return { title: "캐릭터" };
  return { title: c.name, description: c.description.slice(0, 140) };
}

export default function CharacterPage(props: PageProps<"/character/[id]">) {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <CharacterProfile params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const VISIBILITY_LABEL: Record<string, string> = { private: "비공개", link: "링크 공개" };

async function CharacterProfile({
  params,
  searchParams,
}: {
  params: PageProps<"/character/[id]">["params"];
  searchParams: PageProps<"/character/[id]">["searchParams"];
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [character, viewer, adultVisible] = await Promise.all([getCharacter(id), getCurrentUser(), isAdultContentVisible()]);
  if (!character) notFound();

  const access = characterAccess(character, viewer, adultVisible);
  if (access !== "ok") return <CharacterUnavailable reason={access} characterId={character.id} creatorId={character.creatorId} />;

  const isOwner = viewer?.id === character.creatorId;
  const isAdmin = viewer?.role === "admin";
  const blocks = viewer && !isOwner ? await characterBlockState(viewer.id, character.id, character.creatorId) : null;
  if (blocks && !isAdmin) {
    const reason: UnavailableReason | null = blocks.characterBlocked ? "blocked_character" : blocks.creatorBlocked ? "blocked_creator" : null;
    if (reason) return <CharacterUnavailable reason={reason} characterId={character.id} creatorId={character.creatorId} />;
  }

  const tab = query.tab === "comments" ? "comments" : "profile";
  const sort = query.sort === "likes" ? "likes" : "new";
  const path = `/character/${character.id}`;
  const visibleImages = character.images.filter((img) => !img.hidden);
  const hiddenCount = character.images.length - visibleImages.length;
  const blockedByCreator = Boolean(blocks?.blockedByCreator);

  const [liked, following, rooms, creatorInfo, comments, others, recommended, personaPick, updates] = await Promise.all([
    viewer ? hasLiked(viewer.id, character.id) : false,
    viewer && !isOwner ? isFollowing(viewer.id, character.creatorId) : false,
    viewer ? listCharacterRooms(viewer.id, character.id) : [],
    userBadgeInfo(character.creatorId),
    tab === "comments"
      ? listCharacterComments({ characterId: character.id, creatorId: character.creatorId, viewer, sort })
      : Promise.resolve([]),
    tab === "profile" ? creatorOtherCharacters({ viewer, creatorId: character.creatorId, excludeId: character.id }) : Promise.resolve([]),
    tab === "profile"
      ? recommendedCharacters({
          viewer,
          characterId: character.id,
          creatorId: character.creatorId,
          categoryId: character.category?.id ?? null,
          tags: character.tags,
          pairing: character.pairing,
        })
      : Promise.resolve([]),
    viewer && tab === "profile" ? pickPersonaForPairing(viewer.id, character.pairing) : null,
    tab === "profile" ? recentUpdates(character.id) : Promise.resolve([]),
  ]);

  const ownerNotice =
    isOwner || isAdmin
      ? character.moderation === "violated"
        ? "운영 정책 위반으로 이용이 중지된 캐릭터예요. 관리자만 볼 수 있어요."
        : character.moderation === "hidden"
          ? "운영자가 공개 목록에서 숨긴 캐릭터예요. 링크로는 열 수 있어요."
          : character.reviewStatus === "pending"
            ? "공개 심사 중이에요. 심사가 끝나면 다른 사람에게 보여요."
            : character.reviewStatus === "rejected"
              ? `공개 심사를 통과하지 못했어요.${character.reviewNote ? ` 사유: ${character.reviewNote}` : ""}`
              : null
      : null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-6 sm:px-6 lg:py-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-[calc(var(--header-height)+1.5rem)] lg:self-start">
          <ProfileGallery images={visibleImages} hiddenCount={hiddenCount} name={character.name} />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {ownerNotice && (
            <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              <Info className="mt-0.5 size-4 shrink-0" />
              {ownerNotice}
            </p>
          )}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {character.isOfficial && <Badge className="bg-brand text-white">공식</Badge>}
              {character.isAdult && <Badge variant="destructive">19</Badge>}
              {character.isExclusive && <Badge className="bg-amber-500/20 text-amber-300">아른 온리</Badge>}
              {character.nonCommercial && <Badge variant="secondary">2차 창작</Badge>}
              {character.category && (
                <Badge variant="secondary" asChild>
                  <Link href={`/category/${character.category.id}`}>{character.category.name}</Link>
                </Badge>
              )}
              {character.status !== "published" && <Badge variant="outline">임시 저장</Badge>}
              {VISIBILITY_LABEL[character.visibility] && <Badge variant="outline">{VISIBILITY_LABEL[character.visibility]}</Badge>}
            </div>
            <div className="flex items-start justify-between gap-3">
              <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight">{character.name}</h1>
              <div className="flex shrink-0 items-center gap-1.5">
                {(isOwner || isAdmin) && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`${path}/edit`}>
                      <Pencil className="size-3.5" /> 수정
                    </Link>
                  </Button>
                )}
                <CharacterActions
                  characterId={character.id}
                  characterName={character.name}
                  creatorId={character.creatorId}
                  creatorName={character.creator.name}
                  loggedIn={Boolean(viewer)}
                  isOwner={isOwner}
                />
              </div>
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
            <div className="flex min-w-0 items-center gap-2">
              <Link href={`/creator/${character.creator.id}`} className="flex min-w-0 items-center gap-2 text-sm">
                <AvatarImg src={character.creator.image} name={character.creator.name} className="size-7" />
                <span className="truncate font-medium">{character.creator.name}</span>
              </Link>
              <UserBadge badge={creatorInfo.badge} />
              <GradeBadge grade={creatorInfo.grade} className="hidden sm:inline-flex" />
              {!isOwner && !blockedByCreator && (
                <FollowButton creatorId={character.creatorId} initialFollowing={following} loggedIn={Boolean(viewer)} />
              )}
            </div>
            {character.nonCommercial && (
              <p className="rounded-xl bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                2차 창작 등 비상업 작품이라 보너스 {POINT_NAME}으로만 대화할 수 있고, 대화 중 장면 이미지는 만들 수 없어요.
              </p>
            )}
          </div>

          <LinkTabs
            active={tab}
            tabs={[
              { value: "profile", label: "프로필", href: path },
              { value: "comments", label: "댓글", href: `${path}?tab=comments`, count: character.commentCount },
            ]}
          />

          {tab === "profile" ? (
            <>
              <CharacterIntro description={character.description} info={character.details.info} />

              {(pairingBadges(character.pairing).length > 0 || character.tags.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {pairingBadges(character.pairing).map((b) => (
                    <Link
                      key={b}
                      href={PAIRING_BADGE_HREF[b]}
                      className={cn("rounded-full px-3 py-1 text-xs font-bold hover:brightness-125", PAIRING_BADGE_TONE[b])}
                    >
                      {b}
                    </Link>
                  ))}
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

              <CastSection cast={publicCast(character.cast)} images={visibleImages} />

              {character.scenarios.length > 0 ? (
                <CharacterStartSection
                  characterId={character.id}
                  scenarios={character.scenarios}
                  hasRooms={rooms.length > 0}
                  names={{ user: viewer?.name ?? "당신", char: character.name }}
                  personaHint={personaPick && !personaPick.matched ? personaPick.wanted : null}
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

              {!isOwner && !blockedByCreator && character.status === "published" && (
                <DonationNudge
                  creator={{ id: character.creatorId, name: character.creator.name }}
                  character={{ id: character.id, name: character.name }}
                  loggedIn={Boolean(viewer)}
                />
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
                  <dd className="mt-1 font-medium">{formatDate(updates[0]?.createdAt ?? character.updatedAt)}</dd>
                </div>
              </dl>

              <UpdateHistory updates={updates} />
            </>
          ) : (
            <Comments
              characterId={character.id}
              comments={comments}
              total={character.commentCount}
              viewer={viewer ? { id: viewer.id, isAdmin, isCreator: isOwner } : null}
              sort={sort}
              blockedByCreator={blockedByCreator}
            />
          )}
        </div>
      </div>

      {tab === "profile" && (
        <>
          <CharacterRow title={`${character.creator.name}님의 다른 캐릭터`} href={`/creator/${character.creatorId}`} items={others} />
          <CharacterRow title="이런 캐릭터는 어때요?" items={recommended} />
        </>
      )}
    </div>
  );
}

/** 최근 수정 등록 기록 (투킷 '업데이트 버전 확인'의 제작자 코멘트). 세계관 연결만 바꾼 기록은 독자에게 보이지 않는다(publicUpdates) */
async function recentUpdates(characterId: string): Promise<CharacterUpdateItem[]> {
  const rows = await db
    .select({ id: characterUpdates.id, fields: characterUpdates.fields, comment: characterUpdates.comment, createdAt: characterUpdates.createdAt })
    .from(characterUpdates)
    .where(eq(characterUpdates.characterId, characterId))
    .orderBy(desc(characterUpdates.createdAt))
    .limit(20);
  return publicUpdates(rows, 5);
}

function CharacterRow({ title, href, items }: { title: string; href?: string; items: CharacterCardData[] }) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {href && (
          <Link href={href} className="text-xs text-muted-foreground hover:text-foreground">
            전체 보기
          </Link>
        )}
      </div>
      <HScroll>
        {items.map((c) => (
          <CharacterCard key={c.id} c={c} className="w-36 shrink-0 snap-start sm:w-40" />
        ))}
      </HScroll>
    </section>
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
