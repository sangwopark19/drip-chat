import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ChatRoomList, type ChatRoomItem } from "@/components/chats/chat-room-list";
import { ChatsEmpty } from "@/components/chats/chats-empty";
import { GuestGate } from "@/components/chats/guest-gate";
import { GuestTrial } from "@/components/chats/guest-trial";
import { Skeleton } from "@/components/ui/skeleton";
import { InstallTip } from "@/components/web-app/install";
import { fillPlaceholders } from "@/lib/chat-format";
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
 * 채팅 목록. 위 '이어서 대화하기'는 지금 열 수 있는 최근 방을,
 * 아래 '지난 대화'는 나머지 방을 촘촘한 목록으로 보여 준다 (components/chats/chat-room-list.tsx, lib/chat-list.ts).
 * 비회원은 하던 체험이 있으면 그 대화를, 없으면 로그인 안내와 바로 대화해 볼 작품 하나를 본다.
 * 대화가 하나도 없으면 첫 대화로 권할 작품 표지를 보여 준다 (components/chats/chats-empty.tsx).
 */
export default function ChatsPage() {
  return (
    <div className="mx-auto flex w-full max-w-[748px] flex-col gap-4 px-[var(--catalog-gutter)] py-6 [--catalog-gutter:1.125rem] sm:py-8 sm:[--catalog-gutter:1.5rem]">
      <Suspense fallback={<ChatsSkeleton />}>
        <Rooms />
      </Suspense>
    </div>
  );
}

async function Rooms() {
  if (!(await getCurrentUser())) {
    const trial = await guestResume((await cookies()).get(GUEST_COOKIE)?.value);
    if (trial) return (
      <>
        <h1 className="text-2xl font-bold lg:text-[30px]">채팅</h1>
        <GuestTrial trial={trial} />
      </>
    );
    // 탈퇴 대기 중인 계정은 틀의 WithdrawalGate가 대기 화면으로 보낸다.
    return (
      <>
        <h1 className="text-2xl font-bold lg:text-[30px]">채팅</h1>
        <GuestGate reason="로그인하면 나눈 대화가 여기에 모여요." next="/chats" />
      </>
    );
  }
  const me = await requireUser("/chats");
  const rows = await listRooms(me.id);

  if (!rows.length) {
    const saved = (await cookies()).get(PAIRING_COOKIE)?.value;
    const picks = await firstChatPicks(me, resolvePairingFilter(saved, me.preferredPairing));
    return <ChatsEmpty picks={picks} />;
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
    // 잠긴 방은 검색·RSC 응답에도 원래 이름·장르·방 제목·시작 설정·미리보기·노트를 보내지 않는다.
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
      pairing: hidden ? "" : r.characterPairing,
      lastMessageAt: r.lastMessageAt,
      ...last,
      adultHidden,
      status: access === "ok" ? "ok" : access === "deleted" ? "deleted" : access === "violated" ? "violated" : adultHidden ? "adult" : "private",
      personaName: hidden ? null : r.personaName,
      noteLabel: hidden ? null : r.noteTitle ?? (r.hasRoomMemo ? "방 전용 메모" : null),
    };
  });
  const talked = rows.reduce((sum, r) => sum + r.messageCount, 0) >= INSTALL_TIP_MESSAGES;
  return <ChatRoomList rooms={rooms} tip={talked && <InstallTip />} />;
}

function ChatsSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-7 w-28" />
      <Skeleton className="h-10 w-full rounded-xl" />
      <div className="grid gap-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-xl" />
        ))}
      </div>
      <div className="flex flex-col gap-1">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 py-2.5">
            <Skeleton className="h-16 w-12 shrink-0 rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
