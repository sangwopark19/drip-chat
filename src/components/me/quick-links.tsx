import Link from "next/link";
import { ChevronRight, Coins, MessageCircle, Shield, Sparkles, UserRound, UsersRound } from "lucide-react";
import { POINT_NAME } from "@/lib/config";

export function QuickLinks({ userId, points, isAdmin }: { userId: string; points: number; isAdmin: boolean }) {
  const links = [
    { href: "/me/personas", label: "페르소나 관리", hint: "대화 속 나의 모습", icon: UsersRound },
    { href: "/points", label: `${POINT_NAME} 충전`, hint: `보유 ${points.toLocaleString()}${POINT_NAME}`, icon: Coins },
    { href: "/my/characters", label: "내 캐릭터", hint: "만든 캐릭터 관리", icon: Sparkles },
    { href: "/chats", label: "채팅 목록", hint: "이어서 대화하기", icon: MessageCircle },
    { href: `/creator/${userId}`, label: "내 크리에이터 페이지", hint: "다른 사람에게 보이는 프로필", icon: UserRound },
    ...(isAdmin ? [{ href: "/admin/models", label: "모델 관리", hint: "관리자 전용", icon: Shield }] : []),
  ];
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {links.map(({ href, label, hint, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className="group flex items-center gap-3 rounded-xl border bg-muted/30 p-3 transition-colors hover:border-primary/40 hover:bg-muted/60"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <Icon className="size-[18px]" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">{label}</span>
            <span className="truncate text-xs text-muted-foreground">{hint}</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground" />
        </Link>
      ))}
    </div>
  );
}
