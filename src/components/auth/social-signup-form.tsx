"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reportAdConversion } from "@/lib/ads/pixels";
import { trackEvent } from "@/lib/analytics/track";
import { authClient } from "@/lib/auth-client";
import { EMPTY_CONSENTS, SOCIAL_PROVIDER_LABELS, parseSignupConsents, type SocialProvider } from "@/lib/social-auth-shared";
import { AUTH_TIMEOUT_MS, NETWORK_ERROR, authErrorMessage, socialErrorCode } from "./auth-error";
import { ConsentList, focusMissingConsent } from "./consent-list";
import { withNext } from "./safe-next";
import { rememberWelcome } from "./welcome";

type Props = { signup: string; provider: SocialProvider; email: string; next: string; bonus: number; children: ReactNode };

export function SocialSignupForm({ signup, provider, email, next, bonus, children }: Props) {
  const [consents, setConsents] = useState(EMPTY_CONSENTS);
  const [pending, setPending] = useState<"cancel" | "signup" | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState("");
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackEvent("auth_social_consent");
  }, []);

  async function finish(cancel: boolean) {
    if (pending) return;
    setFailure("");
    setPending(cancel ? "cancel" : "signup");
    const result = await authClient.$fetch<{ next: string }, { code?: string }>("/social-signup/complete", {
      method: "POST", body: cancel ? { signup, cancel: true } : { signup, consents }, timeout: AUTH_TIMEOUT_MS,
    }).catch(() => null);
    const login = withNext("/login", next);
    if (result?.data?.next) {
      if (!cancel) {
        trackEvent("auth_social_complete");
        // 이 화면은 광고 스크립트를 넣지 않는 화면이라 대기열에 두고, 이동한 다음 화면에서 보낸다.
        reportAdConversion("sign_up");
        rememberWelcome(bonus);
      }
      // 같은 브라우저에서 확인한 서버의 원래 목적지로만 복귀한다.
      return window.location.replace(cancel ? login : next);
    }
    const error = result?.error;
    if (error?.code === "SOCIAL_SIGNUP_EXPIRED" || error?.status === 403) {
      const url = new URL(login, window.location.origin);
      // 오류 이벤트는 돌아간 화면에서 한 번만 남긴다. 원문 메시지나 주소를 붙이지 않는다.
      if (!cancel) url.searchParams.set("error", socialErrorCode(error.code));
      return window.location.replace(url);
    }
    trackEvent("auth_social_error");
    setFailure(error ? authErrorMessage({ code: error.code, status: error.status }) : NETWORK_ERROR);
    setPending(null);
  }

  return (
    <form
      className="flex flex-col gap-3.5"
      aria-busy={Boolean(pending)}
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
        if (!parseSignupConsents(consents)) return focusMissingConsent(event.currentTarget);
        void finish(false);
      }}
    >
      {children}
      <p className="break-all text-sm" data-track-mask>{SOCIAL_PROVIDER_LABELS[provider]} 계정 · {email}</p>
      <ConsentList
        consents={consents}
        onChange={setConsents}
        disabled={Boolean(pending)}
        error={submitted && !parseSignupConsents(consents) ? "필수 항목에 모두 동의해야 가입할 수 있어요." : undefined}
      />
      {failure && <p role="alert" className="break-keep text-sm text-destructive">{failure}</p>}
      <Button type="submit" size="cta" disabled={Boolean(pending)}>
        {pending === "signup" && <Loader2 className="size-4 animate-spin" />}
        동의하고 가입하기
      </Button>
      <Button type="button" variant="ghost" className="h-11" disabled={Boolean(pending)} onClick={() => void finish(true)}>
        {pending === "cancel" ? "취소하는 중…" : "취소하고 로그인으로 돌아가기"}
      </Button>
    </form>
  );
}
