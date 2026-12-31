import { Hahmlet } from "next/font/google";

/**
 * 이야기 글(대사·지문·카드 한 줄)에 쓰는 명조. 빌드 때 받아 자체 호스팅하므로 방문자가 외부 글꼴 서버에 접속하지 않는다.
 * 한글은 쓰인 글자가 든 조각만 받으므로 미리 불러오기(preload)는 끈다.
 * app/layout.tsx가 <html>에 변수를 걸어 어느 화면에서나 font-serif가 이 글꼴이 된다 (globals.css --font-serif).
 * 제목·버튼·숫자 같은 화면 글은 Pretendard(font-sans)를 쓴다.
 */
export const homeSerif = Hahmlet({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-hahmlet" });
