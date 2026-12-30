"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Copy, ExternalLink, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { GIFT_CODE } from "@/components/store/coupon-link";
import { useWebApp } from "@/components/web-app/use-web-app";
import { guestResumeId } from "@/lib/guest/scenes";
import { trackEvent } from "@/lib/analytics/track";
import { authClient } from "@/lib/auth-client";
import { withJosa } from "@/lib/josa";
import {
  SOCIAL_PROVIDERS, SOCIAL_PROVIDER_LABELS, type SocialProvider, type SocialProviderAvailability,
} from "@/lib/social-auth-shared";
import {
  browserEntryPath, browserEntryUrl, chromeIntent, couponTarget, instagramSafariLink, prepareBrowserMenu,
  withGuestPass, type authBrowser, type PublicSelection, type embeddedPlatform,
} from "./auth-entry";
import { AUTH_TIMEOUT_MS, NETWORK_ERROR, authErrorMessage } from "./auth-error";
import { prepareSocialRedirect, watchSocialRedirect } from "./social-redirect";
import { preferKakaoWeb, rememberKakaoFailure } from "./kakao-recovery";
import { nextTarget } from "./next-target";
import { withNext } from "./safe-next";

type Attempt = { stop?: () => void };

const BROWSER_NAMES = { chrome: "Chrome", safari: "Safari" } as const;

/** 앱 안 브라우저에서 외부 브라우저로 넘길 때 남기는 이벤트. Google은 처음 이름을 그대로 쓴다. 카카오는 인스타그램 안에서 바로 로그인하므로 Safari가 없다. */
const BROWSER_EVENTS: Record<SocialProvider, { guide: string; chrome: string; safari?: string }> = {
  kakao: { guide: "auth_kakao_browser_guide", chrome: "auth_kakao_chrome_open" },
  google: { guide: "auth_browser_guide", chrome: "auth_chrome_open", safari: "auth_safari_open" },
  apple: { guide: "auth_apple_browser_guide", chrome: "auth_apple_chrome_open", safari: "auth_apple_safari_open" },
};

type Props = {
  mode: "login" | "signup" | "link" | "guest";
  next: string;
  providers: SocialProviderAvailability;
  authOrigin?: string;
  connected?: string[];
  browser?: ReturnType<typeof authBrowser>;
  scene?: number;
  selection?: PublicSelection;
  /** 이 브라우저가 시작한 비회원 대화를 다른 브라우저로 옮기는 표 */
  pass?: string;
  showBrowserGuide?: boolean;
  workId?: string;
  callbackError?: string;
  children?: ReactNode;
};

