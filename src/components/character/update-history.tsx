import { ChevronDown, History } from "lucide-react";
import { publicUpdateFieldNames, type CharacterUpdateItem } from "@/lib/character-updates";
import { formatDate } from "@/lib/format";

export type { CharacterUpdateItem } from "@/lib/character-updates";

/**
 * 프로필의 최근 업데이트 기록 (공개 중인 캐릭터의 수정 등록, character_updates). updates는 publicUpdates로 거른 기록이다.
 * 수정이 잦은 작품은 목록이 길어 보여서 평소엔 접어 두고 눌러서 펼친다 (JS 없이 열고 닫는 details).
 */
export function UpdateHistory({ updates }: { updates: CharacterUpdateItem[] }) {
  if (!updates.length) return null;
  return (
    <details className="group rounded-xl border border-border">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-xl p-4 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <History className="size-4 text-muted-foreground" />
        <h2>업데이트 기록</h2>
        <span className="text-xs font-normal text-muted-foreground">{updates.length}건</span>
        <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ol className="flex flex-col gap-3 px-4 pb-4">
        {updates.map((u) => {
          const names = publicUpdateFieldNames(u.fields);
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
    </details>
  );
}
