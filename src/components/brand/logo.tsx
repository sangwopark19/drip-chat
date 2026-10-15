import { useId } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function DripMark({ className }: { className?: string }) {
  // 같은 페이지에 여러 개(사이드바·모바일 헤더)가 있고 일부는 숨겨지므로 그라디언트 id를 인스턴스마다 따로 둔다.
  const gradientId = `drip-g-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand-from)" />
          <stop offset="1" stopColor="var(--brand-to)" />
        </linearGradient>
      </defs>
      <path d="M16 2.5c5.6 7 9.5 12.2 9.5 17a9.5 9.5 0 0 1-19 0c0-4.8 3.9-10 9.5-17Z" fill={`url(#${gradientId})`} />
      <path d="M11.5 19.5a4.5 4.5 0 0 0 4.5 4.5" stroke="#fff" strokeOpacity=".75" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn("flex items-center gap-1.5 font-bold tracking-tight", className)} aria-label="Drip Chat 홈">
      <DripMark className="size-6" />
      <span className="text-[17px]">
        Drip <span className="text-brand">Chat</span>
      </span>
    </Link>
  );
}
