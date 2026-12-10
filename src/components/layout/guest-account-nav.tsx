import { getCurrentUser } from "@/lib/session";
import { AccountNav } from "./sidebar-nav";

/** 로그아웃 상태에서만 데스크톱 사이드바에 크라운 충전·마이를 둔다. 로그인하면 상단 잔액·프로필 메뉴가 같은 곳으로 간다 */
export async function GuestAccountNav() {
  const current = await getCurrentUser();
  return current ? null : <AccountNav />;
}
