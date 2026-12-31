"use client";

import dynamic from "next/dynamic";
import type { authBrowser } from "@/components/auth/auth-entry";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronsDown, X } from "lucide-react";
import { FaceImg } from "@/components/common/face-img";
import { HideAppHeader } from "@/components/layout/hide-app-header";
import { Button } from "@/components/ui/button";
import { withNext } from "@/components/auth/safe-next";
import { elapsedMs, nowMs, whenVisible } from "@/lib/analytics/visible";
import { trackEvent } from "@/lib/analytics/track";
import { adultCheckPath } from "@/lib/adult-entry";
import { speakerResolver } from "@/lib/cast-format";
import { segmentReply, type ChatSegment } from "@/lib/chat-segments";
import { firstParagraph, storyPieces } from "@/lib/chat-story";
import { takePickedReply } from "@/lib/chat/picked-reply";
import { GUEST_CONTINUE, GUEST_TEXT_MAX, guestName, guestPath, isScene, type GuestView } from "@/lib/guest/scenes";
import type { trialStage } from "@/lib/guest/stage";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import { POINT_NAME, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { guestEntry } from "./guest-entry";
import { GuestRequestError, requestGuest, requestGuestNext, submitGuestTurn, waitGuestTurn, type GuestWait } from "./guest-request";
import { Face, type ResolveSpeaker, type SpeakerInfo } from "./reply-segments";
import { STORY_TEXT, StoryComposer, StoryMine, StoryReplies, StoryReply, StoryScene, StoryWaiting, type StoryChoice, type WaitStep } from "./story";
import { BAR_BUTTON, BESIDE_ART, COLUMNS, COLUMNS_FIRST, LINE_BUTTON, pointAt, QUIET_LINE, QUIET_LINK, REPLIES_FIT, SCROLL, STORY_BAR, StoryCover, StoryOpening, TALK } from "./story-layout";

// 첫 화면에서는 인증 모듈을 내려받지 않는다.
const SocialAuth = dynamic(() => import("@/components/auth/social-auth").then(m => m.SocialAuth));

type Props = {
  kakao: { browser: ReturnType<typeof authBrowser>; authOrigin?: string } | null;
  /** 광고 도입 이름 또는 작품의 시작 설정 ID. 하던 대화가 있으면 그 대화의 장면이다. */
  scene: string;
  stage: ReturnType<typeof trialStage>;
  initial: GuestView | null;
  /** 이 브라우저에 남은 무료 답변 수 */
  left: number;
  /** 답장을 받기 전에 가입하거나 로그인하면 이 장면의 대화방을 여는 주소 */
  start: string;
  signupBonus: boolean;
};

function Answer({ text, main, resolve }: { text: string; main: SpeakerInfo; resolve: ResolveSpeaker }) {
  const segments = useMemo(() => segmentReply(text, { source: "assistant", speakers: [] }) ?? [], [text]);
  return <StoryReply segments={segments} character={main} resolveSpeaker={resolve} faceComponent={Face} />;
}

/** 가입 권유는 남은 횟수가 이만큼일 때 한 번만 끼워 넣는다. 답장하거나 닫으면 사라진다. */
const NUDGE_LEFT = 2;

export function GuestChat({ kakao, scene, stage, initial, left: available, start, signupBonus }: Props) {
  const { id: work, name, cover, main, speaks } = stage;
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState("");
  /**
   * retry는 같은 글을 그대로 다시 보내면 되는 오류에서만 준다. 내용이 막힌 답장은 고쳐야 한다. blank는 고칠 글이 없는 이어가기였는지다.
   * at은 보낸 때다. 응답을 못 받은 답장이 저장돼 있었으면 그때부터 답변을 볼 때까지를 잰다.
   */
  const [error, setError] = useState<{
    message: string; reload?: boolean; blank?: boolean; retry?: { text: string; suggested: boolean; at: number };
  } | null>(null);
  /** 답변을 기다리는 동안 서버가 알려 준 진행 */
  const [step, setStep] = useState<WaitStep | null>(null);
  /** 첫 답장 전에 장면 전체를 펼쳤는지 */
  const [reading, setReading] = useState(false);
  /** 입력창 대신 성인 인증 안내를 보여 주는지. 안내가 붙은 답변을 받은 채 새로고침해도 다시 보여 준다. */
  const [gated, setGated] = useState(Boolean(initial?.turns.at(-1)?.adult));
  const [nudged, setNudged] = useState(false);
  /** turn번째 답변 뒤에 고를 답장. 주소를 열기만 했을 때는 적어 둔 것만 보여 주고, 새로 만드는 것은 이 화면에서 답변을 받은 뒤다. */
  const [after, setAfter] = useState(initial?.next ? { turn: initial.turns.length, items: initial.next } : null);
  /** 답장을 고르고 있는 회차. 없으면 0 */
  const [finding, setFinding] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const choices = useRef<HTMLUListElement>(null);
  const firstLine = useRef<HTMLElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const openingSeen = useRef(false);
  const inputSeen = useRef(false);
  const choicesSeen = useRef(false);
  const nextSeen = useRef(0);
  const frame = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const locked = useRef(false);
  const prompt = useRef<HTMLDivElement>(null);
  const reply = useRef<HTMLDivElement>(null);
  // 빠른 다음 입력이 직전 답변의 가시성 확인보다 먼저 올 수 있어 회차별로 분리한다.
  const submitted = useRef(new Map<number, number>());
  const turns = view?.turns ?? [];
  const count = turns.length;
  const left = view?.left ?? available;
  const ad = isScene(scene) ? guestEntry(scene, view) : null;
  const variant = ad?.variant ?? "work";
  const suggestions: StoryChoice[] = ad ? ad.replySuggestions.map((text, index) => ({ index, text })) : stage.suggestions;
  const short = variant === "short";
  // 입력을 시작하면 고를 답장을 치운다.
  const idle = !sending && !draft;
  const showChoices = !count && idle;
  const picks: StoryChoice[] = after?.turn === count ? after.items.map((text, index) => ({ index, text })) : [];
  const showNext = count > 0 && idle && picks.length > 0;
  const done = left <= 0;
  const nudge = left === NUDGE_LEFT && Boolean(count) && !sending && !nudged && !gated;
  const next = view && (count || ad) ? guestPath(view.id) : start;
  const signup = withNext("/signup", next);
  const login = withNext("/login", next);
  // 나눈 대화가 있으면 저장한 뒤, 없으면 바로 성인 인증 화면을 연다.
  const adultNext = view && (count || ad) ? guestPath(view.id, true) : adultCheckPath(start);
  const bonus = signupBonus && (
    <p className="text-sm text-muted-foreground">
      <strong className="font-bold text-foreground">신규 가입 {SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</strong> · {SIGNUP_BONUS_DAYS}일
    </p>
  );
  const resolve = useMemo<ResolveSpeaker>(() => {
    const speaker = speakerResolver({ mainName: name, userName: guestName(scene), cast: [], images: [] });
    return value => {
      const found = speaker(value);
      return found && !found.player ? stage.faces.find(face => face.name === found.name) ?? found : found;
    };
  }, [name, scene, stage.faces]);

  useLayoutEffect(() => {
    const area = scroll.current;
    if (!area || !(count || sending)) return;
    // 긴 답변도 첫 문장부터 읽을 수 있게 방금 보낸 말을 맨 위에 둔다.
    const turn = sending || error ? null : latest.current;
    area.scrollTop = turn ? area.scrollTop + turn.getBoundingClientRect().top - area.getBoundingClientRect().top - 12 : area.scrollHeight;
  }, [count, sending, error]);

  // 기다리는 자리 표시가 자라는 동안 아래 끝을 따라간다. 위로 올려 읽고 있으면 그대로 둔다.
  useLayoutEffect(() => {
    const area = scroll.current;
    if (area && step && area.scrollHeight - area.scrollTop - area.clientHeight < 96) area.scrollTop = area.scrollHeight;
  }, [step]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function resize() {
      const box = frame.current;
      if (!box || !viewport || viewport.scale !== 1) return;
      box.style.height = viewport.height + "px";
      box.style.top = viewport.offsetTop + "px";
      if (scroll.current && document.activeElement === input.current) scroll.current.scrollTop = scroll.current.scrollHeight;
    }
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, []);

  useEffect(() => {
    if (done) return whenVisible(prompt.current, () => trackEvent("guest_prompt_visible"));
    if (count === 0 && !inputSeen.current) return whenVisible(input.current, () => {
      inputSeen.current = true;
      trackEvent("guest_input_visible", { variant, ms: elapsedMs(0) });
    });
  }, [count, done, variant]);

  // 입력창은 보여도 스크롤 영역 안의 광고 대사는 가려질 수 있다. 작품의 첫 장면은 한 화면보다 길 수 있어 보이기 시작한 때를 기록한다.
  useEffect(() => {
    if (count || sending || openingSeen.current) return;
    return whenVisible(firstLine.current, () => {
      openingSeen.current = true;
      trackEvent("guest_opening_visible", { variant, ms: elapsedMs(0) });
    }, variant === "work" ? 0 : 0.99);
  }, [count, sending, variant]);

  // 입력하다 지우거나 전송에 실패해 선택지가 다시 나타나도 첫 노출만 기록한다.
  useEffect(() => {
    if (!showChoices || choicesSeen.current) return;
    return whenVisible(choices.current, () => {
      choicesSeen.current = true;
      trackEvent("guest_choices_visible", { variant, ms: elapsedMs(0) });
    });
  }, [showChoices, variant]);

  useEffect(() => {
    if (!showNext || nextSeen.current >= count) return;
    return whenVisible(choices.current, () => {
      nextSeen.current = count;
      trackEvent("guest_next_visible", { turn: count, n: picks.length });
    });
  }, [showNext, count, picks.length]);

  useEffect(() => {
    const sent = submitted.current.get(count);
    if (sent === undefined) return;
    return whenVisible(reply.current, () => {
      if (!submitted.current.delete(count)) return;
      trackEvent("guest_reply_visible", { turn: count, ms: elapsedMs(sent) });
    });
  }, [count]);

  /** 방금 받은 답변 뒤에 고를 답장을 준비한다. 무료 횟수를 쓰지 않고, 만들지 못하면 입력창과 이어가기만 남는다. */
  async function findNext(session: GuestView) {
    const turn = session.turns.length;
    if (session.next) return setAfter({ turn, items: session.next });
    if (!turn || !session.left || session.turns.at(-1)?.adult) return;
    setFinding(turn);
    const items = await requestGuestNext(session);
    setFinding(now => now === turn ? 0 : now);
    setAfter(now => now && now.turn > turn ? now : { turn, items });
  }

  /** 받은 답변을 화면에 올린다. 고를 답장을 준비하고, 가입 권유와 성인 인증 안내를 맞춘다. */
  function arrived(updated: GuestView) {
    setView(updated);
    void findNext(updated);
    if (updated.turns.length === 1) trackEvent("guest_first_reply");
    if (updated.left === 0) trackEvent("guest_signup_prompt");
    if (updated.turns.at(-1)?.adult) {
      trackEvent("guest_adult_gate", { turn: updated.turns.length });
      setGated(true);
    }
  }
  /** 다른 화면에서 이어진 대화를 불러왔다. 방금 쓴 답장은 보내지 않은 것이다. */
  function moved(updated: GuestView) {
    setView(updated);
    void findNext(updated);
    setError({ message: "다른 화면에서 받은 답변을 불러왔어요. 작성한 답장을 확인해 주세요." });
  }
  const onStep = (next: GuestWait) => setStep(now => ({ stage: next.stage, chars: "chars" in next ? next.chars : now?.chars ?? 0 }));

  /** @param retry 오류 뒤 '다시 보내기'로 같은 말을 다시 보낸 것인지 */
  async function send(value: string, suggested = false, retry = false) {
    const text = value.trim();
    if (!text || locked.current || sending || done) return;
    locked.current = true;
    // 말없이 이어간 턴은 입력창에 되돌려 놓지 않는다. 다시 보내기로만 다시 보낸다.
    const goOn = text === GUEST_CONTINUE;
    const restore = () => { if (!goOn) setDraft(text); };
    const at = nowMs();
    submitted.current.set(count + 1, at);
    if (!count) trackEvent("guest_first_send", { suggested, ...(retry && { retry }) });
    else trackEvent("guest_next_send", { turn: count + 1, way: goOn ? "continue" : suggested ? "pick" : "typed", ...(retry && { retry }) });
    setSending(text);
    setDraft("");
    setError(null);
    try {
      const session = view ?? await requestGuest({ work, scene });
      // 다른 탭에서 먼저 시작한 대화가 다른 장면이면 그 장면으로 화면을 다시 만든다.
      if (session.turns.length && session.scene !== scene && !(ad && isScene(session.scene))) return location.reload();
      setView(session);
      if (session.turns.length !== count) {
        submitted.current.delete(count + 1);
        restore();
        if (session.next) setAfter({ turn: session.turns.length, items: session.next });
        return;
      }
      const { view: updated, outcome, waited } = await submitGuestTurn(
        session, count ? session.scene : scene, text, window.__dripAnalytics?.visit?.(), onStep,
      );
      if (outcome === "changed") {
        submitted.current.delete(count + 1);
        restore();
        return moved(updated);
      }
      // 응답은 못 받았지만 저장돼 있던 답변이다. 다시 보내지 않고 찾았다.
      if (outcome === "recovered") trackEvent("guest_reply_recovered", { turn: count + 1, way: waited ? "wait" : "refresh" });
      arrived(updated);
    } catch (e) {
      submitted.current.delete(count + 1);
      restore();
      const failure = e instanceof GuestRequestError ? e : null;
      if (failure?.adult) {
        trackEvent("guest_adult_gate", { turn: count + 1 });
        return setGated(true);
      }
      const status = failure?.status ?? 0;
      const code = failure?.code;
      // 본문과 오류 문구는 남기지 않는다. code는 서버가 알려 준 갈래다 (lib/guest/stream.ts).
      trackEvent("guest_submit_error", { turn: count + 1, status, ...(code && { code }) });
      // 연결이 끊겼거나 서버가 잠시 답하지 못한 경우에만 같은 말을 다시 보낸다. 응답을 못 받은 답장이 이미 저장됐는지는 submitGuestTurn이 먼저 확인한다.
      const again = status === 0 || status === 429 || status >= 500;
      setError({
        message: failure?.message || (status === 0 ? (goOn ? "연결이 끊겼어요." : "연결이 끊겼어요. 작성한 답장은 남아 있어요.")
          : again ? "답변을 받지 못했어요. 다시 보내 주세요." : "보내지 못했어요. 새로고침해 주세요."),
        // 내용이 막힌 답장(400·413·422)은 고쳐서 보낸다. 그 밖에 이 화면에서 풀 수 없는 상태는 새로 고친다.
        reload: !again && ![400, 413, 422].includes(status),
        retry: again ? { text, suggested, at } : undefined,
        blank: goOn,
      });
    } finally {
      locked.current = false;
      setSending("");
      setStep(null);
    }
  }

  // 응답을 못 받은 채 화면을 떠났다 돌아오면, 그사이 서버가 저장한 답변을 다시 보내지 않고 불러온다. 서버가 아직 쓰는 중이면 기다린다.
  const recover = useEffectEvent(async () => {
    const failed = error;
    if (!failed?.retry || !view || locked.current || document.visibilityState !== "visible") return;
    const { text, at } = failed.retry;
    locked.current = true;
    try {
      const found = await waitGuestTurn(view, count ? view.scene : scene, text, () => {
        setError(null);
        setSending(text);
        setStep({ stage: "wait", chars: 0 });
      });
      if (!found) return setError(now => now ?? failed);
      setError(null);
      // 되돌려 놓았던 답장은 이미 보낸 것이다.
      setDraft(now => now.trim() === text ? "" : now);
      if (found.outcome === "changed") return moved(found.view);
      submitted.current.set(count + 1, at);
      trackEvent("guest_reply_recovered", { turn: count + 1, way: "return" });
      arrived(found.view);
    } finally {
      locked.current = false;
      setSending("");
      setStep(null);
    }
  });
  const stuck = Boolean(error?.retry);
  useEffect(() => {
    if (!stuck) return;
    const back = () => void recover();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
    };
  }, [stuck]);

  // 작품 상세에서 방금 고른 답장이면 바로 보낸다. 적어 둔 값은 읽는 즉시 지워져 새로 고침이나 뒤로 가기로 다시 전송되지 않는다.
  const sendPicked = useEffectEvent(() => {
    const reply = takePickedReply(work, scene);
    if (!reply || ad || count || done) return;
    const picked = stage.suggestions.find(item => item.index === reply.index);
    if (picked) void send(picked.text, true);
  });
  useEffect(() => { queueMicrotask(() => sendPicked()); }, []);

  const openingSpeaker: ResolveSpeaker = value => stage.opening?.faces.find(face => face.name === value) ?? null;
  const opening = stage.opening;
  // 광고의 마지막 대사는 표시 없는 글이라 통째로 대사 하나다. 글자를 더하거나 빼지 않는다.
  const firstMessage: ChatSegment[] = ad ? [{ type: "dialogue", quoted: false, open: false, children: [{ type: "text", text: ad.firstMessage }] }] : [];
  const situation = opening ? firstParagraph(opening.situation).text : "";
  const more = Boolean(opening && (opening.situation.length || storyPieces(opening.opening).length > 1));
  const first = !count && !sending && !reading && (short || Boolean(opening));
  return (
    <div className="fixed inset-0 z-40 bg-background lg:left-[var(--sidebar-width)]" data-track-mask>
      <HideAppHeader desktop />
      <section ref={frame} aria-label={name + " 무료 대화"} className="fixed inset-x-0 top-0 flex h-dvh flex-col bg-background [container-type:size] lg:left-[var(--sidebar-width)]">
        <header className={STORY_BAR}>
          <a href={"/character/" + work + (ad ? "" : "?scene=" + encodeURIComponent(scene))} aria-label="작품 상세 보기" className={cn(BAR_BUTTON, "-mr-1")}><ChevronLeft aria-hidden /></a>
          <FaceImg src={main.imageUrl} face={main.imageFace} name={name} className="size-[2.125rem]" />
          <h1 className="min-w-0 flex-1 truncate pr-3 text-base font-bold">{name}</h1>
        </header>
        <div ref={scroll} className={cn("min-h-0 flex-1", SCROLL)}>
          <div className={cn(first ? COLUMNS_FIRST : COLUMNS, "lg:flex lg:gap-[var(--catalog-gutter)]")}>
            <StoryCover src={cover} />
            {first ? (
              <div className="h-full min-w-0 lg:h-auto lg:max-w-chat lg:flex-1">
                <StoryOpening art={stage.art} scene={ad ? ad.situation : situation} short={short} onPoint={() => pointAt(choices.current, input.current)}
                  // 광고 장면은 광고 글이 전부라 상황 글이 있을 때만 펼친다. 작품 장면은 첫 대사가 잘려도 펼칠 수 있다.
                  onRead={(ad ? more : opening) ? () => setReading(true) : undefined} more={ad ? Boolean(ad.situation) : more}
                  line={<div ref={el => { firstLine.current = el; }}>
                    {ad ? <StoryReply source="opening" segments={firstMessage} character={main} />
                      : opening && <StoryReply brief="tight" source="opening" segments={opening.opening} character={opening.first} resolveSpeaker={openingSpeaker} />}
                  </div>} />
              </div>
            ) : (
              <div className={TALK}>
                {ad ? <>
                  <p className={cn(STORY_TEXT, "break-keep text-muted-foreground")}>{ad.situation}</p>
                  <div ref={el => { firstLine.current = el; }}><StoryReply source="opening" segments={firstMessage} character={main} faceComponent={Face} /></div>
                </> : opening && (
                  <div ref={el => { firstLine.current = el; }} className="flex flex-col gap-3.5">
                    {(opening.title || opening.meta) && (
                      <div className="text-center">
                        {opening.title && <h2 className="text-body font-bold">{opening.title}</h2>}
                        {opening.meta && <p className="text-sub text-subtle">{opening.meta}</p>}
                      </div>
                    )}
                    {reading && !count && !sending
                      ? <StoryReply source="situation" segments={opening.situation} character={opening.first} resolveSpeaker={openingSpeaker} />
                      : <StoryScene lines={6} label="장면 더 읽기" segments={opening.situation} character={opening.first} resolveSpeaker={openingSpeaker} />}
                    <StoryReply source="opening" segments={opening.opening} character={opening.first} resolveSpeaker={openingSpeaker} faceComponent={Face} />
                  </div>
                )}
                <div role="log" aria-label="대화 내용" className="flex flex-col gap-5 empty:hidden">
                  {turns.map((turn, i) => (
                    <div key={i} ref={i === count - 1 ? latest : undefined} className="flex flex-col gap-5">
                      {/* 광고의 첫 답장은 광고에 적힌 글 그대로 보여 준다. */}
                      {turn.text !== GUEST_CONTINUE && <StoryMine text={turn.text} plain={Boolean(ad) && !i} />}
                      <div ref={i === count - 1 ? reply : undefined}><Answer text={turn.answer} main={main} resolve={resolve} /></div>
                    </div>
                  ))}
                  {sending && <>
                    {sending !== GUEST_CONTINUE && <StoryMine text={sending} plain={Boolean(ad) && !count} />}
                    <StoryWaiting character={main} step={step} busy={(speaks ? withJosa(name, "이") + " " : "") + "답장을 쓰고 있어요"} />
                  </>}
                </div>
                {nudge && (
                  <aside aria-label="대화 저장 안내" className="flex items-center gap-1">
                    <Button asChild size="cta" variant="outline" className="min-w-0 flex-1 whitespace-normal">
                      <a href={signup} onClick={() => trackEvent("guest_early_entry", { place: "nudge" })}>
                        이 대화 저장하기{signupBonus && <span className="text-sub text-muted-foreground">+{SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</span>}
                      </a>
                    </Button>
                    <button type="button" aria-label="저장 안내 닫기" onClick={() => setNudged(true)}
                      className="grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted"><X aria-hidden className="size-4" /></button>
                  </aside>
                )}
              </div>
            )}
          </div>
        </div>
        <div className={cn("max-h-[calc(100%-5rem)] shrink-0 border-t pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]", SCROLL)}>
          <div className={COLUMNS}>
            <div className={cn("px-[var(--catalog-gutter)] lg:px-0", BESIDE_ART)}>
              {gated ? (
                <div ref={prompt} role="alert" className="mx-auto flex max-w-md flex-col items-center py-2 text-center break-keep [@container(height<26rem)]:py-0">
                  <h2 className="flex items-center justify-center gap-2 text-lg font-bold [@container(height<26rem)]:text-base">
                    <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-red-600 bg-white text-xs font-black text-black">19</span>
                    여기부터는 성인 인증이 필요해요
                  </h2>
                  {bonus && <div className="mt-1.5 [@container(height<26rem)]:hidden">{bonus}</div>}
                  <Button asChild size="cta" className="mt-3 w-full [@container(height<26rem)]:mt-2">
                    <a href={withNext("/signup", adultNext)} onClick={() => trackEvent("guest_early_entry", { place: "adult", target: "signup" })}>
                      가입하고 성인 인증하기<ArrowRight aria-hidden />
                    </a>
                  </Button>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-x-5 text-sm">
                    {!done && <button type="button" onClick={() => { setGated(false); requestAnimationFrame(() => input.current?.focus()); }}
                      className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">다른 말로 이어가기</button>}
                    <a href={withNext("/login", adultNext)} onClick={() => trackEvent("guest_early_entry", { place: "adult", target: "login" })}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center text-muted-foreground underline underline-offset-4">로그인</a>
                  </div>
                </div>
              ) : done ? (
                <div ref={prompt} className="mx-auto flex max-w-md flex-col items-center py-2 text-center break-keep [@container(height<26rem)]:py-0">
                  <FaceImg src={main.imageUrl} face={main.imageFace} name={name} className="size-14 [@container(height<34rem)]:hidden" />
                  <h2 className="mt-2.5 text-lg font-bold [@container(height<26rem)]:text-base [@container(height<34rem)]:mt-0" aria-live="polite">
                    {count ? "가입하면 이 대화가 그대로 이어져요" : "무료 대화를 모두 썼어요"}
                  </h2>
                  {bonus && <div className="mt-1">{bonus}</div>}
                  {kakao && (
                    <div className="mt-3.5 w-full">
                      <SocialAuth mode="guest" next={next} providers={{ kakao: true, google: false, apple: false }}
                        browser={kakao.browser} authOrigin={kakao.authOrigin} />
                    </div>
                  )}
                  {!kakao && (
                    <Button asChild size="cta" className="mt-3.5 w-full [@container(height<26rem)]:mt-2">
                      <a href={signup} onClick={() => trackEvent("guest_auth_entry", { target: "signup" })}>{count ? "가입하고 이어가기" : "가입하고 시작하기"}</a>
                    </Button>
                  )}
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 text-sm text-muted-foreground">
                    {kakao && <a href={signup} onClick={() => trackEvent("guest_auth_entry", { target: "signup" })}
                      className="inline-flex min-h-11 items-center px-2 underline underline-offset-4">다른 방법으로 가입</a>}
                    <a href={login} onClick={() => trackEvent("guest_auth_entry", { target: "login" })}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 underline underline-offset-4">로그인</a>
                  </div>
                </div>
              ) : (
                <>
                  {error && (
                    <div role="alert" className="mb-1 flex flex-wrap items-center justify-between gap-x-3 text-sm">
                      <p className="min-w-0 flex-1 basis-48 text-destructive">{error.message}</p>
                      {error.reload ? <Button variant="outline" size="lg" onClick={() => location.reload()}>새로고침</Button>
                        // 입력창의 글을 고쳤으면 고친 글을 보낸다. 고치면 오류 안내와 함께 이 버튼도 사라진다.
                        : error.retry ? <Button variant="outline" size="lg" onClick={() => void send(error.retry!.text, error.retry!.suggested, true)}>다시 보내기</Button>
                          : <Button variant="outline" size="lg" onClick={() => { setError(null); input.current?.focus(); }}>{error.blank ? "답장 쓰기" : "답장 수정"}</Button>}
                    </div>
                  )}
                  <div className={cn(QUIET_LINE, count > 0 && "min-h-8")}>
                    {count ? (
                      <div className="flex min-w-0 items-center gap-3.5">
                        <button type="button" aria-label="이야기 이어가기" disabled={Boolean(sending)} onClick={() => void send(GUEST_CONTINUE)} className={LINE_BUTTON}>
                          <ChevronsDown aria-hidden className="size-3.5 max-[379px]:hidden" />이어가기
                        </button>
                        {/* 저장 권유 버튼이 떠 있으면 같은 링크를 겹쳐 보여 주지 않는다. */}
                        {!nudge && <a className={QUIET_LINK} href={signup} onClick={() => trackEvent("guest_early_entry")}>가입하고 저장하기</a>}
                      </div>
                    ) : showChoices && suggestions.length ? <p>답장을 고르면 바로 전송돼요</p>
                      : error ? <a className={QUIET_LINK} href={signup} onClick={() => trackEvent("guest_early_entry")}>가입하고 저장하기</a> : null}
                    <p className="ml-auto shrink-0" aria-live="polite">{count ? `무료 ${left}회 남음` : `가입 없이 무료 ${left}회`}</p>
                  </div>
                  {count > 0 && idle && finding === count ? (
                    <div className={cn("flex flex-col gap-1.5", REPLIES_FIT)}>
                      <p role="status" className="sr-only">답장을 고르고 있어요</p>
                      {[0, 1, 2].map(i => <div key={i} aria-hidden className="h-11 animate-pulse rounded-[14px] bg-muted" />)}
                    </div>
                  ) : (showNext || (showChoices && !!suggestions.length)) && (
                    <StoryReplies ref={choices} items={count ? picks : suggestions} short={short} onPick={({ text }) => void send(text, true)}
                      className={REPLIES_FIT} />
                  )}
                  <StoryComposer value={draft} onChange={value => { setDraft(value); setError(null); }} onSend={() => void send(draft)} sending={Boolean(sending)}
                    inputRef={input} maxLength={GUEST_TEXT_MAX} placeholder={speaks ? name + "에게 답장하기" : "답장 쓰기"} />
                  {!count && (
                    <p className="flex flex-wrap items-center justify-center gap-x-1.5 pt-1 text-label text-subtle">
                      만 14세 이상 · <a className={QUIET_LINK} href="/policy/privacy" target="_blank" rel="noreferrer">개인정보 안내</a>
                      {!ad && <> · <a className={QUIET_LINK} href={login} onClick={() => trackEvent("guest_early_entry", { place: "start", target: "login" })}>이미 회원이면 로그인</a></>}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
