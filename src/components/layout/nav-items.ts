import {
  Coins,
  Compass,
  Crown,
  Gem,
  Hammer,
  Heart,
  ImagePlus,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Plus,
  Sparkles,
  Trophy,
  UserPlus,
  UserRound,
} from "lucide-react";

/** 사이드바 주 메뉴 */
export const NAV_ITEMS = [
  { href: "/", label: "홈", icon: Compass },
  { href: "/chats", label: "채팅 목록", icon: MessageCircle },
  { href: "/ranking", label: "랭킹", icon: Trophy },
  { href: "/drip-only", label: "아른 온리", icon: Gem },
  { href: "/ai-image", label: "AI 이미지", icon: ImagePlus },
  { href: "/my/characters", label: "내 캐릭터", icon: Sparkles },
  { href: "/store", label: "크라운 충전", icon: Coins },
  { href: "/me", label: "마이", icon: UserRound },
] as const;

/** 사이드바 보조 메뉴 */
export const NAV_SECONDARY = [
  { href: "/likes", label: "관심 캐릭터", icon: Heart },
  { href: "/following", label: "팔로잉", icon: UserPlus },
  { href: "/creator-club", label: "제작자 클럽", icon: Crown },
  { href: "/dev-notes", label: "개발자 노트", icon: Hammer },
  { href: "/notices", label: "공지사항", icon: Megaphone },
  { href: "/feedback", label: "피드백함", icon: MessagesSquare },
] as const;

/** 모바일 하단 탭 */
export const BOTTOM_NAV = [
  { href: "/", label: "홈", icon: Compass },
  { href: "/chats", label: "채팅", icon: MessageCircle },
  { href: "/character/new", label: "제작", icon: Plus },
  { href: "/ai-image", label: "AI 이미지", icon: ImagePlus },
  { href: "/me", label: "마이", icon: UserRound },
] as const;

export function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
