import { Skeleton } from "@/components/ui/skeleton";

export function WalletSkeleton() {
  return <Skeleton className="h-52 w-full rounded-3xl" />;
}

export function TabSkeleton() {
  return (
    <div className="flex flex-col gap-2.5" aria-busy>
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-[4.5rem] w-full rounded-2xl" />
      ))}
      <Skeleton className="mt-2.5 h-40 w-full rounded-3xl" />
    </div>
  );
}
