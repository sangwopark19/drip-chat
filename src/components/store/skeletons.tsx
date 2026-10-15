import { Skeleton } from "@/components/ui/skeleton";

export function WalletSkeleton() {
  return <Skeleton className="h-48 w-full rounded-3xl" />;
}

export function TabSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-36 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-40 w-full rounded-2xl" />
    </div>
  );
}
