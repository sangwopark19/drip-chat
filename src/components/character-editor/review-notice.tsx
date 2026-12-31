import { cn } from "@/lib/utils";
import type { EditorReview } from "./types";

/** 심사 중·반려 사유. 편집기 틀이 처음 연 탭과 등록 탭 위에 보여 준다. */
export function ReviewNotice({ review }: { review: EditorReview }) {
  const rejected = review.status === "rejected";
  return (
    <div
      className={cn(
        "mb-5 rounded-2xl border px-4 py-3 text-sm",
        rejected ? "border-destructive/40 bg-destructive/10" : "border-amber-500/30 bg-amber-500/10",
      )}
    >
      <p className="font-semibold">{rejected ? "등록이 반려됐어요" : "등록 심사 중이에요"}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {rejected
          ? "운영 정책에 맞지 않는 내용이 있어 공개되지 않았어요. 내용을 고쳐 다시 등록하면 다시 심사해요."
          : "운영 정책 심사가 끝나면 다른 사람에게 공개되고 알림으로 알려 드려요. 심사 중에 수정해 등록하면 최신 내용으로 다시 심사해요."}
      </p>
      {review.note && <p className="mt-1.5 text-xs text-foreground/80">검토 의견: {review.note}</p>}
    </div>
  );
}
