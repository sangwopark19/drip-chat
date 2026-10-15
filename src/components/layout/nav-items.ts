import { Coins, Compass, MessageCircle, Sparkles, Trophy, UserRound } from "lucide-react";

export const NAV_ITEMS = [
  { href: "/", label: "홈", icon: Compass },
  { href: "/chats", label: "채팅 목록", icon: MessageCircle },
  { href: "/ranking", label: "랭킹", icon: Trophy },
  { href: "/my/characters", label: "내 캐릭터", icon: Sparkles },
  { href: "/points", label: "드립 충전", icon: Coins },
  { href: "/me", label: "마이", icon: UserRound },
] as const;
