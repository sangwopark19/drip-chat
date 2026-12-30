import { roomScenario } from "@/lib/guest/scenes";
import { Suspense } from "react";
import { inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChatView } from "@/components/chat/chat-view";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { imageGenerations } from "@/db/schema";
import { adsConfig } from "@/lib/ads/shared";
import { openingCast, resolveCastSpeaker } from "@/lib/cast-format";
import { creatorCommands, roomCommands } from "@/lib/chat-commands";
import { fillOpening, fillPlaceholders } from "@/lib/chat-format";
import { chatBlock, hidesChatContent } from "@/lib/chat/access";
import { resolvePersona } from "@/lib/chat/context";
import { activeGeneration, generationInfo } from "@/lib/chat/generation";
import { memoryCount } from "@/lib/chat/memory";
import { referenceEditCost, resolveSceneImage } from "@/lib/chat/scene-image";
import { BUBBLE_COLORS, LOREBOOK_MAX_LIMIT, ROOM_MESSAGES_LIMIT } from "@/lib/config";
import { readingKey, roomBalance } from "@/lib/chat/room-wallet";
import { readerStatusWindow } from "@/lib/chat/reader-status-window";
import { PaymentNotice } from "@/components/store/payment-notice";
import { homeSerif } from "@/lib/fonts";
import { getCharacter } from "@/lib/queries/characters";
import {
  getRoomFeedback,
  getRoomForUser,
  getRoomMessages,
  hasSentMessage,
  listCharacterRooms,
  listChatModels,
  listPersonas,
  listUserNotes,
} from "@/lib/queries/chats";
import { canSeeAdult, requireUser } from "@/lib/session";
import { publicImagePrefixes } from "@/lib/storage";
import { loadLinkedWorld } from "@/lib/worlds/linked";
import { lorebookEntryCount } from "@/lib/worlds/prompt";

export const metadata: Metadata = { title: "대화" };

export default function ChatPage(props: PageProps<"/chat/[roomId]">) {
  // 첫 상황을 홈과 같은 명조로 그린다 (font-serif가 이 글꼴을 쓰게 변수만 건다).
  return (
    <div className={`${homeSerif.variable} contents`}>
      <Suspense fallback={<ChatSkeleton />}>
        <ChatLoader params={props.params} />
      </Suspense>
    </div>
  );
}

