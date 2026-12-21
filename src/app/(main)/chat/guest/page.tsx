import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { guestPath } from "@/lib/guest/scenes";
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
  return <JoinRoom key={parsed.data} id={parsed.data} />;
}
