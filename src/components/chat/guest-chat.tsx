"use client";

import dynamic from "next/dynamic";
import type { authBrowser } from "@/components/auth/auth-entry";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ArrowUp, ChevronLeft, Crown, Loader2, Send, X } from "lucide-react";
import { PosterImage } from "@/components/character/poster-image";
import { AvatarImg } from "@/components/common/avatar-img";
import { HideAppHeader } from "@/components/layout/hide-app-header";
import { withNext } from "@/components/auth/safe-next";
import { elapsedMs, nowMs, whenVisible } from "@/lib/analytics/visible";
import { trackEvent } from "@/lib/analytics/track";
import { adultCheckPath } from "@/lib/adult-entry";
import { speakerResolver } from "@/lib/cast-format";
import { segmentReply } from "@/lib/chat-segments";
import { GUEST_TEXT_MAX, guestName, guestPath, isScene, type GuestView } from "@/lib/guest/scenes";
import type { trialStage } from "@/lib/guest/stage";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import { POINT_NAME, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { guestEntry } from "./guest-entry";
import { GuestRequestError, requestGuest, submitGuestTurn } from "./guest-request";
import { MessageBody } from "./message-body";
import { ReplySegments, type ResolveSpeaker, type SpeakerInfo } from "./reply-segments";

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
  return <ReplySegments segments={segments} character={main} resolveSpeaker={resolve} textClassName="leading-7" />;
}

/** 가입 권유는 남은 횟수가 이만큼일 때 한 번만 끼워 넣는다. 답장하거나 닫으면 사라진다. */
const NUDGE_LEFT = 2;

function ReplyProgress({ speaker }: { speaker: string }) {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaiting(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" />
      {waiting ? "답장이 조금 늦어지고 있어요. 다시 보내지 않아도 돼요." : speaker + "답장을 쓰고 있어요"}
    </p>
  );
}