async function ChatLoader({ params }: { params: PageProps<"/chat/[roomId]">["params"] }) {
  const { roomId } = await params;
  const current = await requireUser(`/chat/${roomId}`);
  const room = await getRoomForUser(roomId, current.id);
  if (!room) notFound();
  const character = await getCharacter(room.characterId);
  if (!character) notFound();

  // 대화할 수 없는 캐릭터여도 지난 대화는 읽기 전용으로 보여 준다. 성인 게이트는 내용까지 가린다.
  const block = chatBlock(character, current);
  const hideContent = hidesChatContent(block);
  const allowAdult = canSeeAdult(current) && character.isAdult;
  // 생성 중인 답변을 메시지보다 먼저 확인한다. 그사이 끝나면 메시지에 답변이 들어 있고 이어보기는 최종본을 다시 보내며,
  // 메시지를 먼저 읽으면 그 뒤에 끝난 답변은 메시지에도 생성 중 목록에도 없게 된다.
  const generating = hideContent ? null : await activeGeneration(room.id);

  const [rows, models, personas, rooms, persona, notes, feedback, sceneModel, memories, wallet, world] = await Promise.all([
    hideContent ? Promise.resolve([]) : getRoomMessages(room.id),
    listChatModels(current.clubTier),
    listPersonas(current.id),
    listCharacterRooms(current.id, character.id),
    resolvePersona(room),
    listUserNotes(current.id, character.id),
    getRoomFeedback(room.id, current.id),
    resolveSceneImage(character, allowAdult),
    memoryCount(room.id),
    // 세션을 읽은 뒤 activeGeneration이 만료된 선차감을 복구했을 수 있다.
    roomBalance(current.id, character.id, character.nonCommercial),
    // 세계관 로어북도 적용 개수에 함께 세므로 개수만 쓴다(세계관 글·로어북 내용은 화면에 내려보내지 않는다).
    loadLinkedWorld(character),
  ]);
  const generationIds = [...new Set(rows.flatMap((m) => m.attachments.map((a) => a.generationId)))].filter((id) =>
    /^[0-9a-f-]{36}$/i.test(id),
  );
  const checkFirst = adsConfig() !== null && !hideContent && !rows.some(m => m.role === "user");
  const [hasSent, editCost, imageRatings] = await Promise.all([
    checkFirst ? hasSentMessage(current.id) : false,
    sceneModel.model ? referenceEditCost(character, sceneModel.explicit) : null,
    generationIds.length ? db
        .select({ id: imageGenerations.id, rating: imageGenerations.rating, feedback: imageGenerations.feedback })
        .from(imageGenerations)
        .where(inArray(imageGenerations.id, generationIds))
      : [],
  ]);
  const firstChat = !room.adminTest && checkFirst && !hasSent;

  const scenario = roomScenario(character, room);
  const names = { user: persona.name, char: character.name };
  const fill = (text: string) => fillPlaceholders(text, names);
  const initialModelId =
    [room.modelId, character.recommendedModel].find((id) => id && models.some((m) => m.id === id)) ??
    models.find((m) => m.isDefault)?.id ??
    models[0]?.id ??
    "";
  const lorebookMax = Math.min(character.chatSettings?.lorebookMax ?? LOREBOOK_MAX_LIMIT, LOREBOOK_MAX_LIMIT);
  const bubble = BUBBLE_COLORS.some((b) => b.value === room.style.bubble) ? room.style.bubble! : BUBBLE_COLORS[0].value;
  // 잠긴 비공개 에셋은 주소를 내려보내지 않는다. 내용을 가리는 성인 게이트·성인 콘텐츠 숨김이면 캐릭터 그림도 보내지 않는다.
  const visibleImages = hideContent ? [] : character.images.filter((i) => !i.hidden || room.unlockedImages.includes(i.id));
  // 시작 설정이 정한 첫 대사 화자 (인물 카드). 얼굴은 이 방에서 볼 수 있는 에셋일 때만 보낸다.
  const firstSpeaker = openingCast(scenario, character.cast).speaker;

  return (
    <ChatView
      key={`${room.id}/${block?.code ?? "active"}`}
      room={{
        id: room.id,
        adminTest: room.adminTest,
        title: hideContent ? "" : room.title,
        resumeHint: hideContent ? null : room.resumeHint,
        userNote: hideContent ? "" : room.userNote,
        personaId: room.personaId,
        userNoteId: room.userNoteId,
        scenarioIndex: room.scenarioIndex,
        storyMode: room.storyMode,
        impersonation: room.impersonation,
        imagesEnabled: room.imagesEnabled,
        voice: room.style.voice ?? "default",
        statusTop: room.style.statusTop === true,
        multiImage: room.style.multiImage !== false,
        autoImage: room.autoImage,
        inlineImages: room.inlineImages,
        bubble,
        lorebookLimit: Math.min(room.lorebookLimit, lorebookMax),
        lorebookAdjusted: room.lorebookLimit > lorebookMax,
        memoryBookAuto: room.memoryBookAuto,
        hasMemoryBook: Boolean(room.memoryBook.trim()),
        detailedMemory: room.detailedMemory,
        memoryChunks: room.memoryChunks,
        messageCount: rows.length || room.messageCount,
        memoryCount: memories,
        branchedFrom: room.branchedFrom,
      }}
      character={{
        id: character.id,
        name: hideContent ? "가려진 대화" : character.name,
        images: visibleImages,
        // 화자 이름·얼굴을 찾는 데 쓰는 항목만 보낸다 (카드 본문은 보내지 않는다).
        cast: hideContent ? [] : character.cast.map(({ id, name, aliases, imageId }) => ({ id, name, aliases, ...(imageId ? { imageId } : {}) })),
        lockedImages: hideContent ? 0 : character.images.length - visibleImages.length,
        // 성인 콘텐츠를 숨기는 중이면 머리글의 19 표시도 뺀다
        isAdult: character.isAdult && block?.code !== "closed",
        nonCommercial: character.nonCommercial,
        recommendedModel: hideContent ? null : character.recommendedModel,
        chatSettings: {
          modelConfig: character.chatSettings?.modelConfig,
          outputLevel: character.chatSettings?.outputLevel,
          thinkingLevel: character.chatSettings?.thinkingLevel,
        },
        systemTemplate: character.systemTemplate,
        lorebookCount: lorebookEntryCount(character.keywordBooks, world),
        lorebookMax,
        commands: hideContent
          ? []
          : roomCommands(creatorCommands(character.chatSettings), rows.map((m) => m.meta.command)).map((c) => ({
              ...c,
              description: fill(c.description),
            })),
        // 시작 값 출처를 정한 항목은 이 방의 시작 설정 날짜·시간·장소로 시작한다 (모델에 보내는 첫 장면 태그와 같다).
        statusWindow: hideContent
          ? null
          : readerStatusWindow(character.chatSettings?.statusWindow, {
              fill,
              start: scenario,
              commands: creatorCommands(character.chatSettings),
            }),
      }}
      // 화면에 보이는 시작 설정 글(날짜·장소·제작자 답변 고르기)은 이름 자리를 채워 보낸다.
      scenario={
        hideContent || !scenario
          ? null
          : {
              title: fill(scenario.title ?? ""),
              date: fill(scenario.date ?? ""),
              location: fill(scenario.location ?? ""),
              replySuggestions: (scenario.replySuggestions ?? []).map(fill),
            }
      }
      opening={
        hideContent
          ? { situation: "", firstMessage: "", playGuide: "" }
          : {
              // 오래된 메시지를 생략해 보여 줄 때는 첫 장면을 맨 위에 붙이지 않는다.
              situation: scenario && rows.length < ROOM_MESSAGES_LIMIT ? fillOpening(scenario.situation, names) : "",
              firstMessage: scenario && rows.length < ROOM_MESSAGES_LIMIT ? fillOpening(scenario.firstMessage, names) : "",
              playGuide: fill(scenario?.playGuide ?? ""),
              ...(firstSpeaker ? { speaker: resolveCastSpeaker(firstSpeaker.name, character.cast, visibleImages) } : {}),
            }
      }
      initialMessages={rows.map((m) => ({
        id: m.id,
        role: m.role === "user" ? "user" : "assistant",
        parts: [{ type: "text", text: m.content }],
      }))}
      initialVariants={Object.fromEntries(rows.filter((m) => m.variants.length > 1).map((m) => [m.id, m.variants]))}
      initialExtras={Object.fromEntries(
        rows
          .filter((m) => m.attachments.length || m.meta.layouts || feedback[m.id] || m.role === "user")
          .map((m) => [
            m.id,
            {
              attachments: m.attachments,
              layouts: m.meta.layouts,
              rating: feedback[m.id],
              // 저장된 사용자 메시지는 보낼 때 남긴 단축어 기록으로만 칩을 만든다 (기록이 없으면 평범한 글).
              ...(m.role === "user" ? { command: hideContent ? null : (m.meta.command ?? null) } : {}),
            },
          ]),
      )}
      imageRatings={Object.fromEntries(imageRatings.map((r) => [r.id, { rating: r.rating, feedback: r.feedback }]))}
      models={models}
      initialModelId={initialModelId}
      personas={hideContent ? [] : personas.map((p) => ({ id: p.id, name: p.name, description: p.description, isDefault: p.isDefault }))}
      persona={{ name: hideContent ? "" : persona.name, source: persona.source }}
      rooms={hideContent ? [] : rooms}
      notes={hideContent ? [] : notes.map((n) => ({
        id: n.id,
        characterId: n.characterId,
        title: n.title,
        content: n.content,
        extended: n.extended,
        updatedAt: n.updatedAt.toISOString(),
      }))}
      wallet={room.adminTest ? { ...wallet, freeReply: null, chatAttend: false, attendByChat: false } : wallet}
      own={character.creatorId === current.id}
      viewerId={current.id}
      readingKey={room.adminTest || block ? null : readingKey(current.id, room.id)}
      paymentNotice={!block && !character.nonCommercial && character.creatorId !== current.id ? <PaymentNotice /> : null}
      sceneImageCost={sceneModel.model ? room.adminTest ? 0 : (editCost ?? sceneModel.model.cost) : null}
      explicitScene={sceneModel.explicit}
      imagePrefixes={publicImagePrefixes()}
      activeGeneration={generating ? generationInfo(generating) : null}
      firstChat={firstChat}
      // 방을 메시지보다 먼저 읽었으므로, 그사이 다른 화면에서 생긴 변경도 화면이 이 번호 뒤로 다시 받는다.
      syncSeq={room.eventSeq}
      block={block}
    />
  );
}

function ChatSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8">
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-28 w-3/4 rounded-2xl" />
      <Skeleton className="ml-auto h-12 w-1/2 rounded-2xl" />
      <Skeleton className="h-24 w-2/3 rounded-2xl" />
    </div>
  );
}
