"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics/track";
import { FORTUNE_CHARACTERS } from "@/lib/fortune/characters";
import type { FortuneKind, FortuneView, SajuInput } from "@/lib/fortune/shared";
import { carried, carry, dropCarried } from "./carry";
import type { ChatThread } from "./fortune-chat";
import { SajuForm, StarForm, TarotSteps } from "./input-steps";
import { NightDialog } from "./night-dialog";
import { ResultSteps } from "./result-steps";
import { JoinLinks, SaveSaju } from "./save-saju";
import { TopBar } from "./top-bar";

type Result = { view: FortuneView; thread: ChatThread; input?: SajuInput; resume?: "save" | "chat" };
const FORMS = { saju: SajuForm, star: StarForm, tarot: TarotSteps };

function Scene({ kind, onStart }: { kind: FortuneKind; onStart: () => void }) {
  const character = FORTUNE_CHARACTERS[kind];
  return (
    <>
      <Image src={character.image} alt={character.name} width={640} height={960} priority className="mx-auto aspect-[4/5] w-full max-w-sm rounded-2xl border border-border object-cover object-top" />
      <p className="break-keep text-[15px] leading-relaxed text-muted-foreground">{character.scene}</p>
      <div className="rounded-2xl rounded-tl-sm border border-border bg-card p-4">
        <p className="mb-1.5 text-sm font-bold text-primary">{character.name}</p>
        <p className="break-keep font-serif text-[17px] leading-relaxed">{character.first}</p>
      </div>
      <Button type="button" size="lg" className="h-12 rounded-xl text-base" onClick={onStart}>{kind === "tarot" ? "카드 섞기" : "운세 보기"}</Button>
    </>
  );
}

/** 로그인하고 돌아왔으면 보던 결과를 되살린다. 서버가 그린 첫 화면과 어긋나지 않게 화면이 뜬 뒤에 읽는다. */
function useResult(kind: FortuneKind, member: boolean) {
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const kept = carried(kind);
      if (!kept) return;
      setResult({ view: kept.view, thread: kept.thread, input: kept.input, resume: member ? kept.intent : undefined });
      if (member) dropCarried();
    }, 0);
    return () => clearTimeout(timer);
  }, [kind, member]);
  return [result, setResult] as const;
}

/** 장면, 입력, 결과, 이어 묻기를 한 주소에서 잇는다. */
export function FortuneFlow({ kind, member, today, story }: { kind: FortuneKind; member: boolean; today: string; story: string | null }) {
  const router = useRouter();
  const [started, setStarted] = useState(false);
  const [limited, setLimited] = useState(false);
  const [result, setResult] = useResult(kind, member);
  const label = FORTUNE_CHARACTERS[kind].kind;
  const path = `/fortune/${kind}`;
  useEffect(() => { trackEvent("saju_view", { kind }); }, [kind]);
  useEffect(() => { window.scrollTo(0, 0); }, [started, result?.view]);

  if (result) {
    const keep = (intent: "save" | "chat") => carry({ kind, intent, view: result.view, thread: result.thread, input: result.input });
    return (
      <ResultSteps key={result.view.pass} reading={result.view.reading} member={member} thread={result.thread} title={`${label} 풀이`} next={path} story={story} others
        chatFirst={result.resume === "chat"} onThread={(thread) => setResult({ ...result, thread })} onLeave={() => keep("chat")}
        onBack={() => { dropCarried(); setResult(null); setStarted(false); }}>
        {result.input && <SaveSaju input={result.input} member={member} savable={result.view.savable} resume={result.resume === "save"} onLeave={() => keep("save")} />}
      </ResultSteps>
    );
  }
  const Form = FORMS[kind];
  function start() {
    trackEvent("saju_input_start", { kind });
    setStarted(true);
  }
  function show(view: FortuneView, input?: SajuInput) {
    trackEvent("saju_result", { kind, character: FORTUNE_CHARACTERS[kind].name, ...view.reading.stats });
    setResult({ view, input, thread: { pass: view.pass, used: view.turnsUsed, turns: [] } });
  }
  return (
    <>
      <TopBar title={`${label} 운세`} onBack={() => (started ? setStarted(false) : router.push("/fortune"))} />
      {started ? <Form today={today} onReady={show} onLimit={() => setLimited(true)} /> : <Scene kind={kind} onStart={start} />}
      <NightDialog open={limited} onClose={() => setLimited(false)} title={member ? "내일 다시 와 주세요" : "가입하면 더 볼 수 있어요"}
        description={member ? "오늘 볼 수 있는 횟수를 다 썼어요. 내일 다시 와 주세요." : "비회원은 운세마다 하루 한 번 볼 수 있어요. 가입하면 하루 다섯 번까지 볼 수 있어요."}>
        {!member && <JoinLinks next={path} />}
        <Button type="button" variant="ghost" onClick={() => setLimited(false)}>닫기</Button>
      </NightDialog>
    </>
  );
}
