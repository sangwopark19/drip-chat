import { Suspense } from "react";
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Heart, Info, MessageCircle, MessageSquareText, Pencil } from "lucide-react";
import { GradeBadge, UserBadge } from "@/components/badges/user-badge";
import { CharacterActions } from "@/components/character/character-actions";
import { PAIRING_BADGE_TONE } from "@/components/character/character-card";
import { introContent, publicAssetText } from "@/lib/intro-design";
import { CharacterIntro } from "@/components/character/character-intro";
import { CharacterUnavailable, type UnavailableReason } from "@/components/character/character-unavailable";
import { Comments } from "@/components/character/comments";
import { CastSection } from "@/components/character/cast-section";
import { DetailsSection } from "@/components/character/details-section";
import { FollowButton } from "@/components/character/follow-button";
import { LikeButton } from "@/components/character/like-button";
import { ProfileGallery } from "@/components/character/profile-gallery";
import {
  ScenarioPicker,
  ScenarioScene,
  StartActions,
  StartChatProvider,
} from "@/components/character/start-chat-panel";
import { UpdateHistory, type CharacterUpdateItem } from "@/components/character/update-history";
import { AvatarImg } from "@/components/common/avatar-img";
import { LinkTabs } from "@/components/creator/link-tabs";
import { PairingWorkView } from "@/components/discover/use-pairing-prompt";
import { DonationNudge } from "@/components/donation/donation-nudge";
import { CoverRow } from "@/components/home/home-sections";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { canReadWork } from "@/lib/access/blocks";
import { characterUpdates } from "@/db/schema";
import { publicScene, publicScenario } from "@/lib/opening-scene";
import { publicGallery, publicRoles, scenarioCard } from "@/lib/public-character";
import { WorkLead } from "@/components/character/work-lead";
import { cardBlurb, characterCoverUrl, publicIntroText } from "@/lib/character-intro";
import { publicUpdates } from "@/lib/character-updates";
import { POINT_NAME } from "@/lib/config";
import { pickPersonaForPairing } from "@/lib/chat/persona-pick";
import { homeSerif } from "@/lib/fonts";
import { compactNumber, formatDate } from "@/lib/format";
import { openingLine } from "@/lib/home-quote";
import { PAIRING_BADGE_HREF, pairingBadges } from "@/lib/pairing";
import { characterAccess, getCharacter, hasLiked, isFollowing } from "@/lib/queries/characters";
import { listCharacterRooms, listPersonas } from "@/lib/queries/chats";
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

/*
 * 캐릭터 상세. 이 화면의 일은 첫 대화로 들어가게 하는 것이라, 캐릭터(표지·이름·대사 한 줄)와
 * 시작 설정·대화 버튼을 위에 모으고(데스크톱은 첫 화면 안), 소개·첫 장면 전체·상세 정보는 탭 아래에 둔다.
 * 모바일은 대화 버튼 줄을 하단 메뉴 바로 위에 붙인다. 대사·이름은 홈과 같은 명조(lib/fonts.ts)로 세운다.
 */

export async function generateMetadata(props: PageProps<"/character/[id]">) {
  const { id } = await props.params;
  await connection();
  const [c, viewer] = await Promise.all([getCharacter(id), getCurrentUser()]);
  // 누구나 볼 수 있고 목록에도 나오는 캐릭터만 이름·소개를 메타데이터에 노출하고 검색 엔진에 올린다.
  // 링크 공개·운영자 숨김(moderation hidden)·삭제·비공개 캐릭터는 링크로 열려도 검색 결과에 남지 않게 한다.
  if (!c || characterAccess(c, null) !== "ok" || c.visibility !== "public" || c.moderation !== "ok" || (viewer && !(await canReadWork(db, viewer.id, id)))) {
    return { title: "캐릭터", robots: { index: false } };
  }
  const description = publicAssetText(cardBlurb(c), c.images).slice(0, 140);
  // 공유 미리보기 그림은 목록 썸네일(없으면 대표 이미지)로 한다. 성인 작품은 미리보기에 그림을 싣지 않고 사이트 기본 그림을 둔다.
  // openGraph는 레이아웃 값을 통째로 바꾸므로(얕은 병합) 사이트 이름·언어를 다시 넣는다.
  const cover = c.isAdult ? null : characterCoverUrl(c);
  return {
    title: c.name,
    description,
    ...(cover && {
      openGraph: { type: "website", siteName: "아른", locale: "ko_KR", title: c.name, description, images: [{ url: cover }] },
      twitter: { card: "summary_large_image", title: c.name, description, images: [cover] },
    }),
  };
}

