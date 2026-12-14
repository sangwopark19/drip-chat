import { UPDATE_FIELD_LABELS, type UpdateField } from "@/lib/validation/character";

/*
 * 캐릭터 소개 화면의 공개 업데이트 기록 (character_updates). 독자에게 보여 줄 항목만 남긴다.
 * 세계관은 제작자만 보는 비공개 설정이라, 세계관 연결만 바꾼 기록은 독자에게 보이지 않는다
 * (제작자의 수정 등록 확인 창은 바뀐 항목을 그대로 보여 준다).
 */

/** 독자에게 보이지 않는 바뀐 항목 */
const PRIVATE_UPDATE_FIELDS: ReadonlySet<string> = new Set<UpdateField>(["world", "aiSummary"]);

export type CharacterUpdateItem = { id: string; fields: string[]; comment: string; createdAt: Date };

/** 바뀐 항목 키를 독자에게 보여 줄 화면 이름으로 (모르는 키·비공개 항목은 뺀다) */
export function publicUpdateFieldNames(fields: readonly string[]): string[] {
  return fields.flatMap((f) =>
    f in UPDATE_FIELD_LABELS && !PRIVATE_UPDATE_FIELDS.has(f) ? [UPDATE_FIELD_LABELS[f as UpdateField]] : [],
  );
}

/**
 * 독자에게 보여 줄 업데이트 기록 (최근 것부터 limit개). 제작자 코멘트가 없고 비공개 항목만 바뀐 기록은 뺀다.
 * 비공개 항목은 바뀐 항목 목록에서도 뺀다.
 */
export function publicUpdates(updates: readonly CharacterUpdateItem[], limit = 5): CharacterUpdateItem[] {
  return updates
    .flatMap((u) => {
      const hidden = u.fields.some((f) => PRIVATE_UPDATE_FIELDS.has(f));
      if (!hidden) return [u];
      const fields = u.fields.filter((f) => !PRIVATE_UPDATE_FIELDS.has(f));
      return u.comment.trim() || fields.length ? [{ ...u, fields }] : [];
    })
    .slice(0, limit);
}
