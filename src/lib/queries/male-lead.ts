import { sql, type SQL } from "drizzle-orm";
import { characters } from "@/db/schema";

/*
 * 오늘의 남주 판정. 세션·next 모듈 없이 불러오도록 characters.ts와 분리한다(테스트에서 메모리 PGlite로 확인).
 */

/**
 * 남성 캐릭터 조건. 성별 칸(제작자가 자유롭게 씀)에 여성이 적혔으면 빼고, 남성이 적혔으면 넣는다.
 * 칸이 비었으면 상대역이 남자인 관계 장르(BL·HL·BL·HL 모두)를 남성으로 본다. GL과 그 밖의 값(무성 등)은 뺀다.
 * 영어는 단어 단위로만 본다(human의 man은 남성이 아니다).
 * 2026-10-30 투킷식 제작 화면은 성별 칸을 없애고, 다시 저장한 캐릭터는 이전 성별을 상세 프롬프트 첫 줄 「성별: …」로 옮긴다
 * (lib/validation/character.ts migrateLegacyDetails). 성별 칸이 없으면 그 줄을 읽는다.
 */
export function maleLeadWhere(): SQL {
  const gender = sql`coalesce(nullif(trim(${characters.details}->>'gender'), ''), trim(substring(${characters.systemPrompt} from '^성별:\s*([^\r\n]*)')), '')`;
  return sql`(case
    when ${gender} ~* '(여|\\yfemale\\y|\\ywoman\\y|\\ygirl\\y)' then false
    when ${gender} ~* '(남|\\ymale\\y|\\yman\\y|\\yboy\\y)' then true
    when ${gender} = '' then ${characters.pairing} in ('bl', 'hl', 'both')
    else false
  end)`;
}