/** 같은 브라우저 안에서 시작부터 콜백까지 처리한다. 설정의 계정 연결은 가입 통계에서 제외한다. */
export function SocialAuth({ mode, next, providers, authOrigin, connected = [], browser: entry, scene, selection, pass, showBrowserGuide, workId, callbackError, children }: Props) {
  const linking = mode === "link";
  const guest = mode === "guest";
  // 홈 화면에서 연 아른은 UA만 보면 앱 안 브라우저 같지만(iPhone), 외부 브라우저로 보내면 로그인이 그쪽에만 남는다.
  const browser = useWebApp() ? undefined : entry;
  const embedded = browser?.embedded;
  // 누르면 바로 열어 볼 외부 브라우저. 없으면 앱 메뉴로 여는 방법만 안내한다.
  const opens = embedded === "android" ? "chrome" : browser?.opensSafari ? "safari" : undefined;
  const resume = !linking && !embedded && !callbackError ? browser?.provider : undefined;
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const [failure, setFailure] = useState(callbackError);
  const [redirecting, setRedirecting] = useState(false);
  const [offerKakaoWeb, setOfferKakaoWeb] = useState(false);
  const [webFirst, setWebFirst] = useState(false);
  const [menuPath, setMenuPath] = useState("");
  const [guide, setGuide] = useState<SocialProvider | undefined>(showBrowserGuide ? "google" : embedded ? browser?.provider : undefined);
  const [emailOpen, setEmailOpen] = useState(false);
  // 다음 프레임으로 미루면 이메일을 입력하던 중 닉네임으로 초점이 돌아간다.
  useLayoutEffect(() => {
    if (emailOpen) document.getElementById("signup-name")?.focus();
  }, [emailOpen]);
  const inFlight = useRef<Attempt | null>(null);
  const reported = useRef(false);
  useEffect(() => {
    if (!linking && !embedded && providers.kakao && preferKakaoWeb()) {
      queueMicrotask(() => setWebFirst(true));
    }
  }, [embedded, linking, providers.kakao]);

  function suggestWeb() {
    if (linking) return;
    rememberKakaoFailure();
    setWebFirst(true);
    setOfferKakaoWeb(false);
  }
  useEffect(() => {
    if (!linking && !reported.current && (callbackError || resume)) {
      reported.current = true;
      trackEvent(callbackError ? "auth_social_error" : `auth_${resume}_resume`);
    }
  }, [callbackError, linking, resume]);
  useEffect(() => () => {
    inFlight.current?.stop?.();
    inFlight.current = null;
  }, []);
  const available = SOCIAL_PROVIDERS.filter((provider) => providers[provider]);
  if (resume) available.sort((a, b) => Number(b === resume) - Number(a === resume));
  const offerEmail = mode === "signup" && available.length > 0;
  const googleHelp = !linking && providers.google;
  const reselect = scene === undefined && nextTarget(next)?.kind === "chat-start";
  const entryMode = mode === "login" ? "login" : "signup";
  const browserPath = linking ? "/login" : withGuestPass(browserEntryPath(entryMode, next, workId, scene, selection), pass);

  function openBrowser(provider: SocialProvider) {
    if (inFlight.current) return;
    if (guide === provider && !opens) {
      setGuide(undefined);
      return;
    }
    setGuide(provider);
    setFailure(undefined);
    const events = BROWSER_EVENTS[provider];
    trackEvent(events.guide);
    const url = browserUrl(browserPath, provider, authOrigin);
    // 앱 메뉴도 현재 주소를 연다. 공개 복귀 경로가 있는 경우에만 같은 화면의 안전한 주소로 바꾼다.
    const transferable = guestResumeId(next) || workId || next === "/" || couponTarget(next) === GIFT_CODE;
    setMenuPath(transferable && prepareBrowserMenu(url, window.location, window.history) ? browserPath : "");
    if (!opens) return;
    const link = opens === "chrome" ? chromeIntent(url) : instagramSafariLink(url);
    if (!link) return;
    const opened = events[opens];
    if (opened) trackEvent(opened);
    try { window.location.assign(link); } catch { /* 웹뷰가 거부하면 앱 메뉴를 쓴다. */ }
  }

  function reset() {
    inFlight.current?.stop?.();
    inFlight.current = null;
    setRedirecting(false);
    setPending(null);
  }

  function cancel() {
    if (!inFlight.current) return;
    if (offerKakaoWeb) suggestWeb();
    if (!linking) trackEvent("auth_social_cancel");
    reset();
  }

  async function start(provider: SocialProvider, webRetry = false) {
    if (inFlight.current) return;
    if (guest) trackEvent("guest_auth_entry", { target: "signup", method: provider });
    const returnURL = linking ? "/settings/account" : withNext(entryMode === "signup" ? "/signup" : "/login", next);
    if (authOrigin && window.location.origin !== authOrigin) {
      // OAuth state 쿠키 발급 도메인과 콜백 도메인을 맞춘 뒤 그 브라우저에서 새로 시작한다.
      // 게스트는 원래 도메인의 가입 화면에서 이어받기 표를 먼저 만든다.
      window.location.assign(guest ? returnURL : new URL(withGuestPass(returnURL, pass), authOrigin));
      return;
    }
    const attempt: Attempt = {};
    inFlight.current = attempt;
    setGuide(undefined);
    setPending(provider);
    setFailure(undefined);
    setOfferKakaoWeb(false);
    if (!linking) {
      if (webRetry) trackEvent("auth_kakao_web_retry");
      trackEvent(`auth_${provider}_start`);
    }

    let stage: "request" | "web" | "talk" = "request";
    function failed(message?: string, timedOut = false) {
      if (inFlight.current !== attempt) return;
      if (stage === "talk") suggestWeb();
      if (!linking) {
        if (stage === "talk") trackEvent(timedOut ? "auth_kakao_talk_timeout" : "auth_kakao_talk_rejected");
        trackEvent(stage === "request" ? "auth_social_request_error" : stage === "talk" ? "auth_kakao_talk_error" : "auth_social_redirect_error");
        trackEvent("auth_social_error");
      }
      setFailure(message ?? (stage === "request" ? NETWORK_ERROR : stage === "talk"
        ? "카카오톡 실행을 확인하지 못했어요. 카카오계정으로 웹에서 계속할 수 있어요."
        : "로그인 화면을 열지 못했어요. 다시 시도하거나 다른 방법을 선택해 주세요."));
      reset();
    }

    try {
      const options = { timeout: AUTH_TIMEOUT_MS };
      const request = { provider, errorCallbackURL: returnURL, disableRedirect: true };
      const result = linking
        ? await authClient.linkSocial({ ...request, callbackURL: "/settings/account?linked=done" }, options)
        : await authClient.signIn.social({ ...request, callbackURL: next }, options);
      if (inFlight.current !== attempt) return;
      if (result.error || !result.data?.url) {
        return failed(authErrorMessage({ code: result.error?.code, status: result.error?.status }));
      }
      const redirect = await prepareSocialRedirect(provider, result.data.url, navigator.userAgent, webRetry || Boolean(embedded));
      if (inFlight.current !== attempt) return;
      stage = redirect.kind;
      setRedirecting(true);
      setOfferKakaoWeb(stage === "talk");
      attempt.stop = watchSocialRedirect(reason => {
        if (inFlight.current !== attempt) return;
        if (reason === "timeout") return failed(undefined, true);
        if (stage === "talk") suggestWeb();
        if (!linking) trackEvent("auth_social_return");
        setFailure("로그인을 마치지 못했다면 다시 시도해 주세요.");
        reset();
      }, linking ? "web" : redirect.kind);
      if (!linking) trackEvent(provider === "kakao" ? `auth_kakao_${stage}` : `auth_${provider}_redirect`);
      await redirect.open();
    } catch {
      failed();
    }
  }

  return (
    <>
      <div hidden={offerEmail && emailOpen}>
        <div className="flex flex-col gap-2.5" aria-label={linking ? "간편 로그인 연결" : "간편 로그인"}>
          {failure && <p role="alert" className="break-keep text-sm text-destructive">{failure}</p>}
          {resume && !failure && (
            <p className="break-keep text-center text-sm">
              {resume === "kakao" ? "아래 카카오 버튼을 눌러 인증을 계속해 주세요." : `아래 ${SOCIAL_PROVIDER_LABELS[resume]} 버튼을 눌러 이 브라우저에서 계속해 주세요.`}
            </p>
          )}
          {available.map((provider) => {
            // 틱톡에서 웹 대안을 누른 동안에는 아래의 공통 대기·취소 UI를 사용한다.
            const externalKakao = provider === "kakao" && browser?.externalKakao && pending !== "kakao";
            // Google은 앱 안 인증을 막고, Apple은 앱 안에서 Face ID·패스키 없이 비밀번호와 인증 번호를 요구한다.
            if (embedded && !linking && (provider !== "kakao" || externalKakao)) {
              const expanded = guide === provider;
              const helpId = `${provider}-browser-help`;
              return (
                <div key={provider} className="grid gap-2">
                  <Button
                    type="button" variant={provider} className="h-11 w-full gap-2 rounded-xl"
                    disabled={pending !== null} onClick={() => openBrowser(provider)}
                    aria-expanded={expanded} aria-controls={helpId}
                  >
                    <ProviderIcon provider={provider} />
                    {opens ? `${BROWSER_NAMES[opens]}에서 ${SOCIAL_PROVIDER_LABELS[provider]} 로그인` : `${SOCIAL_PROVIDER_LABELS[provider]} 로그인 방법`}
                    <ExternalLink className="size-4" />
                  </Button>
                  <div id={helpId} hidden={!expanded} className="rounded-xl bg-muted/60 p-3 text-[13px]">
                    {expanded && <BrowserHelp reselect={reselect} provider={provider} path={browserPath} authOrigin={authOrigin} embedded={embedded} opens={opens} menuReady={menuPath === browserPath} carries={Boolean(pass)} />}
                    {provider === "kakao" && (
                      <button type="button" className="min-h-11 w-full underline underline-offset-4" onClick={() => void start("kakao")}>
                        이 화면에서 카카오계정으로 로그인
                      </button>
                    )}
                  </div>
                </div>
              );
            }
            const linked = connected.includes(provider);
            const kakao = provider === "kakao";
            const name = SOCIAL_PROVIDER_LABELS[provider];
            const web = kakao && !linking && !embedded && webFirst;
            const talk = kakao && resume === "kakao" && browser?.talkBrowser && process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY?.trim();
            const label = guest ? (guestResumeId(next) ? "카카오로 대화 이어가기" : "카카오로 대화 시작하기") : linking ? `${name} ${linked ? "연결됨" : "연결하기"}`
              : web ? "카카오계정으로 웹에서 계속하기" : talk ? "카카오톡으로 로그인" : kakao ? "카카오 로그인" : `${name}로 계속하기`;
            const webHint = kakao && embedded && !linking && !guest;
            const canCancel = redirecting && pending === provider;
            return (
              <Fragment key={provider}>
                <Button
                  type="button"
                  variant={provider}
                  className="h-11 w-full gap-2 rounded-xl"
                  disabled={pending !== null || linked}
                  aria-busy={pending === provider}
                  aria-describedby={webHint ? "kakao-web-help" : undefined}
                  onClick={() => void start(provider, web)}
                >
                  {pending === provider ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <ProviderIcon provider={provider} />}
                  {label}
                </Button>
                {web && !pending && browser?.talkBrowser && process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY?.trim() && (
                  <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={() => {
                    setWebFirst(false);
                    void start("kakao");
                  }}>카카오톡 앱으로 다시 시도</button>
                )}
                {webHint && (
                  <p id="kakao-web-help" className="-mt-1 break-keep text-center text-xs text-muted-foreground">
                    카카오계정 로그인 페이지가 열려요.
                  </p>
                )}
                {(canCancel || (kakao && offerKakaoWeb)) && (
                  <div className="flex flex-wrap items-center justify-center gap-x-4 text-sm">
                    {kakao && offerKakaoWeb && (
                      <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => {
                        // 카카오톡에 넘긴 일회용 state는 재사용하지 않는다.
                        reset();
                        suggestWeb();
                        void start("kakao", true);
                      }}>
                        카카오계정으로 웹에서 계속하기
                      </button>
                    )}
                    {canCancel && <button type="button" className="min-h-11 min-w-11" onClick={cancel}>취소</button>}
                  </div>
                )}
              </Fragment>
            );
          })}
          {googleHelp && !embedded && (
            <details open={Boolean(showBrowserGuide && failure)} className="group text-[13px] text-muted-foreground open:rounded-xl open:bg-muted/60 open:px-3 open:pb-3">
              <summary className="cursor-pointer py-2 text-center group-open:font-medium group-open:text-foreground">
                Google 로그인이 안 되나요?
              </summary>
              <BrowserHelp reselect={reselect} provider="google" path={browserPath} authOrigin={authOrigin} carries={Boolean(pass)} />
            </details>
          )}
          {offerEmail && (
            <Button
              type="button"
              className="bg-brand h-11 w-full gap-2 rounded-xl font-semibold text-white"
              disabled={pending !== null}
              onClick={() => setEmailOpen(true)}
            >
              <Mail /> 이메일로 가입하기
            </Button>
          )}
        </div>
      </div>
      {mode === "login" && available.length > 0 && (
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <Separator className="flex-1" />이메일로 로그인<Separator className="flex-1" />
        </div>
      )}
      {children && (
        <fieldset className="min-w-0" data-email-open={(offerEmail && emailOpen) || undefined} hidden={offerEmail && !emailOpen} disabled={pending !== null}>
          {offerEmail && (
            <div className="mb-3 flex items-center justify-between text-sm">
              <strong>이메일로 가입하기</strong>
              <button type="button" className="min-h-10 text-primary underline underline-offset-4" onClick={() => setEmailOpen(false)}>
                다른 가입 방법
              </button>
            </div>
          )}
          {children}
        </fieldset>
      )}
    </>
  );
}

