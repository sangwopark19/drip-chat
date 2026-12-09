import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * 쿼리스트링 필터 칩 (서버 컴포넌트).
 * variant="segmented"는 한 묶음을 둥근 회색 바탕에 담아 고른 칸만 흰 알약으로 띄운다 (탐색 탭의 정렬·기간·관계 장르, 홈 장르 전환과 같은 모양).
 */
export function FilterChips({
  basePath,
  params,
  name,
  options,
  rel,
  variant = "chips",
  label,
}: {
  basePath: string;
  params: Record<string, string>;
  name: string;
  options: { value: string; label: string }[];
  /** 크롤러가 따라가지 않을 조합 주소면 "nofollow" */
  rel?: string;
  variant?: "chips" | "segmented";
  /** 묶음 이름 (스크린 리더용, segmented) */
  label?: string;
}) {
  const current = params[name] ?? options[0].value;
  const hrefOf = (value: string) => {
    const next = new URLSearchParams({ ...params, [name]: value });
    if (value === options[0].value) next.delete(name);
    const qs = next.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  if (variant === "segmented") {
    return (
      <div role="group" aria-label={label} className="scrollbar-none flex w-fit max-w-full shrink-0 gap-0.5 overflow-x-auto rounded-full bg-muted p-1">
        {options.map((o) => {
          const active = current === o.value;
          return (
            <Link
              key={o.value}
              href={hrefOf(o.value)}
              rel={rel}
              aria-current={active ? "true" : undefined}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground lg:px-3.5 lg:text-[13px]",
                active && "bg-background text-foreground shadow-sm",
              )}
            >
              {o.label}
            </Link>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <Link
          key={o.value}
          href={hrefOf(o.value)}
          rel={rel}
          className={cn(
            "rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground",
            current === o.value && "border-primary bg-primary/10 text-primary",
          )}
        >
          {o.label}
        </Link>
      ))}
    </div>
  );
}

export function pickParams(sp: Record<string, string | string[] | undefined>, keys: string[]) {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = sp[k];
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}
