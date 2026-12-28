import { createHmac } from "node:crypto";

/*
 * 타로. 메이저 22장, 바로 놓인 뜻만, 세 장(지금, 걸림돌, 조언). 기준은 기획 저장소 제작_방안.md §9.
 * 카드는 서버가 정한다. 같은 사람이 같은 날 같은 고민으로 다시 뽑으면 같은 카드가 나온다.
 */
export const CARDS = ["바보", "마법사", "여사제", "여황제", "황제", "교황", "연인", "전차", "힘", "은둔자", "운명의 수레바퀴",
  "정의", "매달린 사람", "죽음", "절제", "악마", "탑", "별", "달", "태양", "심판", "세계"] as const;
export const POSITIONS = ["지금", "걸림돌", "조언"] as const;
export type TarotResult = { topic: string; cards: number[] };

export function drawTarot({ day, topic, owner, secret }: { day: string; topic: string; owner: string; secret: string }): TarotResult {
  const deck = CARDS.map((_, i) => i);
  // 22장을 섞으려면 4바이트씩 21번이 든다. 32바이트짜리 세 개를 이어 붙인다.
  const bytes = Buffer.concat(["a", "b", "c"].map((part) => createHmac("sha256", secret).update(`${part}|${day}|${topic}|${owner}`).digest()));
  for (let i = deck.length - 1, at = 0; i > 0; i--, at += 4) {
    const j = bytes.readUInt32BE(at) % (i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return { topic, cards: deck.slice(0, 3) };
}
