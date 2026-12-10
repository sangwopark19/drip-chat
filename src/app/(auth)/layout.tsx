import { homeSerif } from "@/lib/fonts";

/**
 * 로그인·가입 전용 레이아웃: 사이드바 없이 화면마다 AuthShell(components/auth/auth-shell.tsx)로 틀을 짠다.
 * 캐릭터 맥락(왼쪽 캐릭터·폼 위 띠)은 주소의 next를 읽어야 해서 레이아웃이 아니라 각 화면이 정한다.
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return <div className={homeSerif.variable}>{children}</div>;
}
