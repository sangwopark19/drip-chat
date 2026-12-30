import { shareData, publicInviter } from "@/lib/queries/scene-share";
import { SharedQuestion } from "@/components/character/scene-share";
import { isPublicWork, publicTitle, PUBLIC_ORIGIN } from "@/lib/public-work";
import { WorkPrice } from "@/components/character/work-price";
import { cookies, headers } from "next/headers";
import { guestKakaoBrowser } from "@/components/auth/auth-entry";
import { authProviders } from "@/lib/social-auth";
import { GuestChat } from "@/components/chat/guest-chat";
import { JoinRoom } from "@/app/(main)/chat/guest/join-room";
import { advertisedScene, chosenScene, communityScene, guestEligible, guestScenario, isScene, sceneStart } from "@/lib/guest/scenes";
import { trialStage } from "@/lib/guest/stage";
import { guestState, GUEST_COOKIE } from "@/lib/guest/store";
import { chatReturnPath } from "@/lib/chat/start-intent";
import { cache, Suspense } from "react";
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ChevronRight, Heart, Info, LockKeyhole, MessageCircle, MessageSquareText, Pencil } from "lucide-react";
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
import { ProfileGallery } from "@/components/character/profile-gallery";
import {
  BackToWorks,
  WorkTabs,
  ScenarioPicker,
  ScenarioScene,
  StartActions,
  StartChatProvider,
} from "@/components/character/start-chat-panel";
import { UpdateHistory, type CharacterUpdateItem } from "@/components/character/update-history";
import { AvatarImg } from "@/components/common/avatar-img";
import { HideAppHeader } from "@/components/layout/hide-app-header";
import { DonationNudge } from "@/components/donation/donation-nudge";
import { PairingWorkView } from "@/components/discover/use-pairing-prompt";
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
import { cardBlurb, publicIntroText } from "@/lib/character-intro";
import { publicUpdates } from "@/lib/character-updates";
import { POINT_NAME } from "@/lib/config";
import { pickPersonaForPairing } from "@/lib/chat/persona-pick";
import { homeSerif } from "@/lib/fonts";
import { compactNumber, formatDate } from "@/lib/format";
import { openingLine } from "@/lib/home-quote";
import { PAIRING_BADGE_HREF, pairingBadges } from "@/lib/pairing";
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
 * 캐릭터 상세. 이 화면의 일은 첫 대화로 들어가게 하는 것이라, 캐릭터(표지·이름·대사 한 줄)와
 * 시작 설정·대화 버튼을 위에 모으고(데스크톱은 첫 화면 안), 소개·첫 장면 전체·상세 정보는 탭 아래에 둔다.
 * 모바일은 첫 화면에 표지 옆으로 이름과 관계를 보여 주고, 고정 하단에는 선택한 장면의 대화 버튼을 둔다.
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

