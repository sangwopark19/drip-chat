import Link from "next/link";
import { cn } from "@/lib/utils";

/** 쿼리스트링 필터 칩 (서버 컴포넌트) */
export function FilterChips({
  basePath,
  params,
  name,
  options,
  rel,
}: {
  basePath: string;
  params: Record<string, string>;
  name: string;
  options: { value: string; label: string }[];
  /** 크롤러가 따라가지 않을 조합 주소면 "nofollow" */
  rel?: string;
}) {
  const current = params[name] ?? options[0].value;
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const next = new URLSearchParams({ ...params, [name]: o.value });
        if (o.value === options[0].value) next.delete(name);
        const qs = next.toString();
        return (
          <Link
            key={o.value}
            href={qs ? `${basePath}?${qs}` : basePath}
            rel={rel}
            className={cn(
              "rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground",
              current === o.value && "border-primary bg-primary/10 text-primary",
            )}
          >
            {o.label}
          </Link>
        );
      })}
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
