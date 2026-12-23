"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics/track";
import { FORTUNE_CHARACTERS } from "@/lib/fortune/characters";
import { FORTUNE_KINDS, FORTUNE_NOTE, type Reading } from "@/lib/fortune/shared";
import { FortuneChat, type ChatThread } from "./fortune-chat";
import { ReadingHelp, ReadingView } from "./reading-view";
import { ShareCard } from "./share-card";
import { TopBar } from "./top-bar";

type Props = {
  reading: Reading; member: boolean; thread: ChatThread; onThread: (thread: ChatThread) => void;
  title: string; onBack: () => void; onLeave: () => void; next: string;
  /** 처음부터 대화 화면을 연다. 가입하고 이어 묻는 때 */
  chatFirst?: boolean;
  /** 운세를 새로 볼 수 있을 때만 다른 운세로 가는 길을 보인다 */
  others: boolean;
  story: string | null;
  /** 저장 버튼 자리 */
  children?: ReactNode;
};

/** 결과와 이어 묻기. 새로 본 운세와 저장한 내 사주가 함께 쓴다. */
export function ResultSteps({ reading, member, thread, onThread, title, onBack, onLeave, next, chatFirst = false, others, story, children }: Props) {
  const [chatting, setChatting] = useState(chatFirst);
  const { name } = FORTUNE_CHARACTERS[reading.kind];
  useEffect(() => { window.scrollTo(0, 0); }, [chatting]);
  if (chatting)
    return (
      <>
        <TopBar title={`${name}에게 묻기`} onBack={() => setChatting(false)} />
        <FortuneChat kind={reading.kind} member={member} thread={thread} onChange={onThread} onLeave={onLeave} next={next} />
        <p className="text-center text-xs text-muted-foreground">{FORTUNE_NOTE}</p>
      </>
    );
  return (
    <>
      <TopBar title={title} onBack={onBack} />
      <ReadingView reading={reading} />
      <div className="flex flex-col gap-3">
        <Button type="button" size="lg" className="h-12 rounded-xl text-base" onClick={() => setChatting(true)}>{name}에게 더 물어보기</Button>
        <ShareCard reading={reading} />
        {children}
      </div>
      {others && (
        <nav aria-label="다른 운세" className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          {FORTUNE_KINDS.filter((kind) => kind !== reading.kind).map((kind) => (
            <Link key={kind} href={`/fortune/${kind}`} className="flex min-h-11 items-center text-sm text-primary underline underline-offset-4">
              {FORTUNE_CHARACTERS[kind].kind}로도 볼까요?
            </Link>
          ))}
        </nav>
      )}
      {story && (
        <Button asChild variant="ghost" className="h-11"><Link href={story} onClick={() => trackEvent("saju_to_story", { kind: reading.kind })}>{name}의 이야기 보러 가기</Link></Button>
      )}
      <ReadingHelp help={reading.help} />
      <p className="text-center text-xs text-muted-foreground">{FORTUNE_NOTE}</p>
    </>
  );
}
