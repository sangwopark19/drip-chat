// 인증 URL을 탐색 상태나 화면 파라미터로 넘기지 않는다. 열린 앱의 Linking 수신기가 처리한다.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (process.env.EXPO_PUBLIC_AREUN_PROFILE === "production") return "/";
  return path;
}
