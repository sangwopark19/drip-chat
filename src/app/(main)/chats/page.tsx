import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ChatRoomList, type ChatRoomItem } from "@/components/chats/chat-room-list";
import { GuestGate } from "@/components/chats/guest-gate";
import { GuestTrial } from "@/components/chats/guest-trial";
import { EmptyWorks } from "@/components/discover/section";
import { CoverCard, SectionHead } from "@/components/home/home-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { fillPlaceholders } from "@/lib/chat-format";
import { FEW_ROOMS } from "@/lib/chat-list";
import { GUEST_COOKIE, guestResume } from "@/lib/guest/store";
import { PAIRING_COOKIE, resolvePairingFilter } from "@/lib/pairing";
import { characterAccess } from "@/lib/queries/characters";
import { listRooms, previewLine } from "@/lib/queries/chats";
import { firstChatPicks } from "@/lib/queries/home";
import { getCurrentUser, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "채팅 목록" };

/** 홈 화면 추가 안내는 메시지가 모두 합쳐 이만큼 쌓인 회원(다섯 번쯤 주고받음)에게만 보인다 */
const INSTALL_TIP_MESSAGES = 10;

/*
 * 채팅 목록. 방마다 작품 표지와 마지막 한 줄을 보인다 (components/chats/chat-room-list.tsx, lib/chat-list.ts).
 * 새로 대화할 작품은 PC에서 목록 오른쪽에 늘 있고, 그보다 좁은 화면에서는 방이 적을 때만 목록 아래에 붙는다.
 * 비회원은 하던 체험이 있으면 그 대화를, 없으면 로그인 안내와 바로 대화해 볼 작품 하나를 본다.
 */
export default function ChatsPage() {
  return (
    <div className="catalog-width flex flex-col gap-3 pt-4 pb-16 lg:pt-6">
      <Suspense fallback={<ChatsSkeleton />}>
        <Rooms />
      </Suspense>
    </div>
  );
}

const title = <h1 className="flex min-h-11 items-center text-page font-bold">채팅</h1>;

async function Rooms() {
  if (!(await getCurrentUser())) {
    const trial = await guestResume((await cookies()).get(GUEST_COOKIE)?.value);
    if (trial) return (
      <>
        {title}
        <GuestTrial trial={trial} />
      </>
    );
    // 탈퇴 대기 중인 계정은 틀의 WithdrawalGate가 대기 화면으로 보낸다.
    return (
      <>
        {title}
        <GuestGate reason="로그인하면 나눈 대화가 여기에 모여요." next="/chats" />
      </>
    );
  }
  const me = await requireUser("/chats");
  const rows = await listRooms(me.id);

  const pairing = resolvePairingFilter((await cookies()).get(PAIRING_COOKIE)?.value, me.preferredPairing);
  if (!rows.length) {
    return (
      <>
        {title}
        <EmptyWorks title="아직 시작한 대화가 없어요" action={{ href: "/", label: "작품 둘러보기" }}
          works={{ title: "첫 대화 추천", items: await firstChatPicks(me, pairing) }} />
      </>
    );
  }

  const rooms: ChatRoomItem[] = rows.map((r) => {
    const access = characterAccess(
      {
        status: r.characterStatus,
        visibility: r.characterVisibility,
        moderation: r.characterModeration,
        reviewStatus: r.characterReviewStatus,
        isAdult: r.characterIsAdult,
        creatorId: r.characterCreatorId,
      },
      me,
    );
    // 잠긴 방은 검색·RSC 응답에도 원래 이름·표지·방 제목·시작 설정·미리보기를 보내지 않는다.
    // 사이트가 성인 콘텐츠를 숨기는 중(adult_closed)이면 19·성인 표시 없이 '대화 불가'로만 보인다.
    const closed = access === "adult_closed";
    const adultHidden = access.startsWith("adult") && !closed;
    const hidden = access !== "ok";
    const last = hidden
      ? { line: "", quoted: false, mine: false }
      : previewLine(r, me.name);
    return {
      id: r.id,
      title: hidden ? "" : r.title,
      resumeHint: hidden ? null : r.resumeHint,
      scenario: !hidden && r.scenarioTitle
        ? fillPlaceholders(r.scenarioTitle, { user: r.previewUserName || me.name || "나", char: r.characterName }) : "",
      characterName: hidden ? "가려진 대화" : r.characterName,
      characterImage: hidden ? null : r.characterImage,
      lastMessageAt: r.lastMessageAt,
      ...last,
      adultHidden,
      status: access === "ok" ? "ok" : access === "deleted" ? "deleted" : access === "violated" ? "violated" : adultHidden ? "adult" : "private",
    };
  });
  const talked = rows.reduce((sum, r) => sum + r.messageCount, 0) >= INSTALL_TIP_MESSAGES;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-12 xl:grid-cols-[minmax(0,1fr)_23rem]">
      <ChatRoomList rooms={rooms} installTip={talked} />
      <Suspense>
        <NewChatPicks few={rows.length <= FEW_ROOMS} works={firstChatPicks(me, pairing, [...new Set(rows.map((r) => r.characterId))])} />
      </Suspense>
    </div>
  );
}

/** 새로 대화할 작품. PC는 목록 오른쪽 두 칸, 좁은 화면은 방이 적어 자리가 남을 때만 목록 아래 가로 줄이다 */
async function NewChatPicks({ few, works }: { few: boolean; works: ReturnType<typeof firstChatPicks> }) {
  const items = await works;
  if (!items.length) return null;
  return (
    <section aria-label="새 대화 추천" className={few ? "min-w-0" : "min-w-0 max-lg:hidden"}>
      <SectionHead title="새 대화 추천" />
      <div className="poster-shelf mt-1 lg:m-0 lg:grid lg:grid-cols-2 lg:gap-y-6 lg:overflow-visible lg:p-0">
        {items.map((c, i) => <CoverCard key={c.id} c={c} className={i > 3 ? "lg:hidden" : undefined} />)}
      </div>
    </section>
  );
}

function ChatsSkeleton() {
  return (
    <div aria-busy className="flex max-w-3xl flex-col gap-2">
      <Skeleton className="h-11 w-24 rounded-full" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 py-2.5">
          <Skeleton className="aspect-[3/4] w-14 shrink-0 rounded-lg" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}
