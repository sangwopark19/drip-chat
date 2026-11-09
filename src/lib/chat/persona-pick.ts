import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { personas, user } from "@/db/schema";
import { personaGenderFor } from "@/lib/pairing";

export type PersonaPick = {
  /** 새 방에 지정할 페르소나. 기본 페르소나(없으면 기본 프로필)가 이미 맞으면 null로 두어 기본을 따른다 */
  personaId: string | null;
  /** 이 대화에 쓰일 페르소나 성별이 관계 장르와 맞는지 (상세 화면 안내용) */
  matched: boolean;
  /** 관계 장르가 원하는 성별. BL·HL 모두·커플링 없음이면 null */
  wanted: "male" | "female" | null;
};

/**
 * 관계 장르에 맞는 페르소나를 고른다. BL은 남성, HL·GL은 여성 페르소나로 대화를 시작해
 * 여성 프로필로 BL 캐릭터와 대화할 때 '그녀'로 불리는 일을 줄인다.
 * 기본 페르소나가 맞으면 그대로, 아니면 맞는 성별의 페르소나 중 기본·최근 수정 순으로 첫 번째를 쓴다.
 */
export async function pickPersonaForPairing(userId: string, pairing: string): Promise<PersonaPick> {
  const wanted = personaGenderFor(pairing);
  if (!wanted) return { personaId: null, matched: true, wanted };
  const rows = await db
    .select({ id: personas.id, gender: personas.gender, isDefault: personas.isDefault })
    .from(personas)
    .where(eq(personas.userId, userId))
    .orderBy(desc(personas.isDefault), desc(personas.updatedAt));
  const fallback = rows.find((p) => p.isDefault);
  if (fallback?.gender === wanted) return { personaId: null, matched: true, wanted };
  const match = rows.find((p) => p.gender === wanted);
  if (match) return { personaId: match.id, matched: true, wanted };
  if (!fallback) {
    // 기본 페르소나가 없으면 기본 프로필 성별을 쓴다 (lib/chat/context.ts resolvePersona).
    const [profile] = await db.select({ gender: user.gender }).from(user).where(eq(user.id, userId));
    if (profile?.gender === wanted) return { personaId: null, matched: true, wanted };
  }
  return { personaId: null, matched: false, wanted };
}
