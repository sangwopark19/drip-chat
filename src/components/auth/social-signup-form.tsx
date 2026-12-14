"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { EMPTY_CONSENTS, SOCIAL_PROVIDER_LABELS, parseSignupConsents, type SocialProvider } from "@/lib/social-auth-shared";
import { authErrorMessage } from "./auth-error";
import { ConsentList } from "./consent-list";
import { withNext } from "./safe-next";

export function SocialSignupForm({ signup, provider, email, next }: { signup: string; provider: SocialProvider; email: string; next: string }) {
  const [consents, setConsents] = useState(EMPTY_CONSENTS);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function finish(cancel = false) {
    if (pending) return;
    if (!cancel && !parseSignupConsents(consents)) {
      setError("필수 항목에 모두 동의해야 가입할 수 있어요.");
      return;
    }
    setError("");
    setPending(true);
    try {
      const result = await authClient.$fetch<{ next: string }, { code?: string; message?: string }>("/social-signup/complete", {
        method: "POST", body: cancel ? { signup, cancel: true } : { signup, consents },
      });
      if (result.data) return window.location.replace(result.data.next);
      const code = result.error?.code;
      if (code && (code === "SOCIAL_SIGNUP_EXPIRED" || result.error?.status === 403)) {
        const url = new URL(withNext("/login", next), window.location.origin);
        if (!cancel) url.searchParams.set("error", code);
        return window.location.replace(url);
      }
      setError(authErrorMessage(result.error));
    } catch {
      setError("연결이 끊겼어요. 잠시 후 다시 시도해 주세요.");
    }
    setPending(false);
  }

  return (
    <form className="flex flex-col gap-5" onSubmit={(event) => { event.preventDefault(); void finish(); }}>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-bold tracking-tight">아른에 처음 오셨네요</h1>
        <p className="break-all text-sm font-medium">{email}</p>
        <p className="text-sm text-muted-foreground">{SOCIAL_PROVIDER_LABELS[provider]} 계정으로 가입하려면 아래 항목을 확인해 주세요.</p>
      </div>
      <ConsentList consents={consents} onChange={setConsents} error={error} />
      <Button type="submit" disabled={pending} className="bg-brand h-11 rounded-xl font-semibold text-white">
        {pending && <Loader2 className="size-4 animate-spin" />}
        동의하고 가입하기
      </Button>
      <Button type="button" variant="ghost" disabled={pending} onClick={() => void finish(true)}>취소</Button>
    </form>
  );
}
