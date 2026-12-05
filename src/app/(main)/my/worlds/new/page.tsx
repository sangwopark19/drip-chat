import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { WorldEditorScreen } from "@/components/worlds/world-editor";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "세계관 만들기" };

export default function NewWorldPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col gap-2">
        <Link href="/my/worlds" className="flex w-fit items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> 내 세계관
        </Link>
        <h1 className="text-xl font-bold">세계관 만들기</h1>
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
