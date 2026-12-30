"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { pendingSceneInvite, registerSceneInvite } from "@/lib/actions/scene-invite";
import { REFERRAL_COOKIE, REFERRAL_ENTRY_DAYS } from "@/components/store/referral-cookie";
import { POINT_NAME, REFERRAL_BONUS_DAYS, REFERRAL_MONTHLY_CAP, REFERRAL_REWARD } from "@/lib/config";

/** 로그인한 방 안에서만 확인한다. 추천인 등록 후에도 이동·대화 전송을 하지 않는다. */
export function SceneInvite({ characterId, userId }: { characterId: string; userId: string }) {
  const [invite, setInvite] = useState<{ name: string; code: string; viewer: string; work: string }>();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!document.cookie.split(";").some(pair => pair.trim().startsWith(REFERRAL_COOKIE + "="))) return;
    let stale = false;
    pendingSceneInvite(characterId, userId).then(result => {
      if (!stale && result) setInvite({ ...result, viewer: userId, work: characterId });
    }).catch(() => {});
    return () => { stale = true; };
  }, [characterId, userId]);
  if (!invite || invite.viewer !== userId || invite.work !== characterId) return null;
  return (
    <aside className="mx-auto w-full max-w-md rounded-card border bg-card p-4 text-sm" data-track-mask>
      <p className="font-semibold">{invite.name}님의 초대</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        가입 후 {REFERRAL_ENTRY_DAYS}일 안에 한 번만 등록할 수 있어요. 등록하면 상대에게 내 닉네임이 알려져요.
        첫 실결제 시 {REFERRAL_REWARD.toLocaleString("ko-KR")}{POINT_NAME} 보너스({REFERRAL_BONUS_DAYS}일)가 지급돼요.
        초대한 분은 인증과 최근 30일 {REFERRAL_MONTHLY_CAP}명 한도가 적용돼요.
      </p>
      <div className="mt-2 flex gap-2">
        <Button disabled={pending} size="lg" variant="secondary" onClick={() => start(async () => {
          try {
            const result = await registerSceneInvite(characterId, userId, invite.code);
            if (!result.ok) return setError(result.error);
            setInvite(undefined);
            toast.success("초대 코드를 등록했어요.");
          } catch { setError("초대 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요."); }
        })}>초대 코드 등록</Button>
        <Button disabled={pending} size="lg" variant="ghost" onClick={() => setInvite(undefined)}>나중에</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    </aside>
  );
}
