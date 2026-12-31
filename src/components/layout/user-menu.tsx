"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BookUser, Coins, LogOut, Settings, Shield, Sparkles, Star, UserRound, UsersRound } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";

const ITEM = "min-h-11 gap-2.5 px-2.5";

export function UserMenu({ user }: { user: { id: string; name: string; email: string; image: string | null; role: string } }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="grid size-11 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        aria-label="내 메뉴"
      >
        <Avatar className="size-[36px] ring-1 ring-border/70">
          <AvatarImage src={user.image ?? undefined} alt="" />
          <AvatarFallback className="bg-muted text-xs font-semibold text-muted-foreground">{user.name.slice(0, 1)}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate">{user.name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className={ITEM}>
          <Link href="/me">
            <UserRound /> 마이페이지
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={ITEM}>
          <Link href="/store">
            <Coins /> 크라운 충전·리워드
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={ITEM}>
          <Link href="/me/personas">
            <UsersRound /> 페르소나 관리
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={ITEM}>
          <Link href="/notifications">
            <Bell /> 알림
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={ITEM}>
          <Link href="/settings">
            <Settings /> 설정
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className={ITEM}>
          <Link href="/my/characters">
            <Sparkles /> 내 캐릭터
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={ITEM}>
          <Link href={`/creator/${user.id}`}>
            <BookUser /> 내 제작자 페이지
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={ITEM}>
          <Link href="/me/earnings">
            <Star /> 제작자 수익
          </Link>
        </DropdownMenuItem>
        {user.role === "admin" && (
          <DropdownMenuItem asChild className={ITEM}>
            <Link href="/admin">
              <Shield /> 관리자
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator className="mt-3" />
        <DropdownMenuItem
          className={`mt-1 ${ITEM}`}
          onSelect={async () => {
            await authClient.signOut();
            router.push("/");
            router.refresh();
          }}
        >
          <LogOut /> 로그아웃
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
