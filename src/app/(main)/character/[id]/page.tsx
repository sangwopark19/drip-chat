import { shareData, publicInviter } from "@/lib/queries/scene-share";
import { SceneShare, SharedQuestion } from "@/components/character/scene-share";
import { isPublicWork, publicTitle, PUBLIC_ORIGIN } from "@/lib/public-work";
import { WorkPrice, workCost } from "@/components/character/work-price";
import { cookies, headers } from "next/headers";
import { guestKakaoBrowser } from "@/components/auth/auth-entry";
import { authProviders } from "@/lib/social-auth";
import { GuestChat } from "@/components/chat/guest-chat";
import { JoinRoom } from "@/app/(main)/chat/guest/join-room";
import { advertisedScene, chosenScene, communityScene, guestEligible, guestScenario, GUEST_TEXT_MAX, isScene, sceneStart } from "@/lib/guest/scenes";
import { trialStage } from "@/lib/guest/stage";
import { guestState, GUEST_COOKIE } from "@/lib/guest/store";
import { chatReturnPath } from "@/lib/chat/start-intent";
import { cache, Suspense } from "react";
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Heart, Info, MessageCircle, MessageSquareText, Pencil } from "lucide-react";
import { GradeBadge, UserBadge } from "@/components/badges/user-badge";
import { CharacterActions } from "@/components/character/character-actions";
import { introContent, publicAssetText } from "@/lib/intro-design";
import { CharacterIntro } from "@/components/character/character-intro";
import { AdultGate } from "@/components/character/adult-gate";
import { publicCovers } from "@/lib/queries/public-covers";
import { lockedCover } from "@/lib/locked-cover";
import { CharacterUnavailable, type UnavailableReason } from "@/components/character/character-unavailable";
import { Comments } from "@/components/character/comments";
import { CastSection } from "@/components/character/cast-section";
import { DetailsSection } from "@/components/character/details-section";
import { FollowButton } from "@/components/character/follow-button";
import { LikeButton } from "@/components/character/like-button";
import { FirstScene, type FirstSceneData } from "@/components/character/first-scene";
import { BackToWorks, InviteChoice, StartActions, StartChatProvider } from "@/components/character/start-chat-panel";
import { UpdateHistory, type CharacterUpdateItem } from "@/components/character/update-history";
import { WorkBadges } from "@/components/character/work-badges";
import { WorkCover, WorkGallery, WorkThumbs } from "@/components/character/work-gallery";
import { WorkTags } from "@/components/character/work-tags";
import { AvatarImg } from "@/components/common/avatar-img";
import { HideAppHeader } from "@/components/layout/hide-app-header";
import { DonationNudge } from "@/components/donation/donation-nudge";
import { CoverRow } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { canReadWork } from "@/lib/access/blocks";
import { characterUpdates } from "@/db/schema";
import { openingReplies, publicScene, publicScenario } from "@/lib/opening-scene";
import { publicGallery, publicRoles } from "@/lib/public-character";
import { cardBlurb, cardLine, publicIntroText } from "@/lib/character-intro";
import { publicUpdates } from "@/lib/character-updates";
import { POINT_NAME } from "@/lib/config";
import { pickPersonaForPairing } from "@/lib/chat/persona-pick";
import { compactNumber, formatDate } from "@/lib/format";
import { openingLine } from "@/lib/home-quote";
import { SHOW_PUBLIC_POPULARITY } from "@/lib/public-stats";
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
import { discoverSettings } from "@/lib/settings";
import { cn } from "@/lib/utils";

/*
 * 작품 상세. 이 화면의 일은 첫 대화로 들어가게 하는 것이다. 탭 없이 한 화면으로 읽는다:
 * 표지 → 이름과 한 줄 → 썸네일 → 첫 장면(추천 답장으로 바로 시작) → 소개 → 댓글 → 날짜와 업데이트 기록.
 * 휴대폰은 표지가 화면 폭을 채우고 대화 버튼이 바닥에 붙는다. 640px부터 표지는 왼쪽에 고정하고 내용을 오른쪽에 둔다.
 */

