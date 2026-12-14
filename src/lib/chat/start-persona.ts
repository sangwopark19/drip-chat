import "server-only";
import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { PERSONAS_MAX, PERSONA_DESCRIPTION_MAX, PERSONA_NAME_MAX } from "@/components/me/limits";
import { personas } from "@/db/schema";
import { fail, ok } from "@/lib/actions/result";
import type { Executor } from "@/lib/points";

export const personaFields = z.object({
  name: z.string().trim().min(1, "이름을 입력하세요").max(PERSONA_NAME_MAX, `이름은 ${PERSONA_NAME_MAX}자 이하로 입력하세요`),
  description: z.string().trim().max(PERSONA_DESCRIPTION_MAX, `설정은 ${PERSONA_DESCRIPTION_MAX}자 이하로 입력하세요`),
});

export const personaChoice = z.union([z.object({ id: z.uuid() }), personaFields]);

/** 새 방과 마이페이지가 같은 사용자 행을 잠근 뒤 개수를 검사한다. */
export async function personaForStart(tx: Executor, userId: string, choice: z.infer<typeof personaChoice> & {
  gender?: string; age?: string; isDefault?: boolean;
}) {
  if ("id" in choice) {
    const [mine] = await tx.select({ id: personas.id }).from(personas)
      .where(and(eq(personas.id, choice.id), eq(personas.userId, userId))).for("share");
    return mine ? ok({ id: mine.id, checkBadge: false }) : fail("페르소나를 다시 선택해 주세요.");
  }
  const [{ value: existing }] = await tx.select({ value: count() }).from(personas).where(eq(personas.userId, userId));
  if (existing >= PERSONAS_MAX) return fail(`페르소나는 최대 ${PERSONAS_MAX}개까지 만들 수 있어요. 기존 항목을 선택해 주세요.`);
  if (choice.isDefault) await tx.update(personas).set({ isDefault: false }).where(eq(personas.userId, userId));
  const [row] = await tx.insert(personas).values({ userId, ...choice, isDefault: choice.isDefault ?? false }).returning({ id: personas.id });
  return ok({ id: row.id, checkBadge: existing + 1 >= 3 });
}
