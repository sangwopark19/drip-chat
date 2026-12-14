import type { ReactNode } from "react";
import { CARD } from "@/components/home/home-sections";
import { cn } from "@/lib/utils";

/**
 * 상점 카드형 섹션. 홈·마이페이지와 같은 흰 카드(얇은 테두리·옅은 그림자)를 쓴다.
 * id를 주면 알림·결과 화면에서 #id로 바로 올 수 있다
 */
export function StoreSection({
  id,
  title,
  description,
  action,
  className,
  children,
}: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={cn("scroll-mt-20 rounded-3xl p-4 sm:p-6", CARD, className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="flex items-center gap-1.5 font-serif text-base font-bold tracking-tight lg:text-lg">{title}</h2>
          {description && <p className="text-[13px] leading-relaxed text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
