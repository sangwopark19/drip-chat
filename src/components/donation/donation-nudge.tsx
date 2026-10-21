import { Gift } from "lucide-react";
import { withJosa } from "@/lib/josa";
import { DonateButton } from "./donate-button";

/** 캐릭터 프로필의 후원 유도 카드 */
export function DonationNudge({
  creator,
  character,
  loggedIn,
}: {
  creator: { id: string; name: string };
  character: { id: string; name: string };
  loggedIn: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4 sm:flex-row sm:items-center">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
        <Gift className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm font-semibold">{withJosa(character.name, "가")} 마음에 드셨나요?</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {creator.name}님에게 응원을 보내 보세요. 남긴 응원 메시지는 댓글로 함께 보여요.
        </p>
      </div>
      <DonateButton
        target={{ userId: creator.id, name: creator.name, character }}
        loggedIn={loggedIn}
        loginNext={`/character/${character.id}`}
        variant="default"
        className="h-9 shrink-0"
      >
        응원하기
      </DonateButton>
    </div>
  );
}
