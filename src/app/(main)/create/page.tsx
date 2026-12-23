import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";
import { CreationGuide } from "@/components/character-editor/creation-guide";
import { CreationChoices, type CreationChoiceProps } from "@/components/character-editor/creation-choices";
import { creationHref } from "@/lib/creation";
import { homeSerif } from "@/lib/fonts";
import { relativeTime } from "@/lib/format";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { latestRestore } from "../character/new/editor-data";

export const metadata: Metadata = { title: "만들기" };

const row = "group flex min-w-0 items-center gap-4 rounded-2xl border bg-card p-5 transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring sm:gap-6 sm:px-7 sm:py-6";
const arrow = "ml-auto size-5 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1";

function CreationLink({ type, ...props }: CreationChoiceProps) {
  return <Link href={creationHref(type)} {...props} />;
}

export default function CreatePage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto w-full max-w-[51rem] px-4 py-6 break-keep sm:px-7 sm:py-12")}>
      <CreationChoices choice={CreationLink} guide={<CreationGuide />} />
      <Suspense fallback={null}><ContinueWork /></Suspense>
    </div>
  );
}

async function ContinueWork() {
  const user = await getCurrentUser();
  if (!user) return <p className="mt-6 text-center text-sm text-muted-foreground">로그인하면 내 작품을 이어서 만들 수 있어요.</p>;
  const recent = await latestRestore(user.id);
  return (
    <section className="mt-8 sm:mt-10" aria-label="내 작품">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-serif text-xl font-bold tracking-tight sm:text-2xl">{recent ? "이어서 만들기" : "내 작품"}</h2>
        <Link href="/my/characters" className="flex min-h-10 items-center text-sm font-semibold text-primary hover:underline">
          내 작품 보기 <ChevronRight aria-hidden className="size-4" />
        </Link>
      </div>
      {recent ? (
        <Link href={recent.href} className={cn(row, "sm:py-4")}>
          <FileText aria-hidden className="size-7 shrink-0 text-muted-foreground" />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="truncate font-semibold">{recent.name.trim() || "제목 없는 작품"}</span>
            <span className="text-xs text-muted-foreground">임시 저장 · {relativeTime(recent.updatedAt)}</span>
          </span>
          <ChevronRight aria-hidden className={arrow} />
        </Link>
      ) : <p className="text-sm text-muted-foreground">임시 저장한 작품이 여기에 표시돼요.</p>}
      <p className="mt-4 text-sm text-muted-foreground"><strong className="text-foreground">{user.name}</strong> 이름으로 작품을 등록해요.</p>
    </section>
  );
}
