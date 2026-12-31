import { Skeleton } from "@/components/ui/skeleton";

export function WalletSkeleton() {
  return <Skeleton className="h-28 w-full rounded-card" />;
}

export function TabSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy>
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-card" />
      ))}
      <Skeleton className="mt-2.5 h-40 w-full rounded-card" />
    </div>
  );
}