export default function CharacterPage(props: PageProps<"/character/[id]">) {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <CharacterProfile params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const VISIBILITY_LABEL: Record<string, string> = { private: "비공개", link: "링크 공개" };

/** 모바일 하단 메뉴(components/layout/bottom-nav.tsx) 높이. 대화 버튼 줄을 그 바로 위에 붙인다 */
const MOBILE_STICKY_ACTIONS =
  "max-lg:sticky max-lg:bottom-[calc(3.75rem+env(safe-area-inset-bottom))] max-lg:z-20 max-lg:order-last max-lg:-mx-4 max-lg:border-t max-lg:border-border/60 max-lg:bg-background/95 max-lg:px-4 max-lg:py-3 max-lg:backdrop-blur sm:max-lg:-mx-6 sm:max-lg:px-6";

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
  if (blocks?.blockedByCreator) notFound();
  if (blocks) {
    const reason: UnavailableReason | null = blocks.characterBlocked ? "blocked_character" : blocks.creatorBlocked ? "blocked_creator" : null;
    if (reason) return <CharacterUnavailable reason={reason} characterId={character.id} creatorId={character.creatorId} />;
  }

  const tab = query.tab === "comments" ? "comments" : "profile";
  const sort = query.sort === "likes" ? "likes" : "new";
  const path = `/character/${character.id}`;
  const { visibleImages, hiddenCount, galleryImages } = publicGallery(character);
  const blockedByCreator = Boolean(blocks?.blockedByCreator);

  const [liked, following, rooms, creatorInfo, comments, others, recommended, personaPick, updates, myPersonas] = await Promise.all([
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
    // 시작 영역은 두 탭 모두 위에 보이므로 페르소나 안내도 탭과 상관없이 읽는다.
    viewer ? pickPersonaForPairing(viewer.id, character.pairing) : null,
    tab === "profile" ? recentUpdates(character.id) : Promise.resolve([]),
    viewer && character.scenarios.some(s => s.recommendedPersonas?.length) ? listPersonas(viewer.id) : [],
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

  const scenarios = character.scenarios.map(s => publicScenario(s, character.images));
  const names = { user: viewer?.name ?? "당신", char: character.name };
  const publicDescription = publicAssetText(publicIntroText(character), character.images);
  const quote = openingLine({ name: character.name, description: publicDescription, firstMessage: scenarios[0]?.firstMessage });
  // 방은 시작 설정 번호로 이어진다(chat/actions.ts startChat). 목록은 최근 대화 순이라 첫 방의 설정을 처음에 고른다.
  const roomIndexes = [...new Set(rooms.map((r) => r.scenarioIndex))].filter((i) => i >= 0 && i < scenarios.length);
  const returning = scenarios.findIndex(s => s.id === query.scene);
  const initialIndex = returning >= 0 ? returning : roomIndexes[0] ?? 0;
  // 카테고리 이름이 관계 장르와 같으면(예: 카테고리 'BL') 배지를 한 번만 보인다.
  const pairings = pairingBadges(character.pairing).filter((b) => b !== character.category?.name);

  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 pb-6 pt-4 sm:px-6 lg:gap-14 lg:pb-10 lg:pt-8")}>
      {character.status === "published" && <PairingWorkView id={character.id} />}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:gap-10 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)] xl:gap-12">
        <div className="work-profile-artwork min-w-0 lg:sticky lg:top-[calc(var(--header-height)+2rem)] lg:self-start">
          <ProfileGallery images={galleryImages} hiddenCount={hiddenCount} name={character.name} />
        </div>

        <StartChatProvider key={`${viewer?.id ?? "guest"}-${returning}-${query.recommendation ?? ""}`} initialIndex={initialIndex} roomIndexes={roomIndexes}>
          <div className="flex min-w-0 flex-col gap-6 lg:gap-7">
            {ownerNotice && (
              <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-200">
                <Info className="mt-0.5 size-4 shrink-0" />
                {ownerNotice}
              </p>
            )}

            <header className="flex min-w-0 flex-col gap-3.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {character.isOfficial && <Badge className="bg-foreground text-background">공식</Badge>}
                {character.isAdult && <Badge variant="destructive">19</Badge>}
                {character.isExclusive && <Badge className="bg-violet-600 text-white">아른 온리</Badge>}
                {character.nonCommercial && <Badge variant="secondary">2차 창작</Badge>}
                {pairings.map((b) => (
                  <Badge key={b} className={cn("hover:brightness-110", PAIRING_BADGE_TONE[b])} asChild>
                    <Link href={PAIRING_BADGE_HREF[b]}>{b}</Link>
                  </Badge>
                ))}
                {character.category && (
                  <Badge variant="secondary" asChild>
                    <Link href={`/category/${character.category.id}`}>{character.category.name}</Link>
                  </Badge>
                )}
                {character.status !== "published" && <Badge variant="outline">임시 저장</Badge>}
                {VISIBILITY_LABEL[character.visibility] && <Badge variant="outline">{VISIBILITY_LABEL[character.visibility]}</Badge>}
              </div>
              <div className="flex items-start justify-between gap-3">
                <h1 className="min-w-0 break-words font-serif text-[28px] font-bold leading-tight tracking-tight lg:text-[34px]">
                  {character.name}
                </h1>
                <div className="flex shrink-0 items-center gap-1.5 pt-1">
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
              <WorkLead name={character.name} tagline={publicAssetText(character.tagline ?? "", character.images)} quote={quote} className="work-intro-text" />
              {character.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {character.tags.map((t) => (
                    <Link
                      key={t}
                      href={`/tags/${encodeURIComponent(t)}`}
                      className="rounded-full border border-border/80 px-2.5 py-1 text-xs text-muted-foreground transition hover:border-foreground/30 hover:text-foreground"
                    >
                      #{t}
                    </Link>
                  ))}
                </div>
              )}
              <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2.5 pt-0.5">
                <div className="flex items-center gap-3.5 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1" title="대화">
                    <MessageCircle aria-label="대화" className="size-4" /> {compactNumber(character.chatCount)}
                  </span>
                  <span className="flex items-center gap-1" title="찜">
                    <Heart aria-label="찜" className="size-4" /> {compactNumber(character.likeCount)}
                  </span>
                  <span className="flex items-center gap-1" title="댓글">
                    <MessageSquareText aria-label="댓글" className="size-4" /> {compactNumber(character.commentCount)}
                  </span>
                </div>
                <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />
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
              </div>
              {character.nonCommercial && (
                <p className="rounded-xl bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  2차 창작 등 비상업 작품이라 보너스 {POINT_NAME}으로만 대화할 수 있고, 대화 중 장면 이미지는 만들 수 없어요.
                </p>
              )}
            </header>

            {scenarios.length > 0 ? (
              <>
                <ScenarioPicker
                  cards={scenarios.map((s, i) => scenarioCard(s, i, names, character.cast))}
                  reader={{ characterId: character.id, mine: viewer ? myPersonas.map(({ id, name }) => ({ id, name })) : null,
                    resume: returning >= 0 && typeof query.recommendation === "string" ? Number(query.recommendation) : undefined }}
                  personaHint={personaPick && !personaPick.matched ? personaPick.wanted : null}
                />
                <StartActions
                  characterId={character.id}
                  scenarioIds={scenarios.map((s) => s.id)}
                  className={MOBILE_STICKY_ACTIONS}
                  likeButton={
                    <LikeButton
                      characterId={character.id}
                      initialLiked={liked}
                      initialCount={character.likeCount}
                      loggedIn={Boolean(viewer)}
                    />
                  }
                />
              </>
            ) : (
              <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">아직 시작 상황이 없어 대화할 수 없어요.</p>
            )}

            <LinkTabs
              active={tab}
              tabs={[
                { value: "profile", label: "프로필", href: path },
                { value: "comments", label: "댓글", href: `${path}?tab=comments`, count: character.commentCount },
              ]}
            />

            {tab === "profile" ? (
              <>
                {scenarios.length > 0 && <ScenarioScene scenarios={scenarios.map((s) => publicScene(s, names, character.cast, character.images))} className="work-profile-artwork" />}

                <CharacterIntro
                  name={character.name}
                  description={publicAssetText(character.description, character.images)}
                  info={publicAssetText(character.details.info ?? "", character.images)}
                  content={introContent(character.introDesign, character.images)}
                  bodyClassName="work-intro-text work-profile-artwork"
                />

                <DetailsSection name={character.name} details={character.details} creatorComment={character.creatorComment} />

                <CastSection
                  cast={publicRoles(character.cast, character.name, visibleImages)}
                  images={visibleImages}
                  className="work-profile-artwork"
                />

                {!isOwner && !blockedByCreator && character.status === "published" && (
                  <DonationNudge
                    creator={{ id: character.creatorId, name: character.creator.name }}
                    character={{ id: character.id, name: character.name }}
                    loggedIn={Boolean(viewer)}
                  />
                )}

                <dl className="grid grid-cols-3 gap-2 rounded-2xl border border-border/70 p-4 text-center text-xs">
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
        </StartChatProvider>
      </div>

      {tab === "profile" && (
        <>
          <CoverRow title={`${character.creator.name}님의 다른 캐릭터`} href={`/creator/${character.creatorId}`} items={others} />
          <CoverRow title="이런 캐릭터는 어때요?" items={recommended} />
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

function ProfileSkeleton() {
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 pt-4 sm:px-6 lg:grid-cols-[340px_1fr] lg:gap-10 lg:pt-8 xl:grid-cols-[380px_1fr] xl:gap-12">
      <Skeleton className="aspect-[3/4] w-full rounded-2xl lg:rounded-3xl" />
      <div className="flex flex-col gap-4">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-9 w-1/2" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-7 w-2/3" />
        <div className="grid gap-2.5 lg:grid-cols-3">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="hidden h-24 rounded-2xl lg:block" />
          <Skeleton className="hidden h-24 rounded-2xl lg:block" />
        </div>
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    </div>
  );
}
