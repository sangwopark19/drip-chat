import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { guestPath } from "@/lib/guest/scenes";
import { guestWork } from "@/lib/guest/store";
import { isPublicWork } from "@/lib/public-work";
import { getCharacter } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";
import { JoinRoom } from "./join-room";

export const metadata = { title: "대화 이어가기", robots: { index: false } };

export default function GuestReturn({ searchParams }: PageProps<"/chat/guest">) {
  return <Suspense fallback={null}><Return searchParams={searchParams} /></Suspense>;
}

async function Return({ searchParams }: Pick<PageProps<"/chat/guest">, "searchParams">) {
  const parsed = z.uuid().safeParse((await searchParams).resume);
  if (!parsed.success) notFound();
  await requireUser(guestPath(parsed.data));
  const trial = await guestWork(parsed.data);
  const work = trial && await getCharacter(trial.characterId);
  // 그사이 공개를 멈춘 작품은 이름도 안내하지 않는다.
  return <JoinRoom key={parsed.data} id={parsed.data} work={work && isPublicWork(work) ? { id: work.id, name: work.name } : undefined} />;
}
