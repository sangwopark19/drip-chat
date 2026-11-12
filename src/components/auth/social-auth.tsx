"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { authClient } from "@/lib/auth-client";
import {
  EMPTY_CONSENTS, SOCIAL_PROVIDERS, SOCIAL_PROVIDER_LABELS, parseSignupConsents,
  type SignupConsents, type SocialProvider, type SocialProviderAvailability,
} from "@/lib/social-auth-shared";
import { authErrorMessage } from "./auth-error";
import { ConsentList } from "./consent-list";
import { withNext } from "./safe-next";

type Props = {
  mode: "login" | "signup" | "link";
  next: string;
  providers: SocialProviderAvailability;
  authOrigin?: string;
  connected?: string[];
};

/** 세 제공자의 시작·실패·취소 처리를 같이 유지한다. 비밀값은 이 컴포넌트에 전달하지 않는다. */
export function SocialAuth({ mode, next, providers, authOrigin, connected = [] }: Props) {
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const [selected, setSelected] = useState<SocialProvider | null>(null);
  const [consents, setConsents] = useState<SignupConsents>(EMPTY_CONSENTS);
  const [consentError, setConsentError] = useState<string>();
  const inFlight = useRef(false);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        inFlight.current = false;
        setPending(null);
      }
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  const available = SOCIAL_PROVIDERS.filter((provider) => providers[provider]);
  if (available.length === 0) return null;

  async function start(provider: SocialProvider) {
    if (inFlight.current) return;
    if (mode === "signup" && !parseSignupConsents(consents)) {
      setConsentError("필수 항목에 모두 동의해야 가입할 수 있어요.");
      return;
    }
    inFlight.current = true;
    setPending(provider);
    const returnURL = mode === "link" ? "/settings/account" : withNext(mode === "signup" ? "/signup" : "/login", next);
    try {
      const result = mode === "link"
        ? await authClient.linkSocial({ provider, callbackURL: "/settings/account?linked=done", errorCallbackURL: returnURL })
        : await authClient.signIn.social({
            provider,
            callbackURL: next,
            errorCallbackURL: returnURL,
            requestSignUp: mode === "signup",
            ...(mode === "signup" ? { additionalData: { consents } } : {}),
          });
      if (result.error) {
        toast.error(authErrorMessage(result.error));
        inFlight.current = false;
        setPending(null);
      }
      // 성공하면 제공자의 로그인 화면으로 이동한다. 다른 버튼의 중복 요청도 막는다.
    } catch {
      toast.error("로그인 서비스에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
      inFlight.current = false;
      setPending(null);
    }
  }

  function choose(provider: SocialProvider) {
    if (authOrigin && window.location.origin !== authOrigin) {
      // OAuth state 쿠키를 발급한 도메인과 콜백 도메인이 같아야 한다 (이전 Vercel 주소 포함).
      const path = mode === "link" ? "/settings/account" : withNext(mode === "signup" ? "/signup" : "/login", next);
      window.location.assign(new URL(path, authOrigin));
      return;
    }
    if (mode === "signup") {
      setConsentError(undefined);
      setSelected(provider);
    } else {
      void start(provider);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-2.5" aria-label={mode === "link" ? "간편 로그인 연결" : "간편 로그인"}>
        {available.map((provider) => {
          const linked = connected.includes(provider);
          return (
            <Button
              key={provider}
              type="button"
              variant={provider}
              className="h-11 w-full gap-2 rounded-xl"
              disabled={pending !== null || linked}
              aria-busy={pending === provider}
              onClick={() => choose(provider)}
            >
              {pending === provider ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <ProviderIcon provider={provider} />}
              {SOCIAL_PROVIDER_LABELS[provider]}{linked ? " 연결됨" : mode === "signup" ? "로 가입하기" : mode === "link" ? " 연결하기" : "로 로그인"}
            </Button>
          );
        })}
      </div>
      {mode !== "link" && (
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <Separator className="flex-1" />또는<Separator className="flex-1" />
        </div>
      )}
      <Dialog open={selected !== null} onOpenChange={(open) => { if (!open && !pending) setSelected(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle>{selected ? SOCIAL_PROVIDER_LABELS[selected] : "간편 로그인"}로 아른 시작하기</DialogTitle>
            <DialogDescription>가입에 필요한 항목을 확인해 주세요. 선택 항목에 동의하지 않아도 가입할 수 있어요.</DialogDescription>
          </DialogHeader>
          <ConsentList consents={consents} onChange={setConsents} error={consentError} />
          <Button type="button" disabled={pending !== null} onClick={() => { if (selected) void start(selected); }}>
            {pending && <Loader2 data-icon="inline-start" className="animate-spin" />}
            동의하고 계속하기
          </Button>
        </DialogContent>
      </Dialog>
    </>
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
