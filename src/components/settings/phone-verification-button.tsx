"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Loader2, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { startPhoneVerification } from "@/lib/actions/identity";
import type { IdentityPurpose } from "@/lib/identity/policy";
import type { ProviderForm } from "@/lib/identity/types";

/** 업체 본인확인 창으로 간다(같은 창에서 이동). GET은 주소로 이동하고 POST는 폼을 보낸다 */
function submitProviderForm(form: ProviderForm) {
  if (form.method === "GET") {
    // GET 폼은 action의 기존 쿼리를 지우므로 주소에 직접 붙여 이동한다.
    const url = new URL(form.action, window.location.href);
    for (const [name, value] of Object.entries(form.fields)) url.searchParams.set(name, value);
    window.location.assign(url.toString());
    return;
  }
  const el = document.createElement("form");
  el.method = form.method.toLowerCase();
  el.action = form.action;
  for (const [name, value] of Object.entries(form.fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    el.appendChild(input);
  }
  document.body.appendChild(el);
  el.submit();
}

export function PhoneVerificationButton({
  purpose,
  returnTo,
  available,
  children,
}: {
  purpose: IdentityPurpose;
  returnTo: string;
  available: boolean;
  children: ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  const [leaving, setLeaving] = useState(false);

  function start() {
    startTransition(async () => {
      const res = await startPhoneVerification({ purpose, returnTo });
      if (!res.ok) return void toast.error(res.error);
      setLeaving(true);
      submitProviderForm(res.data);
    });
  }

  return (
    <Button
      type="button"
      onClick={start}
      disabled={!available || pending || leaving}
      className="bg-brand h-11 w-full rounded-xl font-semibold text-white"
    >
      {pending || leaving ? <Loader2 className="size-4 animate-spin" /> : <Smartphone className="size-4" />}
      {children}
    </Button>
  );
}