const loadWork = cache(getCharacter);

export async function generateMetadata(props: PageProps<"/character/[id]">) {
  const { id } = await props.params;
  await connection();
  const [c, viewer] = await Promise.all([loadWork(id), getCurrentUser()]);
  // 누구나 볼 수 있고 목록에도 나오는 캐릭터만 이름·소개를 메타데이터에 노출하고 검색 엔진에 올린다.
  // 링크 공개·운영자 숨김(moderation hidden)·삭제·비공개 캐릭터는 링크로 열려도 검색 결과에 남지 않게 한다.
  if (!c || !isPublicWork(c) || (viewer && !(await canReadWork(db, viewer.id, id)))) {
    return { title: "캐릭터", robots: { index: false, follow: false } };
  }
  const description = publicAssetText(cardBlurb(c), c.images).slice(0, 140);
  const title = publicTitle(c);
  const url = `${PUBLIC_ORIGIN}/character/${c.id}`;
  const cover = publicGallery(c).coverUrl ?? PUBLIC_ORIGIN + "/opengraph-image";
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: {
      type: "website", siteName: "아른", locale: "ko_KR", title, description, url,
      images: [{ url: cover, alt: c.name }],
    },
    twitter: { card: "summary_large_image", title, description, images: [cover] },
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

const PAGE = "catalog-width pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pt-6 sm:pb-10 lg:pt-8";
const COLUMNS = "sm:grid sm:grid-cols-[min(38%,26.25rem)_minmax(0,1fr)] sm:items-start sm:gap-x-7 lg:gap-x-11";
/** 첫 화면 절반 이상을 그림이 채우되, 화면이 아주 낮아도 이름은 보이게 한다 */
const COVER = "max-sm:-mx-[var(--catalog-gutter)] max-sm:max-h-[78svh] max-sm:w-[calc(100%+2*var(--catalog-gutter))] sm:sticky sm:top-6 sm:rounded-card lg:top-[calc(var(--header-height)+2rem)]";
const START_BAR = "max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-20 max-sm:border-t max-sm:bg-background/95 max-sm:px-[var(--catalog-gutter)] max-sm:pt-2.5 max-sm:pb-[max(env(safe-area-inset-bottom),0.625rem)] max-sm:backdrop-blur sm:mt-5 sm:max-w-[26.25rem]";
/** 그림 위의 둥근 버튼. 밝은 그림에서도 보이게 바탕을 깐다 */
const ON_COVER = "bg-black/45 text-white backdrop-blur-sm hover:bg-black/65 hover:text-white aria-expanded:bg-black/65 aria-expanded:text-white";

async function CharacterProfile({
  params,
  searchParams,
}: {
  params: PageProps<"/character/[id]">["params"];
  searchParams: PageProps<"/character/[id]">["searchParams"];
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [character, viewer, { adultContentVisible: adultVisible, signupBonusEnabled }] = await Promise.all([loadWork(id), getCurrentUser(), discoverSettings()]);
  if (!character) notFound();

  const access = characterAccess(character, viewer, adultVisible);
  const gated = access === "adult_login" || access === "adult_verify" || access === "adult_toggle";
  if (access !== "ok" && !gated) return <CharacterUnavailable reason={access} characterId={character.id} creatorId={character.creatorId} />;

  const isOwner = viewer?.id === character.creatorId;
  const isAdmin = viewer?.role === "admin";
  const blocks = viewer && !isOwner ? await characterBlockState(viewer.id, character.id, character.creatorId) : null;
  if (blocks?.blockedByCreator) notFound();
  if (blocks) {
    const reason: UnavailableReason | null = blocks.characterBlocked ? "blocked_character" : blocks.creatorBlocked ? "blocked_creator" : null;
    if (reason) return <CharacterUnavailable reason={reason} characterId={character.id} creatorId={character.creatorId} />;
  }

  if (gated) {
    const [preview] = await publicCovers(viewer, adultVisible, { id: character.id });
    return (
      <AdultGate destination={`/character/${character.id}`} guest={access === "adult_login"}
        verified={access === "adult_toggle"} expired={!!viewer?.adultVerifiedAt}
        bonus={!preview && signupBonusEnabled} preview={preview} colors={preview ? null : await lockedCover(character)} />
    );
  }

  const ad = advertisedScene(character.id, query);
  const trial = ad ?? communityScene(character.id, query) ?? chosenScene(character, query);
  const open = guestEligible(character);
  const guest = open && (trial || !viewer) ? await guestState((await cookies()).get(GUEST_COOKIE)?.value, character.id) : null;
  if (trial && guest) {
    const { view, left } = guest;
    // 하던 대화가 있으면 새로 고른 장면 대신 그 대화를 잇는다.
    const scene = view?.turns.length ? view.scene : trial;
    if (!viewer && guestScenario(character, scene)) {
      const start = isScene(scene) ? `/character/${character.id}`
        : await chatReturnPath({ characterId: character.id, scenarioId: scene, scenarioIndex: character.scenarios.findIndex(s => s.id === scene) });
      const authOrigin = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).origin : undefined;
      const browser = guestKakaoBrowser(await headers(), authProviders, authOrigin);
      return <GuestChat key={scene} scene={scene} stage={trialStage(character, scene)} initial={view} left={left} start={start}
        kakao={browser && { browser, authOrigin }} signupBonus={signupBonusEnabled} />;
    }
    if (viewer && view?.turns.length) return <JoinRoom id={view.id} work={{ id: character.id, name: character.name }} />;
    // 커뮤니티 글이나 체험 주소를 누른 회원은 작품 상세를 그대로 본다. 방을 바로 여는 것은 광고뿐이다.
    if (viewer && ad) return <JoinRoom scene={ad} work={{ id: character.id, name: character.name }} />;
  }

  const sort = query.sort === "likes" ? "likes" : "new";
  const path = `/character/${character.id}`;
  const { visibleImages, hiddenCount, galleryImages } = publicGallery(character);
  const blockedByCreator = Boolean(blocks?.blockedByCreator);

  const [liked, following, rooms, creatorInfo, comments, personaPick, updates, myPersonas, sharing, invite, price] = await Promise.all([
    viewer ? hasLiked(viewer.id, character.id) : false,
    viewer && !isOwner ? isFollowing(viewer.id, character.creatorId) : false,
    viewer ? listCharacterRooms(viewer.id, character.id) : [],
    userBadgeInfo(character.creatorId),
    character.commentCount > 0
      ? listCharacterComments({ characterId: character.id, creatorId: character.creatorId, viewer, sort })
      : Promise.resolve([]),
    viewer ? pickPersonaForPairing(viewer.id, character.pairing) : null,
    recentUpdates(character.id),
    viewer && character.scenarios.some(s => s.recommendedPersonas?.length) ? listPersonas(viewer.id) : [],
    shareData(character, viewer),
    isPublicWork(character) && query.inviteWork ? publicInviter(query.inviteWork, viewer) : null,
    viewer ? workCost({ recommended: character.recommendedModel, settings: character.chatSettings, clubTier: viewer.clubTier }) : null,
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

  const names = { user: viewer?.name ?? "당신", char: character.name };
  const scenes: FirstSceneData[] = character.scenarios.map((s, i) => {
    const scene = publicScene(s, names, character.cast, character.images);
    const { recommendedPersonas } = publicScenario(s, character.images);
    return {
      id: s.id, title: scene.title.trim() || `시작 상황 ${i + 1}`, scene,
      // 비회원이 보낼 수 있는 길이가 더 짧다. 보낼 수 없는 답장은 처음부터 보이지 않는다.
      replies: openingReplies(s, names, character.images, viewer ? Infinity : GUEST_TEXT_MAX),
      ...(recommendedPersonas?.length ? { recommendedPersonas } : {}),
    };
  });
  const publicDescription = publicAssetText(publicIntroText(character), character.images);
  // 카드와 같은 한 줄. 소개에 쓸 만한 글이 없으면 첫 대사를 보인다.
  const quote = openingLine({ name: character.name, description: publicDescription, firstMessage: publicAssetText(character.scenarios[0]?.firstMessage ?? "", character.images) });
  const line = cardLine({ name: character.name, tagline: publicAssetText(character.tagline ?? "", character.images), description: publicDescription }) || (quote && `“${quote}”`);
  // 방은 시작 설정 번호로 이어진다(chat/actions.ts startChat). 목록은 최근 대화 순이라 설정마다 첫 방이 이어 갈 방이다.
  const latest = rooms.filter((r, i) => r.scenarioIndex >= 0 && r.scenarioIndex < scenes.length && rooms.findIndex(o => o.scenarioIndex === r.scenarioIndex) === i);
  const returning = scenes.findIndex(s => s.id === query.scene);
  const card = query.card === "1" && sharing?.scenes.find(s => s.id === query.scene);
  const alternative = query.alt !== query.scene ? sharing?.scenes.find(s => s.id === query.alt) : undefined;
  const initialIndex = returning >= 0 ? returning : latest[0]?.scenarioIndex ?? 0;
  const trialStart = !viewer && guest ? { left: guest.left, scene: guest.view?.turns.length ? sceneStart(guest.view.scene) : undefined } : undefined;
  const member = Boolean(viewer);
  const status = [character.status !== "published" && "임시 저장", VISIBILITY_LABEL[character.visibility]].filter((v): v is string => Boolean(v));

  const ids = scenes.map(scene => scene.id);

  return (
    <div className={PAGE}>
      <HideAppHeader />
      <StartChatProvider key={JSON.stringify([character.id, viewer?.id, ids, returning, query.recommendation])}
        initialIndex={initialIndex} sceneIds={ids} roomIndexes={latest.filter(r => r.messageCount > 0).map(r => r.scenarioIndex)}>
        <WorkGallery images={galleryImages} hiddenCount={hiddenCount} name={character.name}>
          <article className={COLUMNS}>
            <WorkCover className={COVER}>
              <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.38),transparent_18%)] lg:hidden" />
              <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,var(--background),color-mix(in_srgb,var(--background)_62%,transparent)_9%,transparent_24%)] sm:hidden" />
              <div className="absolute inset-x-2 top-[max(0.375rem,env(safe-area-inset-top))] flex justify-between lg:inset-x-3 lg:top-auto lg:bottom-3 lg:justify-end">
                <BackToWorks className={cn(ON_COVER, "lg:hidden")} />
                {sharing && <SceneShare work={character.id} name={character.name} data={sharing} className={ON_COVER} />}
              </div>
            </WorkCover>

            <div className="relative flex min-w-0 flex-col max-sm:-mt-[1.875rem]">
              {ownerNotice && (
                <p className="mb-4 flex items-start gap-2 rounded-card border border-amber-500/30 bg-background p-3 text-sm text-amber-800 dark:text-amber-200">
                  <Info className="mt-0.5 size-4 shrink-0" />{ownerNotice}
                </p>
              )}
              <div className="flex min-w-0 items-start justify-between gap-2">
                <WorkBadges extra={status} work={{ ...character, game: Boolean(character.chatSettings?.game) }} />
                {(isOwner || isAdmin) && (
                  <Button variant="outline" size="sm" asChild className="-my-1">
                    <Link href={`${path}/edit`}><Pencil className="size-3.5" />수정</Link>
                  </Button>
                )}
              </div>
              <h1 className="mt-1.5 min-w-0 text-display font-bold break-words sm:mt-2.5">{character.name}</h1>
              {line && <p className="work-intro-text mt-1.5 line-clamp-3 font-serif text-story text-pretty text-muted-foreground lg:mt-2.5 lg:text-quote">{line}</p>}
              {!isAdmin && invite && <InviteChoice work={{ id: invite.id, name: invite.name }} />}
              {scenes.length > 0 && (
                <StartActions characterId={character.id} member={member} trial={trialStart} className={START_BAR}
                  like={<LikeButton characterId={character.id} initialLiked={liked} loggedIn={member} className="size-[3.375rem]" />} />
              )}
              <WorkThumbs className="mt-3 max-sm:-mx-[var(--catalog-gutter)] max-sm:px-[var(--catalog-gutter)] sm:mt-5" />

              <div className="mt-7 flex min-w-0 max-w-read flex-col gap-8">
                {card && <SharedQuestion scene={card} other={alternative} />}
                {scenes.length > 0 ? (
                  <FirstScene scenes={scenes}
                    // 관리자 테스트 대화는 차감하지 않으므로 1회 값을 적지 않는다.
                    start={{ characterId: character.id, member, trial: trialStart, cost: isAdmin ? undefined : price?.model && price.cost }}
                    reader={{ characterId: character.id, mine: viewer ? myPersonas.map(({ id, name }) => ({ id, name })) : null,
                      resume: returning >= 0 && typeof query.recommendation === "string" ? Number(query.recommendation) : undefined }}
                    personaHint={personaPick && !personaPick.matched ? personaPick.wanted : null}
                  />
                ) : (
                  <p className="rounded-card bg-muted/50 p-4 text-sm">아직 시작 상황이 없어 대화할 수 없어요.</p>
                )}

                <div className="flex min-w-0 flex-col gap-4">
                  <CharacterIntro
                    title="소개"
                    name={character.name}
                    description={publicAssetText(character.description, character.images)}
                    info={publicAssetText(character.details.info ?? "", character.images)}
                    content={introContent(character.introDesign, character.images)}
                    bodyClassName="work-intro-text work-profile-artwork"
                  />
                  <WorkTags tags={character.tags} />
                  <DetailsSection name={character.name} details={character.details} creatorComment={character.creatorComment} />
                  <CastSection
                    cast={publicRoles(character.cast, character.name, visibleImages)}
                    images={visibleImages}
                    className="work-profile-artwork"
                  />
                  <div className="flex min-w-0 items-center gap-2">
                    <Link href={`/creator/${character.creator.id}`} className="flex min-h-11 min-w-0 items-center gap-2.5 text-sm hover:text-primary">
                      <AvatarImg src={character.creator.image} name={character.creator.name} className="size-9" />
                      <span className="truncate font-semibold">{character.creator.name}</span>
                    </Link>
                    <UserBadge badge={creatorInfo.badge} />
                    <GradeBadge grade={creatorInfo.grade} className="hidden sm:inline-flex" />
                    <div className="ml-auto flex shrink-0 items-center">
                      {!isOwner && !blockedByCreator && <FollowButton creatorId={character.creatorId} initialFollowing={following} loggedIn={member} />}
                      {!isOwner && <CharacterActions characterId={character.id} characterName={character.name} creatorId={character.creatorId}
                        creatorName={character.creator.name} loggedIn={member} />}
                    </div>
                  </div>
                  {SHOW_PUBLIC_POPULARITY && (
                    <div className="flex flex-wrap items-center gap-3.5 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1"><MessageCircle aria-label="대화" className="size-4" />{compactNumber(character.chatCount)}</span>
                      <span className="flex items-center gap-1"><Heart aria-label="찜" className="size-4" />{compactNumber(character.likeCount)}</span>
                      <span className="flex items-center gap-1"><MessageSquareText aria-label="댓글" className="size-4" />{compactNumber(character.commentCount)}</span>
                    </div>
                  )}
                  {isAdmin ? <p className="text-sm font-semibold text-primary">관리자 테스트 대화 · 크라운 차감과 제작자 정산·통계에서 제외됩니다.</p> : isPublicWork(character) && (
                    <Suspense fallback={<Link href="/pricing" className="inline-flex min-h-11 items-center text-sub text-primary">요금 안내</Link>}>
                      <WorkPrice recommended={character.recommendedModel} settings={character.chatSettings} bonusOnly={character.nonCommercial} clubTier={viewer?.clubTier} />
                    </Suspense>
                  )}
                  {!isAdmin && character.nonCommercial && (
                    <p className="rounded-card bg-muted/50 px-4 py-3 text-sm leading-relaxed">
                      2차 창작 등 비상업 작품이라 보너스 {POINT_NAME}으로만 대화할 수 있고, 대화 중 장면 이미지는 만들 수 없어요.
                    </p>
                  )}
                  {!isOwner && !blockedByCreator && character.status === "published" && (
                    <DonationNudge
                      creator={{ id: character.creatorId, name: character.creator.name }}
                      character={{ id: character.id, name: character.name }}
                      loggedIn={member}
                    />
                  )}
                </div>

                <Comments
                  characterId={character.id}
                  comments={comments}
                  total={character.commentCount}
                  viewer={viewer ? { id: viewer.id, isAdmin, isCreator: isOwner } : null}
                  sort={sort}
                  blockedByCreator={blockedByCreator}
                  focus={query.tab === "comments"}
                />

                <div className="border-t pt-3">
                  <dl className="flex flex-wrap gap-x-3 gap-y-1 text-label text-subtle">
                    {[["생성일", character.createdAt], ["최초 공개일", character.publishedAt], ["최근 업데이트", updates[0]?.createdAt ?? character.updatedAt]].map(([label, date]) => (
                      <div key={label as string} className="flex gap-1.5">
                        <dt>{label as string}</dt>
                        <dd>{formatDate(date as Date | null)}</dd>
                      </div>
                    ))}
                  </dl>
                  <UpdateHistory updates={updates} />
                </div>
              </div>
            </div>
          </article>
        </WorkGallery>
      </StartChatProvider>

      <Suspense fallback={null}>
        <RelatedWorks character={character} viewer={viewer} />
      </Suspense>
    </div>
  );
}

