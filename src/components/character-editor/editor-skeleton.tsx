import { Skeleton } from "@/components/ui/skeleton";

/** 편집기 로딩 중 자리 표시 (서버 컴포넌트에서 Suspense fallback으로 쓴다) */
export function EditorSkeleton() {
  return (
    <div className="flex flex-1 flex-col" aria-busy="true" aria-label="편집기를 불러오는 중">
      <div className="border-b border-border/60">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-3 sm:px-5">
          <Skeleton className="size-8 rounded-lg" />
          <Skeleton className="h-5 w-28" />
          <Skeleton className="ml-auto h-7 w-24 rounded-lg" />
        </div>
        <div className="mx-auto flex h-10 w-full max-w-6xl items-center gap-4 px-3 sm:px-5">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-4 w-16" />
          ))}
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-6xl gap-6 px-3 pt-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-80 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
        <Skeleton className="hidden h-[32rem] rounded-2xl lg:block" />
      </div>
    </div>
  );
}
