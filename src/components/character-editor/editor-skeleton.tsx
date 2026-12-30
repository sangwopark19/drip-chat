import { Skeleton } from "@/components/ui/skeleton";

/** 편집기 로딩 중 자리 표시 (서버 컴포넌트에서 Suspense fallback으로 쓴다). character-editor.tsx와 같은 배치: 머리 · 단계 줄 · 폼 왼쪽 + 채팅 테스트 오른쪽 */
export function EditorSkeleton() {
  return (
    <div className="flex flex-1 flex-col" aria-busy="true" aria-label="편집기를 불러오는 중">
      <div className="h-[3.25rem] border-b border-border/60 lg:h-16">
        <div className="mx-auto flex h-full w-full max-w-[79rem] items-center gap-3 px-3 sm:px-5 lg:px-8">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-6 w-28" />
          <Skeleton className="ml-auto h-10 w-20 rounded-full" />
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-[79rem] flex-1 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_23rem] xl:gap-8 2xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="flex w-full min-w-0 flex-col">
          <div className="flex h-12 items-center border-b border-border/60 px-4 lg:h-28 lg:px-0">
            <Skeleton className="h-5 w-40" />
          </div>
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-6 lg:max-w-none lg:px-0">
            <div className="flex gap-4">
              <Skeleton className="size-28 rounded-xl" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-9 rounded-lg" />
                <Skeleton className="h-12 rounded-lg" />
              </div>
            </div>
            <Skeleton className="h-64 rounded-2xl" />
          </div>
        </div>
        <Skeleton className="mt-5 hidden h-[32rem] rounded-2xl lg:block" />
      </div>
    </div>
  );
}