/** 화면 아래 추천 목록이 늦어도 작품 소개와 대화 시작은 먼저 보여 준다. */
async function RelatedWorks({ character, viewer }: {
  character: NonNullable<Awaited<ReturnType<typeof getCharacter>>>;
  viewer: Awaited<ReturnType<typeof getCurrentUser>>;
}) {
  const [others, recommended] = await Promise.all([
    creatorOtherCharacters({ viewer, creatorId: character.creatorId, excludeId: character.id }),
    recommendedCharacters({
      viewer, characterId: character.id, creatorId: character.creatorId,
      categoryId: character.category?.id ?? null, tags: character.tags, pairing: character.pairing,
    }),
  ]);
  return (
    <div className="mt-10 flex flex-col gap-10 lg:mt-14 lg:gap-14">
      <CoverRow title={`${character.creator.name}님의 다른 캐릭터`} href={`/creator/${character.creatorId}`} items={others} />
      <CoverRow title="이런 캐릭터는 어때요?" items={recommended} />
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
    <div aria-busy className={PAGE}>
      <HideAppHeader />
      <div className={COLUMNS}>
        <Skeleton className={cn("aspect-[3/4] max-sm:rounded-none", COVER)} />
        <div className="relative flex flex-col gap-3 max-sm:-mt-[1.875rem]">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="mt-4 h-40 w-full max-w-read" />
        </div>
      </div>
    </div>
  );
}
