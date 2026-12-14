import { Lock } from "lucide-react";

export function WorldPrivacyBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
      <Lock className="size-3" /> 설정 원문 비공개
    </span>
  );
}

export function WorldPrivacyNote({ pending }: { pending: boolean }) {
  return (
    <span className="block text-xs leading-relaxed text-muted-foreground">
      설정과 로어북은 작품 페이지에 표시되지 않아요. AI가 대화 내용을 만들 때 참고해요.
      {pending && (
        <span className="mt-1 block font-medium text-amber-800 dark:text-amber-300" role="status">
          심사 중 · 독자 대화에는 이전 승인본 적용
        </span>
      )}
    </span>
  );
}
