import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Download, FileText, Gamepad2, MessagesSquare } from "lucide-react";
import { CreationGuide } from "@/components/character-editor/creation-guide";
import { CREATION_LABELS, creationHref } from "@/lib/creation";
import { homeSerif } from "@/lib/fonts";
import { relativeTime } from "@/lib/format";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { latestRestore } from "../character/new/editor-data";

export const metadata: Metadata = { title: "만들기" };

const choices = [
  {
    type: "character", icon: MessagesSquare,
    description: <>성격과 말투를 정하고<br className="hidden sm:block" /> 첫 대화를 시작해요.</>,
    surface: "border-primary/25 bg-[#fcebf2] hover:border-primary/60 dark:bg-primary/10",
    tone: "text-primary",
  },
  {
    type: "game", icon: Gamepad2,
    description: <>세계관과 능력치, 아이템으로<br className="hidden sm:block" /> 모험을 설계해요.</>,
    surface: "border-violet-400/45 bg-[#f2edfc] hover:border-violet-500 dark:bg-violet-400/10",
    tone: "text-[#663393] dark:text-violet-300",
  },
] as const;

const row = "group flex min-w-0 items-center gap-4 rounded-2xl border bg-card p-5 transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring sm:gap-6 sm:px-7 sm:py-6";
const arrow = "ml-auto size-5 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1";

export default function CreatePage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto w-full max-w-[51rem] px-4 py-6 break-keep sm:px-7 sm:py-12")}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:mb-8">
        <h1 className="font-serif text-[1.55rem] font-bold tracking-tight sm:text-[2.125rem]">무엇을 만들까요?</h1>
        <CreationGuide />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
        {choices.map(({ type, icon: Icon, description, surface, tone }) => (
          <Link key={type} href={creationHref(type)} className={cn(
            "group relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-2xl border p-5 transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:block sm:p-7", surface,
          )}>
            <Icon aria-hidden strokeWidth={1.55} className={cn("row-span-2 size-9 sm:mb-4 sm:size-14", tone)} />
            <h2 className="text-lg font-bold tracking-tight sm:mb-2 sm:text-2xl">{CREATION_LABELS[type]}</h2>
            <p className="col-start-2 text-sm leading-relaxed text-foreground/80 sm:text-base">{description}</p>
            <ChevronRight aria-hidden className={cn(arrow, "col-start-3 row-span-2 row-start-1 sm:absolute sm:top-7 sm:right-6 sm:size-6", tone)} />
          </Link>
        ))}
        <Link href={creationHref("transfer")} className={cn(row, "sm:col-span-2")}>
          <Download aria-hidden strokeWidth={1.65} className="size-9 shrink-0 text-teal-700 sm:size-11 dark:text-teal-300" />
          <div>
            <h2 className="text-lg font-bold tracking-tight sm:text-xl">{CREATION_LABELS.transfer}</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">설정 원문이나 캐릭터 카드를 초안으로 옮겨요.</p>
          </div>
          <ChevronRight aria-hidden className={cn(arrow, "text-muted-foreground")} />
        </Link>
      </div>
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