const START_BAR = "z-20 border-t bg-background/95 backdrop-blur max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:px-[18px] max-lg:pt-3 max-lg:pb-[max(env(safe-area-inset-bottom),12px)] lg:sticky lg:bottom-0 lg:mt-3 lg:py-4";
const WORK_GRID = "grid grid-cols-[min(40%,210px)_minmax(0,1fr)] gap-x-[18px] lg:grid-cols-[39%_minmax(0,1fr)] lg:gap-x-[5.8%]";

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

  const tab = query.tab === "comments" ? "comments" : "profile";
  const sort = query.sort === "likes" ? "likes" : "new";
  const path = `/character/${character.id}`;
  const { visibleImages, hiddenCount, galleryImages } = publicGallery(character);
  const blockedByCreator = Boolean(blocks?.blockedByCreator);

  const [liked, following, rooms, creatorInfo, comments, personaPick, updates, myPersonas, sharing, invite] = await Promise.all([
    viewer ? hasLiked(viewer.id, character.id) : false,
    viewer && !isOwner ? isFollowing(viewer.id, character.creatorId) : false,
    viewer ? listCharacterRooms(viewer.id, character.id) : [],
    userBadgeInfo(character.creatorId),
    tab === "comments"
      ? listCharacterComments({ characterId: character.id, creatorId: character.creatorId, viewer, sort })
      : Promise.resolve([]),
    // 시작 영역은 두 탭 모두 위에 보이므로 페르소나 안내도 탭과 상관없이 읽는다.
    viewer ? pickPersonaForPairing(viewer.id, character.pairing) : null,
    tab === "profile" ? recentUpdates(character.id) : Promise.resolve([]),
    viewer && character.scenarios.some(s => s.recommendedPersonas?.length) ? listPersonas(viewer.id) : [],
    shareData(character, viewer),
    isPublicWork(character) && query.inviteWork ? publicInviter(query.inviteWork, viewer) : null,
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
  const card = query.card === "1" && sharing?.scenes.find(s => s.id === query.scene);
  const alternative = query.alt !== query.scene ? sharing?.scenes.find(s => s.id === query.alt) : undefined;
  const initialIndex = returning >= 0 ? returning : roomIndexes[0] ?? 0;
  // 카테고리 이름이 관계 장르와 같으면(예: 카테고리 'BL') 배지를 한 번만 보인다.
  const pairings = pairingBadges(character.pairing).filter((b) => b !== character.category?.name);

  const ids = scenarios.map(scene => scene.id);
  const author = (
    <Link href={`/creator/${character.creator.id}`} className="inline-flex min-h-10 min-w-0 items-center gap-1 text-sm text-muted-foreground hover:text-primary">
      <span className="line-clamp-2 min-w-0">{character.creator.name}</span>
      <ChevronRight className="size-4 shrink-0" />
    </Link>
  );

  const tagLink = (tag: string) => (
    <Link key={tag} href={`/tags/${encodeURIComponent(tag)}`} className="inline-flex min-h-8 max-w-full items-center hover:text-primary">
      #{tag}
    </Link>
  );

  return (
    <div className={cn(homeSerif.variable, "mx-auto w-full max-w-[1038px] px-[19px] pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-10")}>
      {character.status === "published" && <PairingWorkView id={character.id} />}
      <HideAppHeader />
      <StartChatProvider key={JSON.stringify([character.id, viewer?.id, ids, returning, query.recommendation])}
        initialIndex={initialIndex} sceneIds={ids} roomIndexes={roomIndexes}>
        <div className="-mx-[19px] flex min-h-[54px] items-center justify-between gap-1 border-b bg-background/95 px-[19px] backdrop-blur max-lg:sticky max-lg:top-0 max-lg:z-20 lg:min-h-[60px]">
          <div className="flex min-w-0 items-center gap-1"><BackToWorks /><span className="font-bold">작품 상세</span></div>
          <div className="-mr-2 flex shrink-0 items-center">
            <LikeButton characterId={character.id} initialLiked={liked} loggedIn={Boolean(viewer)} />
            <CharacterActions characterId={character.id} characterName={character.name} creatorId={character.creatorId}
              creatorName={character.creator.name} loggedIn={Boolean(viewer)} isOwner={isOwner} sharing={sharing} />
          </div>
        </div>

        <article className="pt-[22px] lg:pt-8">
          {ownerNotice && (
            <p className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-200">
              <Info className="mt-0.5 size-4 shrink-0" />{ownerNotice}
            </p>
          )}
          <div className={WORK_GRID}>
            <aside className="work-profile-artwork col-start-1 row-span-3 row-start-1 min-w-0 self-center lg:sticky lg:top-[calc(var(--header-height)+1.5rem)] lg:row-span-6 lg:self-start">
              <ProfileGallery images={galleryImages} hiddenCount={hiddenCount} name={character.name} />
              <div className="mt-3 hidden flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground lg:flex">
                <span>공개 이미지 {galleryImages.length}장</span>
                {hiddenCount > 0 && <span className="inline-flex items-center gap-1"><LockKeyhole className="size-3.5" />비공개 {hiddenCount}장</span>}
              </div>
            </aside>

            <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 self-end">
              <h1 className="min-w-0 break-words font-serif text-[25px] font-bold leading-tight tracking-tight lg:text-[35px]">{character.name}</h1>
              <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                {character.chatSettings?.game && <Badge variant="secondary">채팅 게임</Badge>}
                {pairings.map(b => <Link key={b} className="hover:text-primary" href={PAIRING_BADGE_HREF[b]}>{b}</Link>)}
                {character.category && <Link href={`/category/${character.category.id}`} className="hover:text-primary">{character.category.name}</Link>}
                {character.isAdult ? <Badge variant="destructive">19</Badge> : <span>전체 이용가</span>}
                {character.isOfficial && <Badge variant="secondary">공식</Badge>}
                {character.isExclusive && <Badge className="bg-violet-600 text-white">아른 온리</Badge>}
                {character.nonCommercial && <Badge variant="secondary">2차 창작</Badge>}
                {character.status !== "published" && <Badge variant="outline">임시 저장</Badge>}
                {VISIBILITY_LABEL[character.visibility] && <Badge variant="outline">{VISIBILITY_LABEL[character.visibility]}</Badge>}
              </div>
            </div>
            <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-2">
              {author}
              {(isOwner || isAdmin) && <Button variant="outline" size="sm" asChild>
                <Link href={`${path}/edit`}><Pencil className="size-3.5" />수정</Link>
              </Button>}
            </div>
            <div className="contents lg:col-start-2 lg:block">
              <WorkLead name={character.name} tagline={publicAssetText(character.tagline ?? "", character.images)}
                description={publicDescription} quote={quote} className="work-intro-text" />
            </div>

            <div className="col-span-full min-w-0 lg:col-span-1 lg:col-start-2">
              {character.tags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                  {character.tags.slice(0, 4).map(tagLink)}
                  {character.tags.length > 4 && (
                    <details className="group max-w-full open:basis-full">
                      <summary className="inline-flex min-h-8 cursor-pointer items-center font-medium text-primary">
                        <span className="group-open:hidden">태그 +{character.tags.length - 4}</span>
                        <span className="hidden group-open:inline">태그 접기</span>
                      </summary>
                      <div className="flex flex-wrap gap-x-3">{character.tags.slice(4).map(tagLink)}</div>
                    </details>
                  )}
                </div>
              )}
              {isAdmin ? <p className="text-sm font-semibold text-primary">관리자 테스트 대화 · 크라운 차감과 제작자 정산·통계에서 제외됩니다.</p> : isPublicWork(character) && (
                <Suspense fallback={<Link href="/pricing" className="text-xs text-primary">요금 안내</Link>}>
                  <WorkPrice recommended={character.recommendedModel} settings={character.chatSettings} bonusOnly={character.nonCommercial} clubTier={viewer?.clubTier} />
                </Suspense>
              )}
              {!isAdmin && character.nonCommercial && (
                <p className="mt-3 rounded-xl bg-muted/50 px-3 py-2 text-sm leading-relaxed">
                  2차 창작 등 비상업 작품이라 보너스 {POINT_NAME}으로만 대화할 수 있고, 대화 중 장면 이미지는 만들 수 없어요.
                </p>
              )}
              {card && <SharedQuestion scene={card} other={alternative} />}
              {scenarios.length > 0 ? (
                <ScenarioPicker showSceneLink={tab === "profile"} cards={scenarios.map((s, i) => scenarioCard(s, i, names, character.cast))}
                  reader={{ characterId: character.id, mine: viewer ? myPersonas.map(({ id, name }) => ({ id, name })) : null,
                    resume: returning >= 0 && typeof query.recommendation === "string" ? Number(query.recommendation) : undefined }}
                  personaHint={personaPick && !personaPick.matched ? personaPick.wanted : null}
                />
              ) : (
                <p className="mt-6 rounded-xl bg-muted/50 p-4 text-sm">아직 시작 상황이 없어 대화할 수 없어요.</p>
              )}
              {scenarios.length > 0 && <StartActions characterId={character.id} className={START_BAR}
                trial={!viewer && guest ? { left: guest.left, scene: guest.view?.turns.length ? sceneStart(guest.view.scene) : undefined } : undefined}
                invite={!isAdmin && invite ? { id: invite.id, name: invite.name } : undefined} />}

              <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t pt-5">
                <div className="flex min-w-0 items-center gap-2">
                  <Link href={`/creator/${character.creator.id}`} className="flex min-w-0 items-center gap-2 text-sm">
                    <AvatarImg src={character.creator.image} name={character.creator.name} className="size-8" />
                    <span className="truncate font-medium">{character.creator.name}</span>
                  </Link>
                  <UserBadge badge={creatorInfo.badge} />
                  <GradeBadge grade={creatorInfo.grade} className="hidden sm:inline-flex" />
                  {!isOwner && !blockedByCreator && <FollowButton creatorId={character.creatorId} initialFollowing={following} loggedIn={Boolean(viewer)} className="h-9" />}
                </div>
                <div className="flex flex-wrap items-center gap-3.5 text-sm text-muted-foreground">
                  {SHOW_PUBLIC_POPULARITY && (
                    <>
                      <span className="flex items-center gap-1"><MessageCircle aria-label="대화" className="size-4" />{compactNumber(character.chatCount)}</span>
                      <span className="flex items-center gap-1"><Heart aria-label="찜" className="size-4" />{compactNumber(character.likeCount)}</span>
                      <span className="flex items-center gap-1"><MessageSquareText aria-label="댓글" className="size-4" />{compactNumber(character.commentCount)}</span>
                    </>
                  )}
                  <span className="lg:hidden">공개 이미지 {galleryImages.length}장</span>
                  {hiddenCount > 0 && <span className="inline-flex items-center gap-1 lg:hidden"><LockKeyhole className="size-3.5" />비공개 {hiddenCount}장</span>}
                </div>
              </div>
              <div className="mt-4 flex min-w-0 flex-col gap-6 *:scroll-my-24">
                <WorkTabs active={tab} characterId={character.id} count={character.commentCount} />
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
            </div>
          </div>
        </article>
      </StartChatProvider>

      {tab === "profile" && (
        <Suspense fallback={null}>
          <RelatedWorks character={character} viewer={viewer} />
        </Suspense>
      )}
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
    <div aria-busy className="mx-auto w-full max-w-[1038px] px-[19px]">
      <HideAppHeader />
      <Skeleton className="mb-[22px] h-[54px] w-full lg:mb-8 lg:h-[60px]" />
      <div className={WORK_GRID}>
        <Skeleton className="aspect-[3/4] w-full rounded-xl" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    </div>
  );
}
