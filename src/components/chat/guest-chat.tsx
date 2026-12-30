"use client";

import dynamic from "next/dynamic";
import type { authBrowser } from "@/components/auth/auth-entry";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChevronLeft, X } from "lucide-react";
import { CoverArt } from "@/components/character/cover-art";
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
import { GUEST_TEXT_MAX, guestName, guestPath, isScene, type GuestView } from "@/lib/guest/scenes";
import type { trialStage } from "@/lib/guest/stage";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import { POINT_NAME, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { guestEntry } from "./guest-entry";
import { GuestRequestError, requestGuest, submitGuestTurn } from "./guest-request";
import { Face, type ResolveSpeaker, type SpeakerInfo } from "./reply-segments";
import { STORY_LINK, STORY_TEXT, StoryComposer, StoryMine, StoryReplies, StoryReply, StoryScene, StoryWaiting, type StoryChoice } from "./story";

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

/** 1024px부터 왼쪽 표지(300px) 옆에 대화를 두고, 그보다 좁으면 대화 폭만 쓴다 */
const COLUMNS = "mx-auto w-full max-w-chat lg:max-w-[73rem] lg:px-[var(--catalog-gutter)]";
const BESIDE_ART = "lg:max-w-chat lg:ml-[calc(300px+var(--catalog-gutter))]";
/** 12px 안내 줄 속 링크. 줄 높이는 32px이고 누름 자리는 위아래로 넓혀 44px이다 */
const QUIET_LINK = "relative inline-flex min-h-8 items-center underline underline-offset-2 after:absolute after:inset-x-0 after:-inset-y-1.5";

/**
 * 첫 화면의 그림과 첫 대사. 그림이 남는 높이를 채우고 상황과 첫 대사가 아랫단에 겹친다.
 * 높이가 모자라면 상황 글부터 접고 그림과 첫 대사를 남긴다. 1024px부터는 표지가 왼쪽에 따로 있어 글만 둔다.
 */
function Opening({ art, scene, line, onRead, onPoint, short }: {
  art: string | null;
  /** 상황 글 */
  scene: string;
  /** 첫 대사 말풍선 */
  line: ReactNode;
  /** 장면 전체를 펼친다. 더 읽을 것이 없으면 넘기지 않는다 */
  onRead?: () => void;
  /** 그림이나 대사를 눌렀을 때 */
  onPoint: () => void;
  short?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setClipped(el.scrollHeight - el.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div onClick={onPoint} className="relative flex h-full min-h-40 flex-col justify-end overflow-hidden [container-type:size] lg:h-auto lg:min-h-0 lg:overflow-visible lg:[container-type:normal]">
      <div className="lg:hidden">
        <CoverArt src={art} priority mobileOnly className={short ? "object-[50%_15%]" : "object-[50%_8%]"} />
      </div>
      <div className={cn("relative flex max-h-full min-h-0 flex-col gap-3.5 px-[var(--catalog-gutter)] pt-[max(7.375rem,36cqh)] pb-3.5",
        "bg-[linear-gradient(to_bottom,transparent,color-mix(in_srgb,var(--background)_88%,transparent)_max(6.5rem,32cqh),var(--background)_max(11rem,48cqh))]",
        "[@container(height<380px)]:gap-2 [@container(height<380px)]:pt-[max(4rem,30cqh)] [@container(height<380px)]:bg-[linear-gradient(to_bottom,transparent,color-mix(in_srgb,var(--background)_88%,transparent)_max(3.25rem,26cqh),var(--background)_max(6.875rem,46cqh))]",
        "lg:max-h-none lg:bg-none! lg:px-0 lg:pt-7!")}>
        {scene && (short
          ? <p className="shrink-0 font-semibold break-keep [@container(height<200px)]:hidden">{scene}</p>
          : <p className={cn(STORY_TEXT, "line-clamp-2 shrink-0 leading-[1.7] text-foreground/85 lg:text-muted-foreground", onRead && "-mb-3.5 [@container(height<380px)]:hidden")}>{scene}</p>)}
        <div className="relative flex min-h-0 flex-col">
          {(onRead && (scene || clipped)) && (
            <button type="button" onClick={e => { e.stopPropagation(); onRead(); }}
              className={cn(STORY_LINK, "shrink-0 self-start",
                // 상황 글을 접은 낮은 화면에서는 이름표 오른쪽에 남긴다.
                "[@container(height<380px)]:absolute [@container(height<380px)]:-top-2 [@container(height<380px)]:right-0 [@container(height<380px)]:z-10 [@container(height<380px)]:pl-3")}>
              장면 읽기
            </button>
          )}
          <div ref={box} className={cn("min-h-0 overflow-hidden", clipped && "[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)] [@container(height<220px)]:[mask-image:linear-gradient(to_bottom,black_calc(100%-0.75rem),transparent)]")}>{line}</div>
        </div>
      </div>
    </div>
  );
}

export function GuestChat({ kakao, scene, stage, initial, left: available, start, signupBonus }: Props) {
  const { id: work, name, cover, main, speaks } = stage;
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState("");
  /** retry는 같은 글을 그대로 다시 보내면 되는 오류에서만 준다. 내용이 막힌 답장은 고쳐야 한다. */
  const [error, setError] = useState<{ message: string; reload?: boolean; retry?: { text: string; suggested: boolean } } | null>(null);
  /** 첫 답장 전에 장면 전체를 펼쳤는지 */
  const [reading, setReading] = useState(false);
  /** 입력창 대신 성인 인증 안내를 보여 주는지. 안내가 붙은 답변을 받은 채 새로고침해도 다시 보여 준다. */
  const [gated, setGated] = useState(Boolean(initial?.turns.at(-1)?.adult));
  const [nudged, setNudged] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const choices = useRef<HTMLUListElement>(null);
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
  const suggestions: StoryChoice[] = ad ? ad.replySuggestions.map((text, index) => ({ index, text })) : stage.suggestions;
  const short = variant === "short";
  const showChoices = !count && !sending && !draft;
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
        setError({ message: "다른 화면에서 받은 답변을 불러왔어요. 작성한 답장을 확인해 주세요." });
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
      setError({
        message, reload: status === 403 || status === 409,
        // 연결이 끊겼거나 서버가 잠시 답하지 못한 경우. 응답을 못 받은 답장이 이미 저장됐는지는 submitGuestTurn이 먼저 확인한다.
        retry: status === 0 || status === 429 || status >= 500 ? { text, suggested } : undefined,
      });
    } finally {
      locked.current = false;
      setSending("");
    }
  }

  // 작품 상세에서 방금 고른 답장이면 바로 보낸다. 적어 둔 값은 읽는 즉시 지워져 새로 고침이나 뒤로 가기로 다시 전송되지 않는다.
  const sendPicked = useEffectEvent(() => {
    const reply = takePickedReply(work, scene);
    if (!reply || ad || count || done) return;
    const picked = stage.suggestions.find(item => item.index === reply.index);
    if (picked) void send(picked.text, true);
  });
  useEffect(() => { queueMicrotask(() => sendPicked()); }, []);

  /** 첫 화면의 그림이나 대사를 누르면 다음에 할 일(추천 답장, 없으면 입력창)을 눈에 띄게 한다. 움직임은 쓰지 않는다. */
  function point() {
    const targets = [...choices.current?.querySelectorAll("button") ?? []];
    if (!targets.length) return input.current?.focus();
    targets.forEach((el, i) => el.animate([{ offset: 0.35, boxShadow: "0 0 0 3px color-mix(in srgb, var(--primary) 55%, transparent)", borderColor: "var(--primary)" }], { duration: 800, delay: i * 110 }));
  }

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
        <header className="flex h-14 shrink-0 items-center gap-2.5 border-b px-1.5 box-content pt-[env(safe-area-inset-top)] sm:px-3 [@container(height<26rem)]:h-11">
          <a href={"/character/" + work + (ad ? "" : "?scene=" + encodeURIComponent(scene))} aria-label="작품 상세 보기" className="-mr-1 grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted"><ChevronLeft aria-hidden /></a>
          <FaceImg src={main.imageUrl} face={main.imageFace} name={name} className="size-[2.125rem]" />
          <h1 className="min-w-0 flex-1 truncate pr-3 text-base font-bold">{name}</h1>
        </header>
        <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className={cn(COLUMNS, "lg:flex lg:gap-[var(--catalog-gutter)]", first && "h-full lg:h-auto")}>
            <aside aria-hidden className="relative mt-7 hidden aspect-[3/4] w-[300px] shrink-0 self-start overflow-hidden rounded-card lg:sticky lg:top-7 lg:block">
              <CoverArt src={cover} />
            </aside>
            {first ? (
              <div className="h-full min-w-0 lg:h-auto lg:max-w-chat lg:flex-1">
                <Opening art={stage.art} scene={ad ? ad.situation : situation} short={short} onPoint={point}
                  onRead={more ? () => setReading(true) : undefined}
                  line={<div ref={el => { firstLine.current = el; }}>
                    {ad ? <StoryReply source="opening" segments={firstMessage} character={main} />
                      : opening && <StoryReply brief="tight" source="opening" segments={opening.opening} character={opening.first} resolveSpeaker={openingSpeaker} />}
                  </div>} />
              </div>
            ) : (
              <div className="flex min-w-0 flex-col gap-5 px-[var(--catalog-gutter)] pt-5 pb-6 break-words lg:max-w-chat lg:flex-1 lg:px-0 lg:pt-7">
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
                      <StoryMine text={turn.text} plain={Boolean(ad)} />
                      <div ref={i === count - 1 ? reply : undefined}><Answer text={turn.answer} main={main} resolve={resolve} /></div>
                    </div>
                  ))}
                  {sending && <>
                    <StoryMine text={sending} plain={Boolean(ad)} />
                    <StoryWaiting character={main} busy={(speaks ? withJosa(name, "이") + " " : "") + "답장을 쓰고 있어요"} />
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
        <div className="max-h-[calc(100%-5rem)] shrink-0 overflow-y-auto overscroll-contain border-t pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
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
                        : error.retry ? <Button variant="outline" size="lg" onClick={() => void send(error.retry!.text, error.retry!.suggested)}>다시 보내기</Button>
                          : <Button variant="outline" size="lg" onClick={() => { setError(null); input.current?.focus(); }}>답장 수정</Button>}
                    </div>
                  )}
                  <div className="flex min-h-5 items-center justify-between gap-3 pb-1.5 text-label text-subtle">
                    {showChoices && suggestions.length ? <p>답장을 고르면 바로 전송돼요</p>
                      // 저장 권유 버튼이 떠 있으면 같은 링크를 겹쳐 보여 주지 않는다.
                      : !nudge && (count || error) ? <a className={QUIET_LINK} href={signup} onClick={() => trackEvent("guest_early_entry")}>가입하고 저장하기</a> : null}
                    <p className="ml-auto shrink-0" aria-live="polite">{count ? `무료 ${left}회 남음` : `가입 없이 무료 ${left}회`}</p>
                  </div>
                  {showChoices && !!suggestions.length && (
                    <StoryReplies ref={choices} items={suggestions} short={short} onPick={({ text }) => void send(text, true)}
                      className="mb-2 [@container(height<38rem)]:mb-1.5 [@container(height<38rem)]:gap-1 [@container(height<38rem)]:[&_button]:py-1.5" />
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
