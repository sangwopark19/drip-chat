import Form from "next/form";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/** 데스크톱 상단바 검색창. 검색 화면(/search?q=)으로 클라이언트 이동한다. 길이는 검색 화면과 같게 50자로 자른다 */
export function HeaderSearch({ className }: { className?: string }) {
  return (
    <Form action="/search" role="search" className={cn("relative", className)}>
      <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        name="q"
        type="search"
        maxLength={50}
        enterKeyHint="search"
        autoComplete="off"
        aria-label="캐릭터·제작자 검색"
        placeholder="캐릭터 이름, 태그, 제작자 검색"
        className="h-10 w-full rounded-full border border-border/70 bg-card pl-10 pr-4 text-sm shadow-[0_1px_2px_rgb(0_0_0/0.03)] outline-none transition placeholder:text-muted-foreground/80 hover:border-border focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
      />
    </Form>
  );
}
