import { Skeleton } from "@/components/ui/skeleton";

/** 편집기 로딩 중 자리 표시 (서버 컴포넌트에서 Suspense fallback으로 쓴다). character-editor.tsx와 같은 배치: 폼 왼쪽 + 채팅 테스트 오른쪽 */
export function EditorSkeleton() {
  return (
    <div className="flex flex-1 flex-col" aria-busy="true" aria-label="편집기를 불러오는 중">
      <div className="border-b border-border/60">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-3 sm:px-5 lg:h-16 lg:px-8">
          <Skeleton className="size-8 rounded-lg" />
          <Skeleton className="h-6 w-28" />
          <Skeleton className="ml-auto h-8 w-20 rounded-lg" />
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-6xl flex-1 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_23rem] xl:gap-8 2xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="mx-auto flex w-full max-w-xl flex-col lg:max-w-none">
          <div className="flex h-12 items-center gap-5 border-b border-border/60 px-4 lg:px-0">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-4 w-14" />
            ))}
          </div>
          <div className="flex flex-col gap-5 px-4 pt-6 lg:px-0">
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