function browserUrl(path: string, provider: SocialProvider, authOrigin?: string) {
  return browserEntryUrl(path, authOrigin ?? window.location.origin, provider, window.__dripAnalytics?.campaign?.());
}

function BrowserHelp({ path, provider, authOrigin, embedded, opens, menuReady, reselect, carries }: {
  reselect: boolean;
  /** 주소에 나누던 대화를 옮기는 표가 붙어 있는지 */
  carries: boolean;
  path: string; provider: SocialProvider; authOrigin?: string; embedded?: ReturnType<typeof embeddedPlatform>; menuReady?: boolean;
  opens?: keyof typeof BROWSER_NAMES;
}) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  async function copy() {
    const url = browserUrl(path, provider, authOrigin).href;
    try {
      await navigator.clipboard.writeText(url);
      setManual("");
      setCopied(true);
      trackEvent("auth_browser_copy");
    } catch {
      setCopied(false);
      setManual(url);
    }
  }
  return (
    <div className="flex flex-col gap-2 break-keep">
      <p role="status" className="leading-relaxed text-foreground">
        {provider === "apple" && embedded === "ios" && <span className="mb-1 block font-medium">Safari에서 열면 비밀번호를 입력하지 않고 Face ID로 로그인할 수 있어요.</span>}
        {opens === "safari" && "이동할지 묻는 창이 뜨면 허용해 주세요. "}
        {opens && `${withJosa(BROWSER_NAMES[opens], "이")} 열리지 않으면 `}
        {!menuReady ? <>아래 주소를 복사해 Safari나 Chrome에서 열어 주세요.</>
          : embedded === "ios" ? <>상단 <strong>··· → Safari에서 열기</strong> 또는 <strong>브라우저에서 열기</strong>를 선택해 주세요.</>
          : <>앱 메뉴 <strong>··· → 브라우저에서 열기</strong>를 선택해 주세요.</>}
        {" "}열린 화면에서 <strong>{SOCIAL_PROVIDER_LABELS[provider]} 버튼</strong>을 눌러 주세요.
        {reselect && <span className="mt-1 block font-medium">외부 브라우저에서는 로그인 후 작품과 시작 설정을 다시 선택해 주세요.</span>}
      </p>
      <Button type="button" variant="outline" className="h-10 rounded-lg text-foreground" onClick={() => void copy()}>
        <Copy /> {menuReady ? "메뉴가 없으면 주소 복사" : "로그인 주소 복사"}
      </Button>
      <div role="status" className="empty:hidden">
        {copied && "복사했어요. Chrome이나 Safari 주소창에 붙여 넣어 주세요."}
        {(copied || manual) && carries && <span className="block font-medium">주소로 나누던 대화가 이어지니 다른 사람에게 보내지 마세요.</span>}
        {manual && (
          <label className="flex flex-col gap-1" data-track-mask>
            자동 복사가 안 돼요. 주소를 길게 눌러 복사해 주세요.
            <input readOnly value={manual} onFocus={(event) => event.target.select()} className="h-10 w-full min-w-0 rounded-md border bg-background px-2 text-base text-foreground" />
          </label>
        )}
      </div>
    </div>
  );
}

