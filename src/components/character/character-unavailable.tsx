import Link from "next/link";
import { Ban, Hourglass, LockKeyhole, ShieldAlert, ShieldX, Trash2, type LucideIcon } from "lucide-react";
import { UnblockButton } from "@/components/creator/unblock-button";
import { Button } from "@/components/ui/button";

export type UnavailableReason =
  | "deleted"
  | "violated"
  | "private"
  | "reviewing"
  | "adult_login"
  | "adult_verify"
  | "adult_toggle"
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
  adult_login: {
    icon: ShieldAlert,
    title: "성인 인증이 필요한 캐릭터예요",
    body: "로그인한 뒤 성인 인증을 마치면 이 캐릭터와 대화할 수 있어요.",
  },
  adult_verify: {
    icon: ShieldAlert,
    title: "성인 인증이 필요한 캐릭터예요",
    body: "휴대폰 본인확인으로 만 19세 이상임을 확인하면 이 캐릭터를 볼 수 있어요. 성인 인증은 1년마다 다시 해요.",
  },
  adult_toggle: {
    icon: ShieldAlert,
    title: "성인 콘텐츠 보기가 꺼져 있어요",
    body: "세이프티 설정에서 성인 콘텐츠 보기를 켜면 이 캐릭터를 볼 수 있어요.",
  },
  // 사이트가 성인 콘텐츠를 숨기는 중: 성인·인증을 언급하지 않는다
  adult_closed: { icon: LockKeyhole, title: "지금은 볼 수 없는 캐릭터예요", body: "운영 정책에 따라 지금은 공개하지 않는 캐릭터예요." },
  blocked_character: { icon: Ban, title: "차단한 캐릭터예요", body: "차단을 해제하면 프로필을 다시 볼 수 있어요." },
  blocked_creator: { icon: Ban, title: "차단한 크리에이터의 캐릭터예요", body: "크리에이터 차단을 해제하면 다시 볼 수 있어요." },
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
  const next = encodeURIComponent(`/character/${characterId}`);
  const adult = reason === "adult_login" || reason === "adult_verify" || reason === "adult_toggle";
  return (
    <div className="mx-auto flex min-h-[60dvh] w-full max-w-md flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <div className="relative flex size-20 items-center justify-center rounded-3xl bg-muted">
        <Icon className="size-9 text-muted-foreground" />
        {adult && (
          <span className="absolute -right-2 -top-2 rounded-full bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white">19</span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-bold">{title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {reason === "adult_login" && (
          <Button asChild className="bg-brand rounded-full px-5 text-white">
            <Link href={`/login?next=${next}`}>로그인</Link>
          </Button>
        )}
        {reason === "adult_verify" && (
          <Button asChild className="bg-brand rounded-full px-5 text-white">
            <Link href={`/settings/safety?next=${next}`}>성인 인증하기</Link>
          </Button>
        )}
        {reason === "adult_toggle" && (
          <Button asChild className="bg-brand rounded-full px-5 text-white">
            <Link href="/settings/safety">세이프티 설정</Link>
          </Button>
        )}
        {reason === "blocked_character" && <UnblockButton kind="character" id={characterId} />}
        {reason === "blocked_creator" && <UnblockButton kind="user" id={creatorId} label="크리에이터 차단 해제" />}
        <Button asChild variant="outline" className="rounded-full px-5">
          <Link href="/">홈으로</Link>
        </Button>
      </div>
    </div>
  );
}
