import { Eye, EyeOff } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { setEventHiddenAction } from "@/lib/actions/admin-events";

/** 이벤트 바로 내리기, 다시 올리기 (lib/event-store.ts setEventHidden) */
export function EventVisibilityButton({ slug, hidden }: { slug: string; hidden: boolean }) {
  return hidden ? (
    <ActionButton action={setEventHiddenAction.bind(null, slug, false)} success="이벤트를 다시 올렸어요" size="sm" variant="outline" className="h-9 rounded-xl">
      <Eye /> 다시 올리기
    </ActionButton>
  ) : (
    <ActionButton
      action={setEventHiddenAction.bind(null, slug, true)}
      confirm={{
        title: "이벤트를 내릴까요?",
        description: "목록과 이벤트 페이지에서 바로 사라지고 혜택 받기도 막혀요. 이미 받은 크라운은 그대로예요. 다시 올릴 수 있어요.",
        confirmLabel: "내리기",
      }}
      destructive
      success="이벤트를 내렸어요"
      size="sm"
      variant="outline"
      className="h-9 rounded-xl"
    >
      <EyeOff /> 내리기
    </ActionButton>
  );
}