function ProviderIcon({ provider }: { provider: SocialProvider }) {
  if (provider === "kakao") return (
    <svg viewBox="0 0 24 24" aria-hidden="true" data-icon="inline-start">
      <path fill="currentColor" d="M12 3C5.93 3 1 6.82 1 11.53c0 3.03 2.05 5.69 5.13 7.2-.23.83-.82 3.01-.94 3.48-.15.58.21.57.44.42l4.17-2.77c.72.12 1.46.18 2.2.18 6.07 0 11-3.82 11-8.51S18.07 3 12 3Z" />
    </svg>
  );
  if (provider === "apple") return (
    <svg viewBox="0 0 24 24" aria-hidden="true" data-icon="inline-start">
      <path fill="currentColor" d="M17.05 12.54c.03 3.08 2.7 4.1 2.73 4.11-.02.07-.43 1.46-1.42 2.89-.86 1.24-1.75 2.48-3.15 2.5-1.38.03-1.83-.81-3.41-.81-1.58 0-2.08.79-3.39.84-1.36.05-2.39-1.35-3.26-2.59-1.78-2.57-3.14-7.25-1.31-10.41A5.05 5.05 0 0 1 8.1 6.48c1.33-.02 2.59.9 3.41.9.82 0 2.36-1.11 3.98-.95.68.03 2.59.28 3.82 2.08-.1.06-2.28 1.33-2.26 4.03ZM14.45 4.7c.72-.87 1.21-2.08 1.08-3.29-1.04.04-2.3.69-3.05 1.57-.67.77-1.26 2-1.1 3.18 1.16.09 2.35-.59 3.07-1.46Z" />
    </svg>
  );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" data-icon="inline-start">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.02c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.29 14.28a7.2 7.2 0 0 1 0-4.56V6.61H1.28a12 12 0 0 0 0 10.78l4.01-3.11Z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4.01 3.11C6.23 6.88 8.88 4.77 12 4.77Z" />
    </svg>
  );
}
