import { History } from "lucide-react";
import { formatDate } from "@/lib/format";
import { UPDATE_FIELD_LABELS } from "@/lib/validation/character";

export type CharacterUpdateItem = { id: string; fields: string[]; comment: string; createdAt: Date };

/** 바뀐 항목 키를 화면 이름으로 (모르는 키는 뺀다) */
function fieldNames(fields: string[]) {
  return fields.flatMap((f) => (f in UPDATE_FIELD_LABELS ? [UPDATE_FIELD_LABELS[f as keyof typeof UPDATE_FIELD_LABELS]] : []));
}

/** 프로필의 최근 업데이트 기록 (공개 중인 캐릭터의 수정 등록, character_updates) */
export function UpdateHistory({ updates }: { updates: CharacterUpdateItem[] }) {
  if (!updates.length) return null;
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border p-4">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        <History className="size-4 text-muted-foreground" /> 업데이트 기록
      </h2>
      <ol className="flex flex-col gap-3">
        {updates.map((u) => {
          const names = fieldNames(u.fields);
          return (
            <li key={u.id} className="flex flex-col gap-0.5 text-sm">
              <span className="text-xs text-muted-foreground">{formatDate(u.createdAt)}</span>
              {u.comment ? (
                <p className="whitespace-pre-wrap break-words text-foreground/90">{u.comment}</p>
              ) : (
                <p className="text-muted-foreground">{names.length ? `${names.join(", ")} 변경` : "내용 변경"}</p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