export function GuestChat({ kakao, scene, stage, initial, left: available, start, signupBonus }: Props) {
  const { id: work, name, cover, creator, main, speaks } = stage;
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState("");
  const [error, setError] = useState<{ message: string; reload: boolean } | null>(null);
  /** 입력창 대신 성인 인증 안내를 보여 주는지. 안내가 붙은 답변을 받은 채 새로고침해도 다시 보여 준다. */
  const [gated, setGated] = useState(Boolean(initial?.turns.at(-1)?.adult));
  const [nudged, setNudged] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const firstLine = useRef<HTMLElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const openingSeen = useRef(false);
  const inputSeen = useRef(false);
  const choicesSeen = useRef(false);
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
  const suggestions = ad?.replySuggestions ?? stage.suggestions;
  const short = variant === "short";
  const showChoices = !count && !sending && !draft;
  const done = left <= 0;
  const nudge = left === NUDGE_LEFT && Boolean(count) && !sending && !nudged && !gated;
  const next = view && (count || ad) ? guestPath(view.id) : start;
  const signup = withNext("/signup", next);
  const login = withNext("/login", next);
  // 나눈 대화가 있으면 저장한 뒤, 없으면 바로 성인 인증 화면을 연다.
  const adultNext = view && (count || ad) ? guestPath(view.id, true) : adultCheckPath(start);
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
    const sent = submitted.current.get(count);
    if (sent === undefined) return;
    return whenVisible(reply.current, () => {
      if (!submitted.current.delete(count)) return;
      trackEvent("guest_reply_visible", { turn: count, ms: elapsedMs(sent) });
    });
  }, [count]);

  async function send(value: string, suggested = false) {
    const text = value.trim();
    if (!text || locked.current || sending || done) return;
    locked.current = true;
    submitted.current.set(count + 1, nowMs());
    if (!count) trackEvent("guest_first_send", { suggested });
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
        setDraft(text);
        return;
      }
      const { view: updated, outcome } = await submitGuestTurn(
        session, count ? session.scene : scene, text, window.__dripAnalytics?.visit?.(),
      );
      setView(updated);
      if (outcome === "changed") {
        submitted.current.delete(count + 1);
        setDraft(text);
        setError({ message: "다른 화면에서 받은 답변을 불러왔어요. 작성한 답장을 확인해 주세요.", reload: false });
        return;
      }
      if (updated.turns.length === 1) trackEvent("guest_first_reply");
      if (updated.left === 0) trackEvent("guest_signup_prompt");
      if (updated.turns.at(-1)?.adult) {
        trackEvent("guest_adult_gate", { turn: updated.turns.length });
        setGated(true);
      }
    } catch (e) {
      submitted.current.delete(count + 1);
      setDraft(text);
      if (e instanceof GuestRequestError && e.adult) {
        trackEvent("guest_adult_gate", { turn: count + 1 });
        return setGated(true);
      }
      const status = e instanceof GuestRequestError ? e.status : 0;
      trackEvent("guest_submit_error", { turn: count + 1, status });
      const message = e instanceof GuestRequestError && e.message ? e.message : "연결이 끊겼어요. 작성한 답장은 남아 있어요.";
      setError({ message, reload: status === 403 || status === 409 });
    } finally {
      locked.current = false;
      setSending("");
    }
  }

  const openingSpeaker: ResolveSpeaker = value => stage.opening?.faces.find(face => face.name === value) ?? null;
  // 광고 화면이 아니면 대화방처럼 *지문*을 기울여 보여 준다.
  const mine = (text: string, className?: string) => ad ? text : <MessageBody text={text} className={cn("text-inherit [&_span]:text-inherit", className)} />;
  const bubble = "ml-auto w-fit max-w-[86%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-primary px-4 py-3 text-primary-foreground";
  const replies = showChoices && !!suggestions.length && (
    <div ref={choices} className={cn("gap-2", !ad ? "flex flex-wrap justify-end pt-1" : short ? "mb-3 grid grid-cols-2 [@container(height<26rem)]:mb-1" : "mb-3 flex flex-wrap")}>
      {suggestions.map((line, index) => <button key={line} type="button" disabled={Boolean(sending)} onClick={() => void send(line, true)}
        className={cn("rounded-xl border border-primary/30 bg-primary/5 py-2 text-sm text-primary hover:bg-primary/10 aria-disabled:opacity-60",
          short ? "flex min-h-11 items-center justify-center gap-1 break-keep px-2 font-semibold disabled:opacity-50" : "px-3 text-left",
          !ad && "min-h-11 max-w-[86%]",
          short && index === 0 && "border-transparent bg-primary text-primary-foreground hover:bg-primary/90")}>
        {mine(line, "text-sm")}{short && <Send aria-hidden className="size-3.5 shrink-0" />}
      </button>)}
    </div>
  );
  return (
    <div className="fixed inset-0 z-40 bg-muted/50 backdrop-blur-xl" data-track-mask>
      <HideAppHeader desktop />
      <section ref={frame} aria-label={name + " 무료 대화"} className="fixed inset-x-0 top-0 mx-auto flex h-dvh max-w-2xl flex-col bg-background [container-type:size] sm:border-x">
        <header className="flex shrink-0 items-center gap-2 border-b px-3 pt-[env(safe-area-inset-top)]">
          <a href={"/character/" + work + (ad ? "" : "?scene=" + encodeURIComponent(scene))} aria-label="작품 상세 보기" className="grid size-11 place-items-center"><ChevronLeft /></a>
          <div className="flex-1 py-3 [@container(height<26rem)]:py-0">
            <h1 className="font-bold">{name}</h1>
            <p className="text-xs text-muted-foreground [@container(height<26rem)]:hidden">제작자 {creator}</p>
          </div>
          <span className="mr-2 text-sm font-medium text-primary" aria-live="polite">
            {short && !done ? "가입 없이 AI 대화 " + left + "회" : done ? "무료 대화 완료" : "무료 답변 " + left + "회 남음"}
          </span>
        </header>
        {/* 광고 첫 화면에서는 남은 높이에 따라 표지, 지문 순으로 접어 마지막 대사를 먼저 보여 준다. */}
        <div ref={scroll} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", short && "[container-type:size]")}>
          <div className={cn("mx-auto max-w-xl text-[15px] leading-relaxed break-words",
            short ? "flex h-full max-h-[38rem] flex-col gap-3 p-4 [@container(height<10rem)]:gap-1 [@container(height<10rem)]:p-2 [@container(height<7rem)]:justify-center-safe" : "space-y-5 px-5 py-5")}>
            <div className={cn("relative mx-auto w-full overflow-hidden rounded-2xl bg-muted",
              short ? "min-h-0 flex-1 [@container(height<16rem)]:hidden [&_img]:object-[50%_15%]"
                : ad ? "aspect-[4/3] max-h-[32dvh] [&_img]:object-[50%_28%]"
                // 상세 화면에서 이미 본 표지다. 얼굴만 남겨 첫 장면이 바로 보이게 하고, 표지에 박은 제목이 잘려 보이지 않게 한다.
                : "aspect-[2/1] max-h-[24dvh] [&_img]:object-[50%_12%]")}>
              <PosterImage src={cover} priority />
            </div>
            {ad ? <>
            <p className={short ? "shrink-0 break-keep font-semibold [@container(height<7rem)]:hidden [@container(height<10rem)]:text-sm" : "break-keep font-serif leading-7 text-muted-foreground"}>{ad.situation}</p>
            <div className="flex shrink-0 items-start gap-2.5">
              <AvatarImg className="size-9 object-top" src={cover} name={name} />
              <p ref={el => { firstLine.current = el; }} className={cn("whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-muted px-4 py-3 font-medium",
                short && "[@container(height<10rem)]:px-3 [@container(height<10rem)]:py-1 [@container(height<10rem)]:leading-5")}>{ad.firstMessage}</p>
            </div>
            </> : stage.opening && (
              <div ref={el => { firstLine.current = el; }} className="flex flex-col gap-4">
                {stage.opening.meta && <p className="text-xs text-muted-foreground">{stage.opening.meta}</p>}
                <ReplySegments source="situation" segments={stage.opening.situation} character={stage.opening.first} resolveSpeaker={openingSpeaker} textClassName="leading-7" />
                <ReplySegments source="opening" segments={stage.opening.opening} character={stage.opening.first} resolveSpeaker={openingSpeaker} textClassName="leading-7" />
              </div>
            )}
            <div role="log" aria-label="대화 내용" className={cn("space-y-5", short && "empty:hidden")}>
              {turns.map((turn, i) => (
                <div key={i} ref={i === count - 1 ? latest : undefined} className="space-y-5">
                  <div className={bubble}>{mine(turn.text)}</div>
                  <div ref={i === count - 1 ? reply : undefined}><Answer text={turn.answer} main={main} resolve={resolve} /></div>
                </div>
              ))}
              {sending && <>
                <div className={bubble}>{mine(sending)}</div>
                <ReplyProgress speaker={speaks ? withJosa(name, "이") + " " : ""} />
              </>}
            </div>
            {/* 작품의 첫 장면은 길다. 대화방처럼 장면을 읽은 자리에서 첫 답장을 고르게 한다. */}
            {!ad && replies}
            {nudge && (
              <aside aria-label="대화 저장 안내" className="relative break-keep rounded-2xl border border-primary/20 bg-primary/5 py-3.5 pr-12 pl-4 text-sm leading-relaxed">
                <p className="font-semibold">지금까지 나눈 대화를 저장해 둘까요?</p>
                <p className="mt-0.5 text-muted-foreground">
                  가입하면 여기서 바로 이어져요.{signupBonus && ` ${SIGNUP_BONUS.toLocaleString("ko-KR")}${POINT_NAME}도 드려요.`}
                </p>
                <a href={signup} onClick={() => trackEvent("guest_early_entry", { place: "nudge" })}
                  className="mt-1 inline-flex min-h-10 items-center gap-1 font-semibold text-primary underline underline-offset-4">가입하고 저장하기</a>
                <button type="button" aria-label="저장 안내 닫기" onClick={() => setNudged(true)}
                  className="absolute top-1 right-1 grid size-11 place-items-center text-muted-foreground"><X className="size-4" /></button>
              </aside>
            )}
          </div>
        </div>
        <div className={cn("shrink-0 border-t px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]",
          "max-h-[calc(100%-5rem)] overflow-y-auto overscroll-contain",
          short && "[@container(height<26rem)]:pt-2", done && "border-primary/15 bg-linear-to-b from-primary/5 to-background")}>
          {gated ? (
            <div ref={prompt} role="alert" className="mx-auto max-w-md text-center break-keep">
              <h2 className="flex items-center justify-center gap-2 text-lg font-bold tracking-tight [@container(height<26rem)]:text-base">
                <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-red-600 bg-white text-xs font-black text-black">19</span>
                여기부터는 성인 인증이 필요해요
              </h2>
              <p className="mt-1 text-balance text-sm text-muted-foreground">
                가입하고 휴대폰으로 만 19세 이상인지 확인하면 성인 작품을 볼 수 있어요.{Boolean(count) && " 지금까지 나눈 대화도 저장돼요."}
              </p>
              {signupBonus && (
                <p className="mt-2 text-sm [@container(height<26rem)]:hidden">
                  <strong className="text-primary">신규 가입 시 {SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</strong>
                  <span className="text-xs text-muted-foreground"> · {SIGNUP_BONUS_DAYS}일간 사용</span>
                </p>
              )}
              <a href={withNext("/signup", adultNext)} onClick={() => trackEvent("guest_early_entry", { place: "adult", target: "signup" })}
                className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary font-semibold text-primary-foreground hover:bg-primary/90 [@container(height<26rem)]:mt-2">
                가입하고 성인 인증하기<ArrowRight aria-hidden className="size-4" />
              </a>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-5 text-sm">
                {!done && <button type="button" onClick={() => { setGated(false); requestAnimationFrame(() => input.current?.focus()); }}
                  className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4">다른 말로 이어가기</button>}
                <a href={withNext("/login", adultNext)} onClick={() => trackEvent("guest_early_entry", { place: "adult", target: "login" })}
                  className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-4">로그인</a>
              </div>
            </div>
          ) : done ? (
            <div ref={prompt} className="mx-auto max-w-md text-center break-keep">
              <h2 className="text-lg font-bold tracking-tight [@container(height<26rem)]:text-base" aria-live="polite">
                {!count ? "무료 대화를 모두 썼어요" : ad || speaks ? name + "에게 다음 답장을 보내볼까요?" : "다음 이야기를 이어가 볼까요?"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">{count ? "가입하거나 로그인하면 지금까지 나눈 대화가 저장돼요." : "가입하면 이 장면으로 바로 대화를 시작해요."}</p>
              {signupBonus && (
                <p className="mt-2 flex flex-wrap items-center justify-center gap-x-1 text-sm [@container(height<26rem)]:mt-1">
                  <Crown aria-hidden className="size-4 text-primary" />
                  <strong className="text-primary">신규 가입 시 {SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</strong>
                  <span className="text-xs text-muted-foreground">· {SIGNUP_BONUS_DAYS}일간 사용</span>
                </p>
              )}
              {kakao && (
                <div className="mt-3">
                  <SocialAuth mode="guest" next={next} providers={{ kakao: true, google: false, apple: false }}
                    browser={kakao.browser} authOrigin={kakao.authOrigin} />
                </div>
              )}
              <div className={kakao ? "mt-1 flex flex-wrap items-center justify-center gap-x-5 text-sm" : undefined}>
                <a href={signup} onClick={() => trackEvent("guest_auth_entry", { target: "signup" })}
                  className={kakao ? "inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
                    : "mt-3 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary font-semibold text-primary-foreground hover:bg-primary/90 [@container(height<26rem)]:mt-2"}>
                  {kakao ? "다른 방법으로 가입" : count ? "가입하고 이어서 대화하기" : "가입하고 대화 시작하기"}
                  {!kakao && <ArrowRight aria-hidden className="size-4" />}
                </a>
                <a href={login} onClick={() => trackEvent("guest_auth_entry", { target: "login" })}
                  className="inline-flex min-h-11 items-center gap-1.5 px-2 text-sm text-muted-foreground">
                  {!kakao && "이미 계정이 있나요?"} <span className="font-semibold text-foreground underline underline-offset-4">로그인</span>
                </a>
              </div>
            </div>
          ) : (
            <>
              {error && <p role="alert" className="mb-2 text-sm text-destructive">{error.message} {error.reload
                ? <button type="button" className="underline" onClick={() => location.reload()}>새로고침</button>
                : <button type="button" className="underline" onClick={() => { setError(null); input.current?.focus(); }}>답장 수정</button>}</p>}
              {showChoices && short && <p className="mb-2 text-center text-xs text-muted-foreground [@container(height<26rem)]:mb-1">답장을 고르면 바로 전송돼요</p>}
              {ad && replies}
              <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); void send(draft); }}>
                <textarea ref={input} aria-label="메시지" rows={1} maxLength={GUEST_TEXT_MAX} placeholder={speaks ? name + "에게 답장하기" : "답장 쓰기"}
                  className="max-h-28 min-h-12 flex-1 resize-none rounded-2xl bg-muted px-4 py-3 text-base [field-sizing:content] min-w-0"
                  readOnly={Boolean(sending)} value={draft} onChange={e => { setDraft(e.target.value); setError(null); }}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                      e.preventDefault(); void send(draft);
                    }
                  }} />
                <button type="submit" aria-label="전송" disabled={Boolean(sending) || !draft.trim()}
                  className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-45"><ArrowUp /></button>
              </form>
              <div className="mt-2 text-center text-xs leading-5 text-muted-foreground">
                {count || error ? <a className="inline-block py-1 font-medium text-primary underline" href={signup} onClick={() => trackEvent("guest_early_entry")}>지금 가입하거나 로그인해서 이어가기</a>
                  : <>만 14세 이상 · AI 대화는 24시간 임시 저장돼요. <a className="underline" href="/policy/privacy" target="_blank" rel="noreferrer">개인정보 안내</a>
                    {!ad && <> · <a className="inline-block py-1 underline" href={login} onClick={() => trackEvent("guest_early_entry", { place: "start", target: "login" })}>이미 회원이면 로그인</a></>}</>}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
