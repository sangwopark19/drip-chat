import { homeSerif } from "@/lib/fonts";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { WorldPrivacyBadge } from "@/components/worlds/world-privacy";
import { WorldEditorScreen } from "@/components/worlds/world-editor";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "세계관 만들기" };

export default function NewWorldPage() {
  return (
    <div className={`${homeSerif.variable} mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8`}>
      <div className="flex flex-col gap-2">
        <Link href="/my/worlds" className="flex w-fit items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> 내 세계관
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-serif text-2xl font-bold tracking-tight lg:text-[30px]">세계관 만들기</h1>
          <WorldPrivacyBadge />
        </div>
      </div>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <NewWorld />
      </Suspense>
    </div>
  );
}

async function NewWorld() {
  await requireUser("/my/worlds/new");
  return <WorldEditorScreen world={null} />;
}
