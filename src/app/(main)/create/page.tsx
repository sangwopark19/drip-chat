import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Download, FileText, Gamepad2, MessagesSquare } from "lucide-react";
import { CreationGuide } from "@/components/character-editor/creation-guide";
import { HideFooter } from "@/components/layout/footer-gate";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { CREATION_LABELS, creationHref } from "@/lib/creation";
import { relativeTime } from "@/lib/format";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { latestRestore } from "../character/new/editor-data";

export const metadata: Metadata = { title: "작품 만들기" };

const CARD = "group rounded-card border bg-card transition-colors hover:border-primary/50";
const ARROW = "size-5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:group-hover:translate-x-1";

/** 앱의 만들기(components/character-editor/creation-choices.tsx)와 같은 종류·설명이다 */
const TYPES = [
  { type: "character", icon: MessagesSquare, description: "성격과 말투를 정하고 첫 대화를 시작해요." },
  { type: "game", icon: Gamepad2, description: "세계관과 능력치, 아이템으로 모험을 설계해요." },
  { type: "transfer", icon: Download, description: "설정 원문이나 캐릭터 카드를 초안으로 옮겨요." },
] as const;

/*
 * 만들기 입구. 쓰던 작품이 있으면 맨 위에 가장 최근 것 한 줄, 그 아래 종류 석 장이다.
 * 비회원도 열 수 있다. 푸터(사업자 정보)는 비회원에게만 남긴다.
 */
export default function CreatePage() {
  return (
    <PageFrame>
      <PageHeader title="작품 만들기" action={<CreationGuide />} />
      <Suspense fallback={null}><ContinueWork /></Suspense>
      <ul className="grid gap-3 lg:grid-cols-3">
        {TYPES.map(({ type, icon: Icon, description }) => (
          <li key={type} className="min-w-0">
            <Link href={creationHref(type)}
              className={cn(CARD, "grid h-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:content-start lg:gap-y-4 lg:p-6")}>
              <Icon aria-hidden strokeWidth={1.55} className="size-9 lg:size-12" />
              <span className="flex min-w-0 flex-col gap-1 lg:col-span-2 lg:row-start-2">
                <span className="text-title break-keep">{CREATION_LABELS[type]}</span>
                <span className="text-sub break-keep text-muted-foreground lg:text-body">{description}</span>
              </span>
              <ChevronRight aria-hidden className={ARROW} />
            </Link>
          </li>
        ))}
      </ul>
      <Suspense fallback={null}><MemberNote /></Suspense>
    </PageFrame>
  );
}

async function ContinueWork() {
  const user = await getCurrentUser();
  if (!user) return null;
  const recent = await latestRestore(user.id);
  return (
    <>
      <HideFooter />
      {recent && (
        <Link href={recent.href} className={cn(CARD, "flex min-h-16 min-w-0 items-center gap-3 px-4 py-2.5")}>
          <FileText aria-hidden className="size-6 shrink-0 text-muted-foreground" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-body font-bold">{recent.name.trim() || "이름 없는 작품"}</span>
            <span className="text-label text-muted-foreground">임시 저장 · {relativeTime(recent.updatedAt)}</span>
          </span>
          <span className="flex shrink-0 items-center gap-0.5 text-sub font-bold text-primary">
            이어서 만들기 <ChevronRight aria-hidden className="size-4" />
          </span>
        </Link>
      )}
    </>
  );
}

async function MemberNote() {
  const user = await getCurrentUser();
  if (!user) return <p className="text-sub text-muted-foreground">로그인하면 내 작품을 이어서 만들 수 있어요.</p>;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4">
      <p className="min-w-0 text-sub text-muted-foreground"><strong className="text-foreground">{user.name}</strong> 이름으로 작품을 등록해요.</p>
      <Link href="/my/characters" className="flex min-h-11 items-center gap-0.5 text-sub font-semibold text-primary hover:underline">
        내 작품 보기 <ChevronRight aria-hidden className="size-4" />
      </Link>
    </div>
  );
}
