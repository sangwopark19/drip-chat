"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { withNext } from "@/components/auth/safe-next";
import { Button } from "@/components/ui/button";
import { saveMySaju } from "@/lib/actions/fortune";
import { trackEvent } from "@/lib/analytics/track";
import type { SajuInput } from "@/lib/fortune/shared";
import { NightDialog } from "./night-dialog";

type Props = {
  input: SajuInput;
  member: boolean;
  savable: boolean;
  /** 로그인하고 돌아왔으면 묻지 않고 이어서 저장한다 */
  resume: boolean;
  /** 로그인하러 가기 전에 결과를 이 탭에 남긴다 */
  onLeave: () => void;
};

function useSave({ input, resume }: Pick<Props, "input" | "resume">) {
  const [state, setState] = useState<"idle" | "mismatch" | "saved" | "young">("idle");
  const [pending, start] = useTransition();
  const resumed = useRef(false);
  function save(replace: boolean) {
    start(async () => {
      const result = await saveMySaju(input, replace).catch(() => null);
      if (!result?.ok) return void toast.error(result?.error ?? "저장하지 못했어요. 다시 눌러 주세요.");
      setState(result.data);
      if (result.data === "saved") trackEvent("saju_saved");
    });
  }
  useEffect(() => {
    if (!resume || resumed.current) return;
    resumed.current = true;
    save(false);
  });
  return { state, setState, pending, save };
}

export function SaveSaju({ input, member, savable, resume, onLeave }: Props) {
  const { state, setState, pending, save } = useSave({ input, resume });
  const [asking, setAsking] = useState(false);
  if (!savable || state === "young") return <p className="text-center text-sm text-muted-foreground">만 14세 이상부터 저장할 수 있어요.</p>;
  if (state === "saved")
    return (
      <p role="status" className="rounded-xl border border-border px-4 py-3 text-center text-sm">
        저장했어요. <Link href="/me/saju" className="font-semibold text-primary underline underline-offset-4">마이페이지</Link>에서 언제든 볼 수 있어요.
      </p>
    );
  function press() {
    trackEvent("saju_save_click", { member });
    if (member) return save(false);
    trackEvent("saju_login_prompt");
    setAsking(true);
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="break-keep text-xs leading-relaxed text-muted-foreground">생년월일과 성별은 기본 프로필에, 태어난 시각과 운세 결과는 내 사주에 저장해요. 설정과 마이페이지에서 언제든 지울 수 있어요.</p>
      <Button type="button" variant="outline" size="lg" className="h-12 rounded-xl text-base" disabled={pending} onClick={press}>
        {pending && <Loader2 className="animate-spin" />}내 사주 저장
      </Button>
      <p className="text-xs text-muted-foreground">내 생년월일만 저장할 수 있어요.</p>
      <NightDialog open={asking} onClose={() => setAsking(false)} title="로그인하고 내 사주를 저장하세요" description="저장해 두면 언제든 다시 보고, 캐릭터와 이어서 이야기할 수 있어요.">
        <JoinLinks next="/fortune/saju" onLeave={onLeave} />
        <Button type="button" variant="ghost" onClick={() => setAsking(false)}>다음에 할게요</Button>
      </NightDialog>
      <NightDialog open={state === "mismatch"} onClose={() => setState("idle")} title="기본 프로필과 다른 정보예요"
        description="기본 프로필에 있는 생년월일이나 성별이 지금 본 사주와 달라요. 저장하면 기본 프로필도 지금 넣은 정보로 바뀌어요.">
        <Button type="button" size="lg" disabled={pending} onClick={() => save(true)}>바꾸고 저장하기</Button>
        <Button type="button" variant="ghost" onClick={() => setState("idle")}>저장하지 않기</Button>
      </NightDialog>
    </div>
  );
}

export function JoinLinks({ next, onLeave }: { next: string; onLeave?: () => void }) {
  return (
    <>
      <Button asChild size="lg" className="h-12 rounded-xl text-base"><Link href={withNext("/signup", next)} onClick={onLeave}>회원가입</Link></Button>
      <Button asChild size="lg" variant="outline" className="h-12 rounded-xl text-base"><Link href={withNext("/login", next)} onClick={onLeave}>로그인</Link></Button>
    </>
  );
}
