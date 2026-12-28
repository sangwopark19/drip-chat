import "server-only";
import { classify, unlinkedText } from "./safety";

/** 작성자가 넣은 텍스트는 이름 치환과 상태값 해석 뒤에도 검사한다. */
export function appText(value: string) {
  if (typeof value !== "string" || classify(value) !== "allow") return false;
  return unlinkedText(value);
}
