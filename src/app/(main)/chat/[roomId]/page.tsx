import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChatView } from "@/components/chat/chat-view";
import { Skeleton } from "@/components/ui/skeleton";
import { listEnabledModels } from "@/lib/ai/models";
import { fillPlaceholders } from "@/lib/chat-format";
import { resolvePersona } from "@/lib/chat/context";
import { canViewCharacter, getCharacter } from "@/lib/queries/characters";
import { getRoomForUser, getRoomMessages, listCharacterRooms, listPersonas } from "@/lib/queries/chats";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "대화" };

export default function ChatPage(props: PageProps<"/chat/[roomId]">) {
  return (
    <Suspense fallback={<ChatSkeleton />}>
      <ChatLoader params={props.params} />
    </Suspense>
  );
}

async function ChatLoader({ params }: { params: PageProps<"/chat/[roomId]">["params"] }) {
  const { roomId } = await params;
  const current = await requireUser(`/chat/${roomId}`);
  const room = await getRoomForUser(roomId, current.id);
  if (!room) notFound();
  const character = await getCharacter(room.characterId);
  if (!character || !canViewCharacter(character, current)) notFound();

  const [rows, models, personas, rooms, persona] = await Promise.all([
    getRoomMessages(room.id),
    listEnabledModels(),
    listPersonas(current.id),
    listCharacterRooms(current.id, character.id),
    resolvePersona(room, current.name),
  ]);

  const scenario = character.scenarios[room.scenarioIndex] ?? character.scenarios[0] ?? null;
  const names = { user: persona.name, char: character.name };
  const initialModelId =
    [room.modelId, character.recommendedModel].find((id) => id && models.some((m) => m.id === id)) ??
    models.find((m) => m.isDefault)?.id ??
    models[0]?.id ??
    "";

  return (
    <ChatView
      key={room.id}
      room={{
        id: room.id,
        title: room.title,
        userNote: room.userNote,
        personaId: room.personaId,
        scenarioIndex: room.scenarioIndex,
      }}
      character={{ id: character.id, name: character.name, images: character.images }}
      scenario={scenario}
      opening={{
        situation: scenario ? fillPlaceholders(scenario.situation, names) : "",
        firstMessage: scenario ? fillPlaceholders(scenario.firstMessage, names) : "",
        playGuide: scenario?.playGuide ?? "",
      }}
      initialMessages={rows.map((m) => ({
        id: m.id,
        role: m.role === "user" ? "user" : "assistant",
        parts: [{ type: "text", text: m.content }],
      }))}
      initialVariants={Object.fromEntries(rows.filter((m) => m.variants.length > 1).map((m) => [m.id, m.variants]))}
      models={models}
      initialModelId={initialModelId}
      personas={personas.map((p) => ({ id: p.id, name: p.name, description: p.description, isDefault: p.isDefault }))}
      rooms={rooms}
      points={current.points}
    />
  );
}

function ChatSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-28 w-3/4 rounded-2xl" />
      <Skeleton className="ml-auto h-12 w-1/2 rounded-2xl" />
      <Skeleton className="h-24 w-2/3 rounded-2xl" />
    </div>
  );
}
