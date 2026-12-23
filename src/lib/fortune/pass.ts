import "server-only";
import { createHash } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import type { FortuneFacts } from "./reading";

/*
 * 결과를 서버에 남기지 않고 대화를 잇는 방법. 계산 결과와 지난 대화를 서명해 브라우저에 맡기고, 물어볼 때마다 되받는다.
 * 서명이 있어 결과나 지난 답변을 꾸며 보낼 수 없다. 생년월일, 태어난 시각, 성별은 넣지 않는다.
 */
export type FortuneTurn = { q: string; a: string };
export type FortunePass = {
  /** 질문 횟수를 세는 단위 */
  id: string;
  facts: FortuneFacts;
  turns: FortuneTurn[];
  /** 저장한 내 사주에서 연 대화 */
  saved?: boolean;
};

const AUDIENCE = "areun-fortune";
/** 모델에 넘기는 지난 대화 수. 오래된 것부터 버린다 */
const TURNS_KEPT = 6;

/** 운세에만 쓰는 비밀값. 로그인 서명과 섞이지 않게 용도를 넣어 만든다. */
export function fortuneSecret() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw Error("BETTER_AUTH_SECRET");
  return createHash("sha256").update(`areun:fortune:v1:${secret}`).digest("hex");
}
const key = () => new TextEncoder().encode(fortuneSecret());

export function signPass({ id, facts, turns, saved }: FortunePass) {
  return new SignJWT({ facts, turns: turns.slice(-TURNS_KEPT), saved })
    .setProtectedHeader({ alg: "HS256" }).setJti(id).setAudience(AUDIENCE).setIssuedAt().setExpirationTime("24h").sign(key());
}

/** 서명이 다르거나 하루가 지났으면 null */
export async function readPass(token: string): Promise<FortunePass | null> {
  try {
    const { payload } = await jwtVerify(token, key(), { audience: AUDIENCE, algorithms: ["HS256"] });
    return { id: payload.jti!, facts: payload.facts as FortuneFacts, turns: payload.turns as FortuneTurn[], saved: payload.saved === true };
  } catch {
    return null;
  }
}
