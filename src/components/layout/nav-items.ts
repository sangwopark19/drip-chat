import { House, MessageCircle, Plus, UserRound, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/**
 * 주요 화면 네 곳. 휴대폰·태블릿의 하단 메뉴와 PC 왼쪽 메뉴가 같은 순서로 쓴다.
 * 여기에 없는 목적지는 마이(/me), 화면 아래 푸터(legal/site-footer.tsx), PC 상단 내 메뉴(user-menu.tsx)에 둔다.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "홈", icon: House },
  { href: "/chats", label: "채팅", icon: MessageCircle },
  { href: "/create", label: "만들기", icon: Plus },
  { href: "/me", label: "마이", icon: UserRound },
];

export function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
