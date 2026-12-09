import { Hahmlet } from "next/font/google";

/**
 * 대사·캐릭터 이름에 쓰는 명조 (홈 화면). 빌드 때 받아 자체 호스팅하므로 방문자가 외부 글꼴 서버에 접속하지 않는다.
 * 한글은 쓰인 글자가 든 조각만 받으므로 미리 불러오기(preload)는 끈다.
 * 쓰는 화면의 바깥 요소에 homeSerif.variable을 걸면 그 안에서 font-serif가 이 글꼴이 된다 (globals.css --font-serif).
 */
export const homeSerif = Hahmlet({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-hahmlet" });
