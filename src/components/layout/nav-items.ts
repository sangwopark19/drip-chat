import {
  Coins,
  Crown,
  Globe,
  Hammer,
  Heart,
  House,
  ImagePlus,
  Megaphone,
  PartyPopper,
  MessageCircle,
  MessagesSquare,
  PenLine,
  Sparkles,
  Trophy,
  UserPlus,
  UserRound,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };
export type NavGroup = { title?: string; items: readonly NavItem[] };

/** 주요 화면과 장르 탭에 없는 목적지를 묶는다. */
export const NAV_GROUPS: readonly NavGroup[] = [
  {
    title: "내 활동",
    items: [
      { href: "/chats", label: "채팅 목록", icon: MessageCircle },
      { href: "/likes", label: "관심 캐릭터", icon: Heart },
      { href: "/following", label: "팔로잉", icon: UserPlus },
    ],
  },
  {
    title: "제작",
    items: [
      { href: "/my/characters", label: "내 캐릭터", icon: Sparkles },
      { href: "/my/worlds", label: "내 세계관", icon: Globe },
      { href: "/ai-image", label: "AI 이미지", icon: ImagePlus },
      { href: "/creator-club", label: "제작자 클럽", icon: Crown },
    ],
  },
  {
    title: "소식",
    items: [
      { href: "/events", label: "이벤트", icon: PartyPopper },
      { href: "/dev-notes", label: "개발자 노트", icon: Hammer },
      { href: "/notices", label: "공지사항", icon: Megaphone },
      { href: "/feedback", label: "피드백함", icon: MessagesSquare },
    ],
  },
];

/**
 * 크라운 충전·마이. 로그인하면 데스크톱은 상단 잔액·프로필 메뉴로, 모바일은 하단 메뉴·상단 잔액으로 가므로
 * 햄버거 메뉴에도 로그인과 관계없이 넣는다.
 */
export const ACCOUNT_NAV: NavGroup = {
  title: "내 계정",
  items: [
    { href: "/store", label: "크라운 충전", icon: Coins },
    { href: "/me", label: "마이", icon: UserRound },
  ],
};

/** 사이드바·햄버거 메뉴 맨 위 버튼과 모바일 하단 가운데 칸 */
export const CREATE_HREF = "/character/new";

/** 모바일 하단 탭. 데스크톱도 같은 순서를 쓴다. 빠진 메뉴는 햄버거 메뉴에 있다 */
export const BOTTOM_NAV: readonly NavItem[] = [
  { href: "/", label: "홈", icon: House },
  { href: "/ranking", label: "랭킹", icon: Trophy },
  { href: CREATE_HREF, label: "제작", icon: PenLine },
  { href: "/chats", label: "채팅", icon: MessageCircle },
  { href: "/me", label: "마이", icon: UserRound },
];

/** 사이드바·햄버거 메뉴의 묶음 제목. 최근 대화 제목도 같은 모양을 쓴다 (서버 컴포넌트도 쓰므로 여기에 둔다) */
export const NAV_HEADING = "px-3 pb-1.5 pt-4 text-[13px] font-semibold text-muted-foreground";

/** 사이드바·햄버거 메뉴 한 줄 (최근 대화도 같은 높이·여백을 쓴다) */
export const NAV_ROW = "flex min-h-11 items-center rounded-lg px-3 outline-none transition-colors hover:bg-foreground/[0.045] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

export function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
