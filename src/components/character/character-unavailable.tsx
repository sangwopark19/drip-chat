import Link from "next/link";
import { Ban, Hourglass, LockKeyhole, ShieldX, Trash2, type LucideIcon } from "lucide-react";
import { UnblockButton } from "@/components/creator/unblock-button";
import { Button } from "@/components/ui/button";

export type UnavailableReason =
  | "deleted"
  | "violated"
  | "private"
  | "reviewing"
  | "adult_closed"
  | "blocked_character"
  | "blocked_creator";

const COPY: Record<UnavailableReason, { icon: LucideIcon; title: string; body: string }> = {
  deleted: { icon: Trash2, title: "삭제된 캐릭터예요", body: "제작자가 캐릭터를 삭제해서 더 이상 볼 수 없어요." },
  violated: {
    icon: ShieldX,
    title: "이용할 수 없는 캐릭터예요",
    body: "운영 정책 위반이 확인되어 열람과 대화가 중지되었어요.",
  },
  private: { icon: LockKeyhole, title: "비공개 캐릭터예요", body: "제작자가 공개하지 않은 캐릭터라 지금은 볼 수 없어요." },
  reviewing: {
    icon: Hourglass,
    title: "공개 심사 중인 캐릭터예요",
    body: "운영팀이 심사하고 있어요. 심사가 끝나면 볼 수 있어요.",
  },
  // 사이트가 성인 콘텐츠를 숨기는 중: 성인·인증을 언급하지 않는다
  adult_closed: { icon: LockKeyhole, title: "지금은 볼 수 없는 캐릭터예요", body: "운영 정책에 따라 지금은 공개하지 않는 캐릭터예요." },
  blocked_character: { icon: Ban, title: "차단한 캐릭터예요", body: "차단을 해제하면 프로필을 다시 볼 수 있어요." },
  blocked_creator: { icon: Ban, title: "차단한 제작자의 캐릭터예요", body: "제작자 차단을 해제하면 다시 볼 수 있어요." },
};

/** 캐릭터를 볼 수 없을 때 404 대신 이유와 다음 행동을 알려 준다 */
export function CharacterUnavailable({
  reason,
  characterId,
  creatorId,
}: {
  reason: UnavailableReason;
  characterId: string;
  creatorId: string;
}) {
  const { icon: Icon, title, body } = COPY[reason];
  return (
    <div className="mx-auto flex min-h-[60dvh] w-full max-w-md flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <div className="relative flex size-20 items-center justify-center rounded-3xl bg-muted">
        <Icon className="size-9 text-muted-foreground" />
      </div>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-bold">{title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {reason === "blocked_character" && <UnblockButton kind="character" id={characterId} />}
        {reason === "blocked_creator" && <UnblockButton kind="user" id={creatorId} label="제작자 차단 해제" />}
        <Button asChild variant="outline" className="rounded-full px-5">
          <Link href="/">홈으로</Link>
        </Button>
      </div>
    </div>
  );
}
